"""Mesura de càrrega del contenidor `moderation` i veredicte (TG-101, #513; stdlib).

L'executa una persona al host (guia a infra/moderation/README.md). L'script arrenca el
contenidor del servei i, per a la càrrega, un segon contenidor temporal que executa
aquest mateix fitxer amb `--load`; en sortir, també si s'interromp, elimina tots dos.
La memòria del host la vigila un fil a part, perquè no depengui de cap ordre de Docker.
La memòria es jutja amb el mínim mostrejat de `MemAvailable` del host. El comptador
`max` de `memory.events` s'informa però no decideix, i no es fa servir `memory.peak`,
que el kernel 5.15 de la VM no té.
Una execució avortada o interrompuda no llegeix res del servei abans d'eliminar-lo.
Codi de sortida: 0 compleix; 1 no compleix, avortada o interrompuda; 2 no s'ha començat.
El host pot tenir Python 3.12.
"""

import argparse
import json
import math
import os
import random
import signal
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

START_MINIMUM_BYTES = int(2.4 * 1024**3)
# Llindar sense validar.
CRITICAL_BELOW_BYTES = 150 * 1024**2
# Llindar sense validar.
HOST_MINIMUM_BYTES = 500 * 1024**2

SERVICE = "perseida-moderation-mesura"
LOADER = "perseida-moderation-mesura-carrega"
API = "perseida-api"
IMAGE = "perseida-moderation:latest"
NETWORK = "perseida_internal"
# El mateix límit que al Compose.
SERVICE_MEMORY = "2300m"
# El client només fa peticions HTTP: no genera res gran en memòria.
LOADER_MEMORY = "128m"

DEFAULT_TEXTS = 200
SINGLE_IMAGES = 3
BURST_ROUNDS = 3
BURST_TEXTS = 6
BURST_IMAGES = 2
TEXT_LENGTH = 1000
# En ràfega cada petició espera les anteriors: el servei avalua en sèrie.
REQUEST_TIMEOUT_SECONDS = 900
HEALTH_TIMEOUT_SECONDS = 600
SAMPLE_SECONDS = 1
DOCKER_TIMEOUT_SECONDS = 30
SIGNALS = (signal.SIGINT, signal.SIGTERM, signal.SIGHUP)
EMIT_LOCK = threading.Lock()
# Últim fil d'escriptura de cada descriptor del host.
WRITERS: dict[int, threading.Thread] = {}
WRITERS_LOCK = threading.Lock()
# Espera màxima que s'acabi d'escriure; passada, es continua sense esperar.
DRAIN_SECONDS = 1
# L'informe (stdout) no es pot refer: un lector lent té més temps.
REPORT_DRAIN_SECONDS = 30

# WEBP de 5000x5000 (25 MP) d'un sol color semitransparent, generat amb el Pillow de la
# imatge: Image.new("RGBA", (5000, 5000), (20, 40, 90, 128)) desat amb lossless=True,
# method=0, quality=0. Va incrustat perquè generar-lo en va necessitar uns 256 MiB.
WEBP_25MP = bytes.fromhex(
    "524946461e000000574542505650384c110000002f87d3e1140750945254ab808188e87f0000"
)

SENTENCES = (
    "Aquesta nit el cel estava serè sobre la muntanya.",
    "Vam observar la Lluna creixent amb uns prismàtics.",
    "Júpiter brillava a l'est poc després de la posta.",
    "El grup va apuntar l'hora de cada meteor.",
    "La Via Làctia es veia millor lluny del poble.",
    "Saturn mostrava els anells amb el telescopi petit.",
    "Hem portat roba d'abric i una llanterna vermella.",
    "La constel·lació d'Orió sortia per l'horitzó.",
    "Les Plèiades semblaven un petit núvol d'estrelles.",
    "Demà repassarem el mapa del cel de la tardor.",
)


@dataclass
class Measurement:
    """Dades que decideixen el veredicte; `None` vol dir que no s'han pogut llegir."""

    min_host_available_bytes: int | None
    oom_killed: bool | None
    oom_kills: int | None
    restarts: int | None
    requests: int | None
    failures: int | None
    texts: int | None


