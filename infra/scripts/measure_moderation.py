"""Mesura de càrrega del contenidor `moderation` i veredicte (TG-101, #513; stdlib).

L'executa una persona al host, amb el contenidor ja arrencat (guia a
infra/moderation/README.md). La càrrega surt d'un segon contenidor temporal que executa
aquest mateix fitxer amb `--load`. El host pot tenir Python 3.12.
"""

import argparse
import json
import math
import random
import signal
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

PEAK_LIMIT_BYTES = int(2.2 * 1024**3)

SERVICE = "perseida-moderation-mesura"
LOADER = "perseida-moderation-mesura-carrega"
API = "perseida-api"
IMAGE = "perseida-moderation:latest"
NETWORK = "perseida_internal"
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

    peak_bytes: int | None
    oom_killed: bool | None
    oom_kills: int | None
    restarts: int | None
    requests: int | None
    failures: int | None


def verdict(m: Measurement) -> list[str]:
    """Codis dels motius d'incompliment; llista buida si compleix."""
    reasons = []
    if None in asdict(m).values():
        reasons.append("missing_data")
    if m.peak_bytes is not None and m.peak_bytes > PEAK_LIMIT_BYTES:
        reasons.append("memory")
    if m.oom_killed or m.oom_kills:
        reasons.append("oom")
    if m.restarts:
        reasons.append("restarts")
    if m.requests == 0:
        reasons.append("no_requests")
    if m.failures:
        reasons.append("requests_failed")
    return reasons


# ── Càrrega (dins del contenidor temporal) ───────────────────────────────────


def make_text(index: int) -> str:
    """Text inofensiu, diferent per a cada índex, de `TEXT_LENGTH` caràcters."""
    chooser = random.Random(index)
    text = f"Nota d'observació {index}."
    while len(text) < TEXT_LENGTH:
        text += " " + chooser.choice(SENTENCES)
    return text[:TEXT_LENGTH]


def emit(message: dict[str, Any]) -> None:
    print(json.dumps(message), flush=True)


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
        for offset in range(BURST_TEXTS):
            pool.submit(send_text, "burst_text", first_index + offset)
        for _ in range(BURST_IMAGES):
            pool.submit(send_image, "burst_image")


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
    peak = Path("/sys/fs/cgroup/memory.peak")
    emit({"done": True, "loader_peak_bytes": int(peak.read_text())})


# ── Mesura (al host) ─────────────────────────────────────────────────────────


def docker(*args: str) -> str | None:
    """Sortida d'una ordre de Docker, o `None` si falla."""
    try:
        result = subprocess.run(
            ["docker", *args],
            capture_output=True,
            text=True,
            timeout=DOCKER_TIMEOUT_SECONDS,
        )
    except subprocess.TimeoutExpired:
        return None
    return result.stdout.strip() if result.returncode == 0 else None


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


def interrupt(*_: object) -> None:
    raise KeyboardInterrupt


def mem_available() -> int | None:
    """`MemAvailable` del host, en bytes."""
    try:
        content = Path("/proc/meminfo").read_text()
    except OSError:
        return None
    for line in content.splitlines():
        if line.startswith("MemAvailable:"):
            return int(line.split()[1]) * 1024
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


def watch(
    loader: subprocess.Popen[bytes], guard: bool
) -> tuple[dict[str, int | None], bool]:
    """Mostreja la memòria i vigila l'API fins que acaba la càrrega."""
    anons: list[int] = []
    useds: list[int] = []
    availables: list[int] = []
    aborted = False
    while loader.poll() is None:
        anon, used = sample_cgroup()
        available = mem_available()
        if anon is not None:
            anons.append(anon)
        if used is not None:
            useds.append(used)
        if available is not None:
            availables.append(available)
        if guard and not api_healthy():
            print("L'API ha deixat d'estar healthy: s'avorta.", file=sys.stderr)
            docker("kill", LOADER)
            docker("kill", SERVICE)
            aborted = True
            break
        time.sleep(SAMPLE_SECONDS)
    # Només informen: no entren al veredicte.
    samples = {
        "max_sampled_anon_bytes": max(anons, default=None),
        "max_sampled_current_minus_inactive_file_bytes": max(useds, default=None),
        "min_sampled_host_mem_available_bytes": min(availables, default=None),
    }
    return samples, aborted


def measure(texts: int, without_api: bool) -> int:
    guard = api_healthy()
    if not guard and not without_api:
        print(f"{API} no existeix o no està healthy: no es mesura.", file=sys.stderr)
        return 2
    if docker("inspect", "-f", "{{.State.Running}}", SERVICE) != "true":
        print(f"El contenidor {SERVICE} no està en marxa.", file=sys.stderr)
        return 2

    # Perquè una desconnexió o un `kill` també passin pel `finally`.
    signal.signal(signal.SIGTERM, interrupt)
    signal.signal(signal.SIGHUP, interrupt)
    script = Path(__file__).resolve()
    command = [
        *("docker", "run", "--rm", "--name", LOADER, "--pull", "never"),
        *("--network", NETWORK, "--oom-score-adj", "1000"),
        *("--memory", LOADER_MEMORY, "--memory-swap", LOADER_MEMORY),
        *("-v", f"{script}:/measure.py:ro", IMAGE),
        *("python", "/measure.py", "--load", "--texts", str(texts)),
    ]
    available_before = mem_available()
    started = time.monotonic()
    with tempfile.TemporaryFile() as output:
        loader = subprocess.Popen(command, stdout=output)
        try:
            samples, aborted = watch(loader, guard)
            loader.wait()
        finally:
            # Sempre: matar el client de `docker run` no atura el contenidor.
            loader.kill()
            loader.wait()
            docker("rm", "-f", LOADER)
        output.seek(0)
        messages = [json.loads(line) for line in output if line.startswith(b"{")]

    results = [m for m in messages if "kind" in m]
    done = next((m for m in messages if m.get("done")), None)
    events = cgroup("memory.events")
    peak = cgroup("memory.peak")
    inspected = docker(
        "inspect", "-f", "{{.State.OOMKilled}} {{.RestartCount}}", SERVICE
    )
    state = inspected.split() if inspected else None
    # Una càrrega a mitges no pot donar el recompte per bo.
    measurement = Measurement(
        peak_bytes=int(peak) if peak else None,
        oom_killed=state[0] == "true" if state else None,
        oom_kills=counter(events, "oom_kill"),
        restarts=int(state[1]) if state else None,
        requests=len(results) if done else None,
        failures=sum(1 for r in results if r["error"]) if done else None,
    )
    reasons = verdict(measurement)
    complies = not reasons and not aborted
    report = {
        "verdict": "compleix" if complies else "no compleix",
        "reasons": reasons,
        "aborted_api_unhealthy": aborted,
        "api_watched": guard,
        "measurement": asdict(measurement),
        "memory_events": events.splitlines() if events else None,
        "host_mem_available_before_load_bytes": available_before,
        **samples,
        "loader_peak_bytes": done["loader_peak_bytes"] if done else None,
        "texts_in_series": texts,
        "answered_requests": len(results),
        "duration_s": round(time.monotonic() - started),
        "by_kind": summarize(results),
    }
    print(json.dumps(report, indent=2))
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
        help=f"mesura encara que {API} no estigui healthy (sense protecció)",
    )
    parser.add_argument("--load", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.load:
        run_load(args.texts)
        return 0
    return measure(args.texts, args.without_api)


if __name__ == "__main__":
    sys.exit(main())