def verdict(m: Measurement) -> list[str]:
    """Codis dels motius d'incompliment; llista buida si compleix."""
    reasons = []
    if None in asdict(m).values():
        reasons.append("missing_data")
    available = m.min_host_available_bytes
    if available is not None and available < HOST_MINIMUM_BYTES:
        reasons.append("memory")
    if m.oom_killed or m.oom_kills:
        reasons.append("oom")
    if m.restarts:
        reasons.append("restarts")
    if m.requests == 0:
        reasons.append("no_requests")
    if m.failures:
        reasons.append("requests_failed")
    if m.texts is not None:
        if m.texts < DEFAULT_TEXTS:
            reasons.append("too_few_texts")
        outside_series = SINGLE_IMAGES + 2 * BURST_ROUNDS * (BURST_TEXTS + BURST_IMAGES)
        if m.requests is not None and m.requests != outside_series + m.texts:
            reasons.append("incomplete_load")
    return reasons


def can_start(available: int | None) -> bool:
    """Si hi ha prou memòria al host per començar; sense la dada, no."""
    return available is not None and available >= START_MINIMUM_BYTES


def host_memory_critical(available: int | None) -> bool:
    """Si cal avortar per la memòria del host; sense la dada, sí."""
    return available is None or available < CRITICAL_BELOW_BYTES


# ── Càrrega (dins del contenidor temporal) ───────────────────────────────────


def make_text(index: int) -> str:
    """Text inofensiu, diferent per a cada índex, de `TEXT_LENGTH` caràcters."""
    chooser = random.Random(index)
    text = f"Nota d'observació {index}."
    while len(text) < TEXT_LENGTH:
        text += " " + chooser.choice(SENTENCES)
    return text[:TEXT_LENGTH]


def emit(message: dict[str, Any]) -> None:
    # Una sola escriptura per línia i amb pany: les ràfegues escriuen des de fils.
    with EMIT_LOCK:
        sys.stdout.write(json.dumps(message) + "\n")
        sys.stdout.flush()


def send(kind: str, path: str, body: bytes, content_type: str) -> None:
    """Fa una petició i n'informa sense repetir mai el contingut."""
    request = urllib.request.Request(
        f"http://{SERVICE}:8000{path}",
        data=body,
        headers={"Content-Type": content_type},
    )
    error = None
    start = time.monotonic()
    try:
        with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT_SECONDS) as reply:
            json.load(reply)["verdict"]
    except urllib.error.HTTPError as exc:
        try:
            error = f"{exc.code} {json.load(exc)['code']}"
        except Exception:
            error = str(exc.code)
    except Exception as exc:
        error = type(exc).__name__
    emit({"kind": kind, "seconds": time.monotonic() - start, "error": error})


def send_text(kind: str, index: int) -> None:
    body = json.dumps({"text": make_text(index)}).encode()
    send(kind, "/evaluate/text", body, "application/json")


def send_image(kind: str) -> None:
    send(kind, "/evaluate/image", WEBP_25MP, "image/webp")


def burst(first_index: int) -> None:
    with ThreadPoolExecutor(BURST_TEXTS + BURST_IMAGES) as pool:
        futures = [
            pool.submit(send_text, "burst_text", first_index + offset)
            for offset in range(BURST_TEXTS)
        ]
        futures += [pool.submit(send_image, "burst_image") for _ in range(BURST_IMAGES)]
    for future in futures:
        future.result()


def wait_until_ready() -> None:
    deadline = time.monotonic() + HEALTH_TIMEOUT_SECONDS
    while time.monotonic() < deadline:
        try:
            urllib.request.urlopen(f"http://{SERVICE}:8000/health", timeout=10)
            return
        except OSError:
            time.sleep(2)
    sys.exit("/health no ha respost 200 a temps")


def run_load(texts: int) -> None:
    wait_until_ready()
    for _ in range(SINGLE_IMAGES):
        send_image("image")
    # Els índexs de les ràfegues són negatius per no repetir els de la sèrie.
    next_index = -1_000_000
    for _ in range(BURST_ROUNDS):
        burst(next_index)
        next_index += BURST_TEXTS
    for index in range(texts):
        send_text("text", index)
    # Una altra tanda quan el servei ja ha avaluat tota la sèrie.
    for _ in range(BURST_ROUNDS):
        burst(next_index)
        next_index += BURST_TEXTS
    emit({"done": True})


# ── Mesura (al host) ─────────────────────────────────────────────────────────


def docker(*args: str) -> str | None:
    """Sortida d'una ordre de Docker, o `None` si falla."""
    try:
        result = subprocess.run(
            ["docker", *args],
            capture_output=True,
            text=True,
            timeout=DOCKER_TIMEOUT_SECONDS,
            # Perquè un Ctrl-C al terminal no mati també les ordres de neteja.
            start_new_session=True,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    return result.stdout.strip() if result.returncode == 0 else None


def say(text: str, descriptor: int) -> None:
    """Escriu en segon pla: ni falla ni s'espera, encara que el terminal no respongui.

    Sense cap fil, un avís es descarta i l'informe (stdout) s'escriu directament.
    """
    data = f"{text}\n".encode()

    def write(previous: threading.Thread | None) -> None:
        if previous is not None:
            previous.join(REPORT_DRAIN_SECONDS)
        rest = data
        try:
            # Sense `sys.stderr`: el seu pany encallaria el tancament de Python.
            while rest:
                rest = rest[os.write(descriptor, rest) :]
        except OSError:
            pass

    # El fil hereta la màscara: així les senyals sempre arriben al fil principal.
    mask = signal.pthread_sigmask(signal.SIG_BLOCK, SIGNALS)
    started = False
    try:
        with WRITERS_LOCK:
            previous = WRITERS.get(descriptor)
            try:
                thread = threading.Thread(target=write, args=(previous,), daemon=True)
                thread.start()
            except (RuntimeError, MemoryError):
                pass
            else:
                WRITERS[descriptor] = thread
                started = True
    finally:
        signal.pthread_sigmask(signal.SIG_SETMASK, mask)
    # Escriure un avís aquí podria encallar la neteja: només l'informe, que va al final.
    if not started and descriptor == 1:
        write(previous)


def drain() -> None:
    """Dona temps, amb un màxim, que surti el que queda per escriure."""
    start = time.monotonic()
    for descriptor, thread in list(WRITERS.items()):
        limit = REPORT_DRAIN_SECONDS if descriptor == 1 else DRAIN_SECONDS
        thread.join(max(0, start + limit - time.monotonic()))


def warn(text: str) -> None:
    say(text, 2)


def api_healthy() -> bool:
    return docker("inspect", "-f", "{{.State.Health.Status}}", API) == "healthy"


def cgroup(name: str) -> str | None:
    return docker("exec", SERVICE, "cat", f"/sys/fs/cgroup/{name}")


def counter(content: str | None, key: str) -> int | None:
    """Valor d'una línia `clau valor` d'un fitxer del cgroup."""
    for line in (content or "").splitlines():
        name, _, value = line.partition(" ")
        if name == key:
            return int(value)
    return None


def percentile(ordered: list[float], percent: int) -> float:
    return ordered[math.ceil(len(ordered) * percent / 100) - 1]


def summarize(results: list[dict[str, Any]]) -> dict[str, Any]:
    summary = {}
    for kind in sorted({r["kind"] for r in results}):
        seconds = sorted(r["seconds"] for r in results if r["kind"] == kind)
        errors = [r["error"] for r in results if r["kind"] == kind and r["error"]]
        summary[kind] = {
            "requests": len(seconds),
            "failures": len(errors),
            "errors": {e: errors.count(e) for e in sorted(set(errors))},
            "p50_s": round(percentile(seconds, 50), 2),
            "p95_s": round(percentile(seconds, 95), 2),
            "max_s": round(seconds[-1], 2),
        }
    return summary


def ignore_signals() -> None:
    for number in SIGNALS:
        signal.signal(number, signal.SIG_IGN)


def interrupt(*_: object) -> None:
    # Una segona senyal no ha d'interrompre la neteja.
    ignore_signals()
    raise KeyboardInterrupt


def mem_available() -> int | None:
    """`MemAvailable` del host, en bytes."""
    try:
        content = Path("/proc/meminfo").read_text()
        for line in content.splitlines():
            if line.startswith("MemAvailable:"):
                return int(line.split()[1]) * 1024
    except (OSError, ValueError, IndexError):
        return None
    return None


def sample_cgroup() -> tuple[int | None, int | None]:
    """Memòria anònima i `memory.current - inactive_file`, amb un sol `docker exec`."""
    content = docker(
        *("exec", SERVICE, "cat"),
        *("/sys/fs/cgroup/memory.current", "/sys/fs/cgroup/memory.stat"),
    )
    if not content:
        return None, None
    current, _, stat = content.partition("\n")
    inactive = counter(stat, "inactive_file")
    used = int(current) - inactive if inactive is not None else None
    return counter(stat, "anon"), used


def abort(owned: list[str]) -> None:
    """Mata primer el servei, que és qui gasta memòria, i després la càrrega."""
    # `owned` s'omple en ordre de creació: el servei és el primer.
    failed = [name for name in list(owned) if docker("kill", name) is None]
    # Els avisos, al final: escriure'ls es pot encallar i no ha d'ajornar cap `kill`.
    for name in failed:
        warn(f"No s'ha pogut matar {name}. Feu-ho a mà: docker rm -f {name}")


def guard_host_memory(
    owned: list[str],
    samples: list[int],
    critical: threading.Event,
    stop: threading.Event,
) -> None:
    """Fil que vigila `MemAvailable` fins a `stop`; si és crítica, mata els contenidors."""
    while not critical.is_set():
        try:
            available = mem_available()
        except Exception:  # noqa: BLE001
            # Si el fil morís, la mesura seguiria sense vigilància.
            available = None
        if available is not None:
            samples.append(available)
        if host_memory_critical(available):
            critical.set()
            abort(owned)
            warn("Memòria del host crítica o il·legible: s'avorta.")
        elif stop.wait(SAMPLE_SECONDS):
            return
    # El primer `kill` pot haver arribat abans que el contenidor corregués: s'insisteix.
    while not stop.wait(SAMPLE_SECONDS):
        for name in list(owned):
            docker("kill", name)


def start_guard(thread: threading.Thread) -> None:
    # El fil hereta la màscara: així les senyals sempre arriben al fil principal.
    signal.pthread_sigmask(signal.SIG_BLOCK, SIGNALS)
    try:
        thread.start()
    finally:
        signal.pthread_sigmask(signal.SIG_UNBLOCK, SIGNALS)


def watch(
    loader: subprocess.Popen[bytes],
    owned: list[str],
    guard_api: bool,
    samples: dict[str, list[int]],
    critical: threading.Event,
) -> str | None:
    """Mostreja i vigila l'API fins que acaba la càrrega; torna el motiu si s'avorta."""
    while loader.poll() is None and not critical.is_set():
        anon, used = sample_cgroup()
        if anon is not None:
            samples["anon"].append(anon)
        if used is not None:
            samples["used"].append(used)
        if guard_api and not api_healthy():
            abort(owned)
            warn("L'API ha deixat d'estar healthy: s'avorta.")
            return "api_unhealthy"
        critical.wait(SAMPLE_SECONDS)
    return None


def create(owned: list[str], name: str, *args: str) -> bool:
    """Crea (sense arrencar) un contenidor i l'anota com a propi d'aquesta execució."""
    # Les senyals esperen: si no, no se sabria si el contenidor ha quedat creat.
    signal.pthread_sigmask(signal.SIG_BLOCK, SIGNALS)
    try:
        created = docker("create", "--name", name, "--pull", "never", *args) is not None
        if created:
            owned.append(name)
        else:
            warn(
                f"No s'ha pogut crear {name}. Comproveu amb `docker ps -a`; "
                f"si hi és: docker rm -f {name}"
            )
    finally:
        signal.pthread_sigmask(signal.SIG_UNBLOCK, SIGNALS)
    return created


def remove(names: list[str]) -> None:
    for name in names:
        if docker("rm", "-f", name) is None:
            warn(f"No s'ha pogut eliminar {name}. Feu-ho a mà: docker rm -f {name}")


def read_service() -> tuple[str | None, str | None]:
    """`memory.events` i l'estat del servei; cal fer-ho abans d'eliminar-lo."""
    inspected = docker(
        "inspect", "-f", "{{.State.OOMKilled}} {{.RestartCount}}", SERVICE
    )
    return cgroup("memory.events"), inspected


def read_load(
    output: bytes,
) -> tuple[list[dict[str, Any]], dict[str, Any] | None, bool]:
    """Resultats, línia final i si alguna línia de la càrrega és il·legible."""
    results: list[dict[str, Any]] = []
    done = None
    corrupt = False
    for line in output.splitlines():
        try:
            message = json.loads(line)
            if "kind" in message:
                results.append(message)
            elif message["done"]:
                done = message
        except (ValueError, KeyError, TypeError):
            corrupt = True
    return results, done, corrupt


def measure(texts: int, without_api: bool) -> int:
    guard_api = api_healthy()
    if not guard_api and not without_api:
        warn(f"{API} no existeix o no està healthy: no es mesura.")
        return 2
    names = docker("ps", "-a", "--format", "{{.Names}}")
    if names is None:
        warn("No es pot consultar Docker: no es mesura.")
        return 2
    existing = [name for name in (SERVICE, LOADER) if name in names.split()]
    if existing:
        warn(
            f"Ja existeix {' i '.join(existing)}: no es mesura ni s'esborra. Si no hi "
            f"ha cap altra mesura en marxa: docker rm -f {' '.join(existing)}"
        )
        return 2
    available_before = mem_available()
    if not can_start(available_before):
        warn(f"Memòria disponible insuficient o il·legible ({available_before} bytes).")
        return 2

    # Perquè Ctrl-C, una desconnexió o un `kill` passin pel `finally`.
    for number in SIGNALS:
        signal.signal(number, interrupt)
    script = Path(__file__).resolve()
    service_args = (
        *("--network", NETWORK, "--cpus", "1.0", "--oom-score-adj", "1000"),
        *("--memory", SERVICE_MEMORY, "--memory-swap", SERVICE_MEMORY),
        IMAGE,
    )
    loader_args = (
        *("--network", NETWORK, "--oom-score-adj", "1000"),
        *("--memory", LOADER_MEMORY, "--memory-swap", LOADER_MEMORY),
        *("-v", f"{script}:/measure.py:ro", IMAGE),
        *("python", "/measure.py", "--load", "--texts", str(texts)),
    )
    owned: list[str] = []
    samples: dict[str, list[int]] = {"anon": [], "used": [], "available": []}
    loader = None
    aborted = None
    finished = False
    events = inspected = None
    critical = threading.Event()
    stop = threading.Event()
    guard_thread = threading.Thread(
        target=guard_host_memory,
        args=(owned, samples["available"], critical, stop),
    )
    started = time.monotonic()
    with tempfile.TemporaryFile() as output:
        try:
            try:
                start_guard(guard_thread)
                if not create(owned, SERVICE, *service_args):
                    return 2
                # Amb la memòria crítica no s'arrenca res més, però sí que hi ha informe.
                up = not critical.is_set() and docker("start", SERVICE) is not None
                readable = up and cgroup("memory.events") is not None
                if not critical.is_set():
                    if not up:
                        warn(f"No s'ha pogut arrencar {SERVICE}: no es mesura.")
                        return 2
                    if not readable:
                        warn("No es pot llegir memory.events: no es mesura.")
                        return 2
                    if not create(owned, LOADER, *loader_args):
                        return 2
                if not critical.is_set():
                    loader = subprocess.Popen(
                        ["docker", "start", "--attach", LOADER],
                        stdout=output,
                        start_new_session=True,
                    )
                    aborted = watch(loader, owned, guard_api, samples, critical)
                    if aborted is None and not critical.is_set():
                        loader.wait(timeout=DOCKER_TIMEOUT_SECONDS)
                        finished = True
            finally:
                ignore_signals()
        except KeyboardInterrupt:
            aborted = "interrupted"
            warn("Interrompuda: s'eliminen els contenidors.")
        finally:
            # Una lectura es pot encallar: només es fa si la càrrega ha acabat bé.
            read = finished and not critical.is_set()
            try:
                if critical.is_set():
                    # Els `kill` del fil no s'han de creuar amb l'eliminació.
                    stop.set()
                    guard_thread.join()
                if read:
                    events, inspected = read_service()
            finally:
                # Matar el client de Docker no atura el contenidor: cal eliminar-lo.
                # Sense lectures, el servei primer, que és qui gasta memòria; si no, la
                # càrrega primer, perquè no apunti errors que no són de la mesura.
                remove(owned[::-1] if read else owned)
                stop.set()
                if guard_thread.ident is not None:
                    guard_thread.join()
                if loader is not None:
                    loader.kill()
                    try:
                        loader.wait(timeout=DOCKER_TIMEOUT_SECONDS)
                    except subprocess.TimeoutExpired:
                        warn("El client de la càrrega no acaba.")
        if critical.is_set():
            aborted = "host_memory"
        output.seek(0)
        results, done, corrupt = read_load(output.read())

    state = inspected.split() if inspected else None
    # Una càrrega a mitges o una línia il·legible no poden donar el recompte per bo.
    complete = done is not None and not corrupt
    # El fil de vigilància ja ha acabat: no s'hi afegiran més mostres.
    min_available = min(samples["available"], default=None)
    measurement = Measurement(
        min_host_available_bytes=min_available,
        oom_killed=state[0] == "true" if state else None,
        oom_kills=counter(events, "oom_kill"),
        restarts=int(state[1]) if state else None,
        requests=len(results) if complete else None,
        failures=sum(1 for r in results if r["error"]) if complete else None,
        texts=texts,
    )
    reasons = verdict(measurement)
    complies = not reasons and aborted is None
    # De les mostres, només la memòria disponible del host entra al veredicte.
    report = {
        "verdict": "compleix" if complies else "no compleix",
        "reasons": reasons,
        "aborted": aborted,
        "api_watched": guard_api,
        "measurement": asdict(measurement),
        "memory_events": events.splitlines() if events else None,
        "host_mem_available_before_service_bytes": available_before,
        "max_sampled_anon_bytes": max(samples["anon"], default=None),
        "max_sampled_current_minus_inactive_file_bytes": max(
            samples["used"], default=None
        ),
        "min_sampled_host_mem_available_bytes": min_available,
        "answered_requests": len(results),
        "duration_s": round(time.monotonic() - started),
        "by_kind": summarize(results),
    }
    # Els avisos, abans que l'informe si tots dos van al mateix terminal.
    drain()
    say(json.dumps(report, indent=2), 1)
    return 0 if complies else 1


def main() -> int:
    parser = argparse.ArgumentParser(description="Mesura de càrrega de `moderation`.")
    parser.add_argument(
        "--texts",
        type=int,
        default=DEFAULT_TEXTS,
        help="textos de la sèrie llarga (per defecte %(default)s)",
    )
    parser.add_argument(
        "--without-api",
        action="store_true",
        help=f"mesura encara que {API} no estigui healthy (sense vigilar l'API)",
    )
    parser.add_argument("--load", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.load:
        run_load(args.texts)
        return 0
    try:
        return measure(args.texts, args.without_api)
    finally:
        drain()


if __name__ == "__main__":
    sys.exit(main())
