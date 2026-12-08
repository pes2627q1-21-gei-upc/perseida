"""Proves del veredicte de la mesura del contenidor `moderation` (TG-101, #513; stdlib):

    python3 infra/scripts/test_measure_moderation.py

La lògica pura de decisió (criteris 3 i 10), el veredicte i les guardes de memòria del
host, i el cicle de vida de `measure()`: neteja, senyals i vigilància. No cal Docker ni
cap contenidor: `measure()` s'executa en un procés fill amb un `docker` fals com a únic
executable del PATH, que anota cada ordre i permet fer-les fallar o encallar-les.
`verdict()` torna els codis de TOTS els motius d'incompliment, cadascun un sol cop i en
qualsevol ordre; una llista buida vol dir que compleix. La latència i la memòria anònima
s'informen però no decideixen: per això no formen part de `Measurement`.

    memory           el mínim mostrejat de `MemAvailable` del host és de menys de
                     500 MiB (llindar sense validar)
    oom              `State.OOMKilled` o `oom_kill` > 0 a `memory.events`
    restarts         el contenidor s'ha reiniciat
    requests_failed  ha fallat alguna petició
    no_requests      no s'ha fet cap petició
    too_few_texts    la sèrie llarga té menys de 200 textos
    incomplete_load  les peticions no són exactament 51 més els textos de la sèrie
    missing_data     falta alguna dada (`None`)

Les 51 peticions de fora de la sèrie són 3 imatges soltes i 2 tandes de 3 ràfegues de
6 textos i 2 imatges.

La VM de producció té un kernel 5.15 (cgroup v2), sense `memory.peak`: el `docker` fals
es comporta igual i llegir-lo sempre falla. El contenidor del servei té un límit de
2300 MiB. Tocar-lo (`max` de `memory.events` > 0) no incompleix: les línies només
s'informen. Sense `memory.events`, o sense `oom_kill`, falta una dada.

`can_start()` només deixa començar amb 2,4 GiB o més de memòria disponible, i
`host_memory_critical()` la dona per crítica per sota de 150 MiB. Sense la dada, no es
comença i es considera crítica.
"""

import builtins
import io
import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from collections.abc import Callable
from contextlib import redirect_stdout
from dataclasses import fields, replace
from pathlib import Path
from typing import Any
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))

import measure_moderation  # noqa: E402
from measure_moderation import Measurement, verdict  # noqa: E402

START_MINIMUM = int(2.4 * 1024**3)
CRITICAL_BELOW = 150 * 1024**2
HOST_MINIMUM = 500 * 1024**2

SCRIPTS = Path(__file__).resolve().parent
SERVICE = measure_moderation.SERVICE
LOADER = measure_moderation.LOADER
API = measure_moderation.API
SIGNALS = (signal.SIGINT, signal.SIGTERM, signal.SIGHUP)
PLENTY = str(8 * 1024**3)
READ_EVENTS = ["exec", SERVICE, "cat", "/sys/fs/cgroup/memory.events"]
# Una ordre encallada ho està molt més que el marge que es dona per reaccionar.
HANG_SECONDS = 20
REACTION_SECONDS = 5
PATIENCE_SECONDS = 15
# Menys que els 30 s que s'espera stdout, i molt més que el que s'espera stderr.
SLOW_READER_SECONDS = 4

# El `docker` fals. L'estat dels contenidors i el que ha de fallar o encallar-se són
# fitxers del directori on és; cada ordre rebuda s'afegeix a `log` amb l'hora.
FAKE_DOCKER = r"""
import json, os, sys, time
from pathlib import Path

root = Path(__file__).resolve().parent
args = sys.argv[1:]
SERVICE, LOADER, API = @NAMES@


def log(**extra):
    entry = {"t": time.monotonic(), "pid": os.getpid(), "args": args, **extra}
    line = json.dumps(entry)
    with open(root / "log", "a") as stream:
        stream.write(line + "\n")


def flag(name):
    return (root / name).exists()


def state(name):
    try:
        return (root / ("state-" + name)).read_text()
    except OSError:
        return None


def set_state(name, value):
    (root / ("state-" + name)).write_text(value)


def hang(name):
    if flag("hang-" + name):
        log(hung=name)
        end = time.monotonic() + @HANG@
        while flag("hang-" + name) and time.monotonic() < end:
            time.sleep(0.05)


def fail():
    sys.exit(1)


log()
command, target = args[0], args[-1]
if command == "ps":
    print("\n".join(n for n in (SERVICE, LOADER) if state(n)))
elif command == "inspect":
    if target == API:
        hang("inspect-api")
        print("unhealthy" if flag("api-unhealthy") else "healthy")
    else:
        hang("inspect-service")
        if not state(target):
            fail()
        print("false 0")
elif command == "create":
    name = args[args.index("--name") + 1]
    if flag("create-fails-" + name):
        fail()
    set_state(name, "created")
elif command == "start" and "--attach" not in args:
    set_state(target, "running")
    hang("start-service")
elif command == "start":
    set_state(target, "running")
    seconds = float((root / "load-seconds").read_text())
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if state(target) != "running":
            sys.exit(137)
        time.sleep(0.05)
    for _ in range(251):
        print(json.dumps({"kind": "text", "seconds": 0.1, "error": None}))
    print(json.dumps({"done": True}))
    set_state(target, "exited")
elif command == "exec":
    hang("exec-service")
    if state(args[1]) != "running":
        fail()
    for path in args[3:]:
        name = path.rsplit("/", 1)[-1]
        if name == "memory.current":
            print(1024**3)
        elif name == "memory.stat":
            print("anon 1000\ninactive_file 10")
        elif name == "memory.events":
            if flag("events-unreadable"):
                fail()
            custom = root / "memory-events"
            if custom.exists():
                print(custom.read_text())
            else:
                print("low 0\nhigh 0\nmax 0\noom 0\noom_kill 0")
        else:
            # Kernel 5.15: no hi ha `memory.peak`; qualsevol altre fitxer tampoc.
            fail()
elif command == "kill":
    if flag("kill-fails") or state(target) != "running":
        fail()
    set_state(target, "exited")
elif command == "stop":
    if not state(target):
        fail()
    set_state(target, "exited")
elif command == "rm":
    if flag("rm-fails-" + target):
        fail()
    (root / ("state-" + target)).unlink(missing_ok=True)
else:
    sys.exit(64)
"""

# Executa `main()`, sense arguments, amb la memòria del host llegida d'un fitxer. Abans
# comprova que l'únic `docker` que es pot trobar és el fals. Amb el fitxer
# `thread-fails`, no es pot arrencar cap altre fil que el guardià.
LAUNCHER = """
import shutil, sys, threading
from pathlib import Path

root = Path(sys.argv[1])
if shutil.which("docker") != str(root / "docker"):
    sys.exit(97)
sys.path.insert(0, sys.argv[2])
import measure_moderation


calls = []


def mem_available():
    value = (root / "mem").read_text()
    # Amb `mem-only-first`, només es pot llegir abans de començar.
    if calls and (root / "mem-only-first").exists():
        value = "none"
    calls.append(value)
    with open(root / "mem-reads", "a") as stream:
        stream.write(value + "\\n")
    if value == "raise":
        raise RuntimeError("fallada provocada")
    return None if value == "none" else int(value)


measure_moderation.mem_available = mem_available
guard = measure_moderation.guard_host_memory
thread_start = threading.Thread.start


def start(thread):
    flag = root / "thread-fails"
    if getattr(thread, "_target", None) is not guard and flag.exists():
        errors = {"RuntimeError": RuntimeError, "MemoryError": MemoryError}
        raise errors[flag.read_text()]("fallada provocada")
    thread_start(thread)


threading.Thread.start = start
sys.argv = ["measure_moderation.py"]
sys.exit(measure_moderation.main())
"""


def passing() -> Measurement:
    """Una càrrega completa que compleix: 200 textos de sèrie i 51 + 200 peticions."""
    return Measurement(
        min_host_available_bytes=8 * 1024**3,
        oom_killed=False,
        oom_kills=0,
        restarts=0,
        requests=251,
        failures=0,
        texts=200,
    )


class VerdictTest(unittest.TestCase):
    def assert_reasons(self, expected: list[str], **changes: Any) -> None:
        # Ordenades: l'ordre és lliure, però un codi repetit fa fallar la prova.
        self.assertEqual(
            sorted(verdict(replace(passing(), **changes))), sorted(expected)
        )

    def test_tg101_complies_when_everything_is_within_bounds(self) -> None:
        self.assert_reasons([])

    def test_tg101_fails_with_a_single_successful_request(self) -> None:
        self.assert_reasons(["incomplete_load"], requests=1)

    def test_tg101_complies_with_a_series_longer_than_200_texts(self) -> None:
        for texts, requests in ((201, 252), (1000, 1051)):
            with self.subTest(texts=texts):
                self.assert_reasons([], texts=texts, requests=requests)

    def test_tg101_fails_with_a_series_of_199_texts(self) -> None:
        self.assert_reasons(["too_few_texts"], texts=199, requests=250)

    def test_tg101_fails_with_a_complete_load_without_series(self) -> None:
        self.assert_reasons(["too_few_texts"], texts=0, requests=51)

    def test_tg101_fails_with_one_request_less_than_expected(self) -> None:
        self.assert_reasons(["incomplete_load"], requests=250)

    def test_tg101_fails_with_one_request_more_than_expected(self) -> None:
        self.assert_reasons(["incomplete_load"], requests=252)

    def test_tg101_expected_requests_follow_the_length_of_the_series(self) -> None:
        # 251 peticions són una càrrega completa per a 200 textos, no per a 201.
        self.assert_reasons(["incomplete_load"], texts=201)

    def test_tg101_reports_short_series_and_incomplete_load_together(self) -> None:
        self.assert_reasons(["incomplete_load", "too_few_texts"], texts=199)

    def test_tg101_complies_with_exactly_500_mib_of_host_memory(self) -> None:
        self.assert_reasons([], min_host_available_bytes=HOST_MINIMUM)

    def test_tg101_fails_with_one_byte_less_than_500_mib_of_host_memory(self) -> None:
        self.assert_reasons(["memory"], min_host_available_bytes=HOST_MINIMUM - 1)

    def test_tg101_fails_without_any_available_host_memory(self) -> None:
        # Zero és una mostra, no una dada que falta.
        self.assert_reasons(["memory"], min_host_available_bytes=0)

    def test_tg101_fails_without_host_memory_samples(self) -> None:
        self.assert_reasons(["missing_data"], min_host_available_bytes=None)

    def test_tg101_the_memory_limit_counter_is_not_part_of_the_verdict(self) -> None:
        self.assertNotIn("memory_max_events", [f.name for f in fields(Measurement)])

    def test_tg101_fails_when_docker_reports_oom_killed(self) -> None:
        self.assert_reasons(["oom"], oom_killed=True)

    def test_tg101_fails_when_the_cgroup_counts_an_oom_kill(self) -> None:
        # Un procés fill mort per OOM no marca `State.OOMKilled`.
        self.assert_reasons(["oom"], oom_kills=1)

    def test_tg101_reports_oom_once_when_both_sources_see_it(self) -> None:
        self.assert_reasons(["oom"], oom_killed=True, oom_kills=3)

    def test_tg101_fails_after_one_restart(self) -> None:
        self.assert_reasons(["restarts"], restarts=1)

    def test_tg101_fails_when_one_request_fails(self) -> None:
        self.assert_reasons(["requests_failed"], failures=1)

    def test_tg101_fails_when_every_request_fails(self) -> None:
        self.assert_reasons(["requests_failed"], failures=passing().requests)

    def test_tg101_fails_without_any_request(self) -> None:
        self.assert_reasons(["incomplete_load", "no_requests"], requests=0)

    def test_tg101_fails_when_any_datum_is_missing(self) -> None:
        for field in fields(Measurement):
            with self.subTest(field.name):
                self.assert_reasons(["missing_data"], **{field.name: None})

    def test_tg101_reports_missing_data_once_when_everything_is_missing(self) -> None:
        everything = {f.name: None for f in fields(Measurement)}
        self.assert_reasons(["missing_data"], **everything)

    def test_tg101_reports_every_reason_at_once(self) -> None:
        self.assert_reasons(
            [
                "incomplete_load",
                "memory",
                "oom",
                "requests_failed",
                "restarts",
                "too_few_texts",
            ],
            texts=199,
            min_host_available_bytes=HOST_MINIMUM - 1,
            oom_killed=True,
            oom_kills=1,
            restarts=2,
            failures=5,
        )

    def test_tg101_missing_data_does_not_hide_the_other_reasons(self) -> None:
        self.assert_reasons(
            ["missing_data", "memory", "restarts"],
            min_host_available_bytes=HOST_MINIMUM - 1,
            restarts=1,
            oom_killed=None,
        )

    def test_tg101_short_series_is_reported_without_the_request_count(self) -> None:
        self.assert_reasons(["missing_data", "too_few_texts"], texts=199, requests=None)

    def test_tg101_load_is_not_compared_without_the_series_length(self) -> None:
        for requests, expected in (
            (7, ["missing_data"]),
            (0, ["missing_data", "no_requests"]),
        ):
            with self.subTest(requests=requests):
                self.assert_reasons(expected, texts=None, requests=requests)

    def test_tg101_one_oom_source_is_enough_when_the_other_is_missing(self) -> None:
        for changes in (
            {"oom_killed": True, "oom_kills": None},
            {"oom_killed": None, "oom_kills": 1},
        ):
            with self.subTest(**changes):
                self.assert_reasons(["missing_data", "oom"], **changes)

    def test_tg101_no_requests_is_reported_with_the_other_reasons(self) -> None:
        self.assert_reasons(
            ["incomplete_load", "no_requests", "restarts"], requests=0, restarts=1
        )


class CanStartTest(unittest.TestCase):
    def test_tg101_starts_with_exactly_2_4_gib_available(self) -> None:
        self.assertIs(measure_moderation.can_start(START_MINIMUM), True)

    def test_tg101_starts_with_more_than_2_4_gib_available(self) -> None:
        self.assertIs(measure_moderation.can_start(8 * 1024**3), True)

    def test_tg101_does_not_start_with_one_byte_less_than_2_4_gib(self) -> None:
        self.assertIs(measure_moderation.can_start(START_MINIMUM - 1), False)

    def test_tg101_does_not_start_without_available_memory(self) -> None:
        self.assertIs(measure_moderation.can_start(0), False)

    def test_tg101_does_not_start_when_available_memory_is_unknown(self) -> None:
        self.assertIs(measure_moderation.can_start(None), False)


class HostMemoryCriticalTest(unittest.TestCase):
    def test_tg101_exactly_150_mib_is_not_critical(self) -> None:
        self.assertIs(measure_moderation.host_memory_critical(CRITICAL_BELOW), False)

    def test_tg101_more_than_150_mib_is_not_critical(self) -> None:
        self.assertIs(measure_moderation.host_memory_critical(1024**3), False)

    def test_tg101_one_byte_less_than_150_mib_is_critical(self) -> None:
        critical = measure_moderation.host_memory_critical(CRITICAL_BELOW - 1)
        self.assertIs(critical, True)

    def test_tg101_no_available_memory_is_critical(self) -> None:
        self.assertIs(measure_moderation.host_memory_critical(0), True)

    def test_tg101_unknown_available_memory_is_critical(self) -> None:
        self.assertIs(measure_moderation.host_memory_critical(None), True)


class SamplingIntervalTest(unittest.TestCase):
    def test_tg101_samples_every_second(self) -> None:
        self.assertEqual(measure_moderation.SAMPLE_SECONDS, 1)


class LoaderWithoutMemoryPeakTest(unittest.TestCase):
    """`run_load()` en un kernel sense `memory.peak`, sense cap petició real."""

    def test_tg101_load_ends_with_done_without_memory_peak(self) -> None:
        real_open = io.open

        def kernel_5_15(file: Any, *args: Any, **kwargs: Any) -> Any:
            if str(file).endswith("memory.peak"):
                raise FileNotFoundError(2, "No such file or directory", str(file))
            return real_open(file, *args, **kwargs)

        output = io.StringIO()
        with (
            mock.patch.object(measure_moderation, "wait_until_ready"),
            mock.patch.object(measure_moderation, "send_text") as send_text,
            mock.patch.object(measure_moderation, "send_image"),
            mock.patch.object(io, "open", kernel_5_15),
            mock.patch.object(builtins, "open", kernel_5_15),
            redirect_stdout(output),
        ):
            measure_moderation.run_load(1)

        self.assertTrue(send_text.called)
        lines = [json.loads(line) for line in output.getvalue().splitlines()]
        self.assertEqual(lines, [{"done": True}])


def read_log(root: Path) -> list[dict[str, Any]]:
    try:
        content = (root / "log").read_text()
    except OSError:
        return []
    # L'última línia pot estar a mig escriure.
    return [json.loads(line) for line in content.split("\n")[:-1]]


def kill_processes(root: Path, processes: list[subprocess.Popen[bytes]]) -> None:
    for path in root.glob("hang-*"):
        path.unlink()
    for process in processes:
        process.kill()
        process.wait()
    # Les ordres de Docker tenen sessió pròpia: es maten una per una.
    for pid in {entry["pid"] for entry in read_log(root)}:
        try:
            if str(root).encode() in Path(f"/proc/{pid}/cmdline").read_bytes():
                os.kill(pid, signal.SIGKILL)
        except OSError:
            pass


class MeasureCase(unittest.TestCase):
    """`measure()` en un procés fill contra el `docker` fals."""

    def setUp(self) -> None:
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name).resolve()
        fake = FAKE_DOCKER.replace("@NAMES@", repr((SERVICE, LOADER, API)))
        fake = fake.replace("@HANG@", str(HANG_SECONDS))
        (self.root / "docker").write_text(f"#!{sys.executable} -IS\n{fake}")
        (self.root / "docker").chmod(0o755)
        (self.root / "launcher.py").write_text(LAUNCHER)
        self.set("mem", PLENTY)
        self.set("load-seconds", "60")
        # Un test amb subtests crida `setUp` més d'un cop: cada neteja rep el seu
        # directori i els seus processos. S'executa abans d'esborrar el directori.
        self.processes: list[subprocess.Popen[bytes]] = []
        self.addCleanup(kill_processes, self.root, self.processes)

    def set(self, name: str, value: str = "") -> None:
        temporary = self.root / f"{name}.tmp"
        temporary.write_text(value)
        temporary.replace(self.root / name)

    def unset(self, name: str) -> None:
        (self.root / name).unlink(missing_ok=True)

    def start(self, stderr: int | None = None, stdout: int | None = None) -> None:
        # Sense cap altre directori al PATH, i amb un dimoni inexistent per si de cas:
        # no es pot arribar al Docker real.
        environment = {
            "PATH": str(self.root),
            "DOCKER_HOST": f"unix://{self.root}/no-hi-ha-dimoni",
            "PYTHONDONTWRITEBYTECODE": "1",
        }
        self.assertEqual(
            shutil.which("docker", path=environment["PATH"]), str(self.root / "docker")
        )
        # Sortides a fitxer: un procés orfe no pot deixar la prova esperant.
        with (
            open(self.root / "stdout", "wb") as out,
            open(self.root / "stderr", "wb") as err,
        ):
            process = subprocess.Popen(
                [sys.executable, str(self.root / "launcher.py")]
                + [str(self.root), str(SCRIPTS)],
                env=environment,
                stdin=subprocess.DEVNULL,
                stdout=out if stdout is None else stdout,
                stderr=err if stderr is None else stderr,
                start_new_session=True,
            )
        self.processes.append(process)
        self.process = process

    def log(self) -> list[dict[str, Any]]:
        return read_log(self.root)

    def commands(self) -> list[list[str]]:
        return [entry["args"] for entry in self.log() if "hung" not in entry]

    def find(
        self, match: Callable[[dict[str, Any]], bool], seconds: float
    ) -> dict[str, Any] | None:
        deadline = time.monotonic() + seconds
        while True:
            found = next((e for e in self.log() if match(e)), None)
            if found is not None or time.monotonic() >= deadline:
                return found
            time.sleep(0.05)

    def await_entry(self, match: Callable[[dict[str, Any]], bool]) -> None:
        if self.find(match, PATIENCE_SECONDS) is None:
            self.fail(f"No ha arribat l'ordre esperada: {self.commands()} {self.err()}")

    def await_load(self) -> None:
        """Espera que la càrrega corri i que ja s'hagi mostrejat el servei."""
        self.start()
        self.await_entry(lambda e: e["args"] == ["start", "--attach", LOADER])
        self.await_entry(lambda e: any("memory.current" in a for a in e["args"]))

    def await_hung(self, name: str) -> None:
        self.await_entry(lambda e: e.get("hung") == name)

    def finish(self) -> int:
        try:
            return self.process.wait(timeout=PATIENCE_SECONDS)
        except subprocess.TimeoutExpired:
            self.fail(f"measure() no acaba: {self.commands()} {self.err()}")

    def err(self) -> str:
        return (self.root / "stderr").read_text()

    def report(self) -> dict[str, Any]:
        output = (self.root / "stdout").read_text()
        self.assertTrue(output, f"No hi ha cap informe: {self.err()}")
        return json.loads(output)

    def remaining(self) -> list[str]:
        return [n for n in (SERVICE, LOADER) if (self.root / f"state-{n}").exists()]

    def stops(self, name: str) -> list[int]:
        """Posicions de les ordres que aturen o eliminen el contenidor."""
        return [
            position
            for position, args in enumerate(self.commands())
            if args[0] in ("kill", "stop", "rm") and args[-1] == name
        ]

    def assert_service_stopped_first(self) -> None:
        service, loader = self.stops(SERVICE), self.stops(LOADER)
        self.assertTrue(service, self.commands())
        if loader:
            self.assertLess(service[0], loader[0], self.commands())


class InterruptStopsServiceFirstTest(MeasureCase):
    def test_tg101_signal_stops_the_service_without_waiting_for_its_reads(
        self,
    ) -> None:
        for number in SIGNALS:
            with self.subTest(number.name):
                self.setUp()
                self.await_load()
                self.set("hang-exec-service")
                self.set("hang-inspect-service")
                sent = time.monotonic()
                self.process.send_signal(number)
                stop = self.find(
                    lambda e: (
                        e["args"][0] in ("kill", "stop", "rm")
                        and e["args"][-1] == SERVICE
                    ),
                    REACTION_SECONDS,
                )
                reads = [e["args"] for e in self.log() if e["t"] > sent]
                self.assertIsNotNone(
                    stop,
                    f"{REACTION_SECONDS} s després de {number.name} el servei encara "
                    f"no s'ha aturat; ordres des de la senyal: {reads}",
                )
                self.unset("hang-exec-service")
                self.unset("hang-inspect-service")
                self.assertEqual(self.finish(), 1, self.err())
                self.assertEqual(self.report()["aborted"], "interrupted")
                self.assertEqual(self.remaining(), [])


class HostMemoryWatchedWhileDockerHangsTest(MeasureCase):
    def assert_killed_while_hung(self, name: str) -> None:
        self.await_hung(name)
        dropped = time.monotonic()
        self.set("mem", str(CRITICAL_BELOW - 1))
        kill = self.find(
            lambda e: e["args"] == ["kill", SERVICE] and e["t"] >= dropped,
            REACTION_SECONDS,
        )
        self.assertIsNotNone(
            kill,
            f"Amb {name} encallat i la memòria crítica, en {REACTION_SECONDS} s no "
            f"hi ha hagut cap `docker kill {SERVICE}`",
        )
        self.unset(f"hang-{name}")
        self.assertEqual(self.finish(), 1, self.err())
        self.assertEqual(self.report()["aborted"], "host_memory")
        self.assert_service_stopped_first()
        self.assertEqual(self.remaining(), [])

    def test_tg101_kills_the_service_while_a_sampling_exec_hangs(self) -> None:
        self.await_load()
        self.set("hang-exec-service")
        self.assert_killed_while_hung("exec-service")

    def test_tg101_kills_the_service_while_the_api_inspect_hangs(self) -> None:
        self.await_load()
        self.set("hang-inspect-api")
        self.assert_killed_while_hung("inspect-api")

    def test_tg101_kills_the_service_while_an_exec_hangs_during_startup(self) -> None:
        self.set("hang-exec-service")
        self.start()
        self.assert_killed_while_hung("exec-service")
        self.assertNotIn(["start", "--attach", LOADER], self.commands())


def fill_pipe(descriptor: int) -> None:
    """Omple el pipe fins a l'últim byte: la propera escriptura s'hi encalla."""
    # El mode és compartit amb el procés fill: cal restaurar-lo.
    os.set_blocking(descriptor, False)
    try:
        for chunk in (b"." * 4096, b"."):
            try:
                while True:
                    os.write(descriptor, chunk)
            except BlockingIOError:
                pass
    finally:
        os.set_blocking(descriptor, True)


class BlockedTerminalTest(MeasureCase):
    """stderr és un pipe que ningú no llegeix, com un terminal bloquejat."""

    def setUp(self) -> None:
        super().setUp()
        self.reader, self.writer = os.pipe()
        # Es tanquen abans de matar els processos: qui hi estigui escrivint es
        # desencalla amb un error.
        self.addCleanup(os.close, self.writer)
        self.addCleanup(os.close, self.reader)

    def await_load_and_block_stderr(self) -> None:
        self.start(stderr=self.writer)
        self.await_entry(lambda e: e["args"] == ["start", "--attach", LOADER])
        self.await_entry(lambda e: any("memory.current" in a for a in e["args"]))
        fill_pipe(self.writer)

    def drain_until_exit(self) -> str:
        """Torna a llegir stderr fins que `measure()` acaba."""
        os.set_blocking(self.reader, False)
        received = bytearray()
        deadline = time.monotonic() + PATIENCE_SECONDS
        while True:
            exited = self.process.poll() is not None
            try:
                while chunk := os.read(self.reader, 65536):
                    received += chunk
            except BlockingIOError:
                pass
            if exited:
                return received.decode()
            if time.monotonic() >= deadline:
                self.fail(f"measure() no acaba: {self.commands()}")
            time.sleep(0.05)

    def assert_killed_before_warning(self, notice: str, aborted: str) -> None:
        for name in (SERVICE, LOADER):
            expected = ["kill", name]
            kill = self.find(
                lambda e, args=expected: e["args"] == args, REACTION_SECONDS
            )
            self.assertIsNotNone(
                kill,
                f"Amb stderr bloquejat, en {REACTION_SECONDS} s no hi ha hagut cap "
                f"`docker kill {name}`",
            )
        self.assertIn(notice, self.drain_until_exit())
        self.assertEqual(self.process.returncode, 1)
        self.assertEqual(self.report()["aborted"], aborted)
        self.assert_service_stopped_first()
        self.assertEqual(self.remaining(), [])

    def test_tg101_critical_memory_kills_before_warning_a_blocked_terminal(
        self,
    ) -> None:
        self.await_load_and_block_stderr()
        self.set("mem", str(CRITICAL_BELOW - 1))
        self.assert_killed_before_warning("Memòria del host crítica", "host_memory")

    def test_tg101_unhealthy_api_kills_before_warning_a_blocked_terminal(
        self,
    ) -> None:
        self.await_load_and_block_stderr()
        self.set("api-unhealthy")
        self.assert_killed_before_warning(
            "L'API ha deixat d'estar healthy", "api_unhealthy"
        )

    def assert_exits_without_draining(
        self, code: int, remaining: list[str] | None = None
    ) -> None:
        """`measure()` neteja i acaba sense que ningú no llegeixi stderr."""
        try:
            returned = self.process.wait(timeout=REACTION_SECONDS)
        except subprocess.TimeoutExpired:
            self.fail(
                f"Amb stderr bloquejat, en {REACTION_SECONDS} s measure() no acaba; "
                f"contenidors que queden: {self.remaining()}; "
                f"ordres: {self.commands()}"
            )
        self.assertEqual(self.remaining(), remaining or [], self.commands())
        self.assertEqual(returned, code, self.commands())

    def start_with_blocked_stderr(self) -> None:
        fill_pipe(self.writer)
        self.start(stderr=self.writer)

    def test_tg101_signal_removes_everything_with_a_blocked_terminal(self) -> None:
        for number in SIGNALS:
            with self.subTest(number.name):
                self.setUp()
                self.await_load_and_block_stderr()
                self.process.send_signal(number)
                self.assert_exits_without_draining(1)
                self.assertEqual(self.report()["aborted"], "interrupted")

    def test_tg101_unreadable_events_removes_the_service_with_a_blocked_terminal(
        self,
    ) -> None:
        self.set("events-unreadable")
        self.start_with_blocked_stderr()
        self.assert_exits_without_draining(2)
        self.assertIn(["start", SERVICE], self.commands())
        self.assertIn(READ_EVENTS, self.commands())
        self.assertNotIn(["start", "--attach", LOADER], self.commands())

    def test_tg101_failed_load_create_removes_the_service_with_a_blocked_terminal(
        self,
    ) -> None:
        self.set(f"create-fails-{LOADER}")
        self.start_with_blocked_stderr()
        self.assert_exits_without_draining(2)
        self.assertIn(["start", SERVICE], self.commands())
        # Ha de sortir per la creació fallida, no abans.
        self.assertTrue(
            any(a[0] == "create" and LOADER in a for a in self.commands()),
            self.commands(),
        )
        self.assertNotIn(["start", "--attach", LOADER], self.commands())

    def test_tg101_failed_removal_does_not_stop_the_next_one_with_a_blocked_terminal(
        self,
    ) -> None:
        # Amb la càrrega completa, la primera que s'elimina és la càrrega.
        self.set("load-seconds", "2")
        self.set(f"rm-fails-{LOADER}")
        self.await_load_and_block_stderr()
        self.assert_exits_without_draining(0, remaining=[LOADER])
        self.assertIn(["rm", "-f", SERVICE], self.commands())
        self.assertEqual(self.report()["verdict"], "compleix")

    def test_tg101_critical_memory_exits_without_draining_a_blocked_terminal(
        self,
    ) -> None:
        self.await_load_and_block_stderr()
        self.set("mem", str(CRITICAL_BELOW - 1))
        self.assert_exits_without_draining(1)
        self.assertEqual(self.report()["aborted"], "host_memory")

    def test_tg101_unhealthy_api_exits_without_draining_a_blocked_terminal(
        self,
    ) -> None:
        self.await_load_and_block_stderr()
        self.set("api-unhealthy")
        self.assert_exits_without_draining(1)
        self.assertEqual(self.report()["aborted"], "api_unhealthy")


class SlowReportReaderTest(MeasureCase):
    """stdout és un pipe ple que es comença a llegir uns segons més tard."""

    def test_tg101_report_arrives_whole_when_stdout_is_read_seconds_later(
        self,
    ) -> None:
        reader, writer = os.pipe()
        self.addCleanup(os.close, writer)
        self.addCleanup(os.close, reader)
        fill_pipe(writer)
        self.start(stdout=writer)
        self.await_entry(lambda e: any("memory.current" in a for a in e["args"]))
        self.process.send_signal(signal.SIGTERM)
        self.await_entry(lambda e: e["args"] == ["rm", "-f", LOADER])
        # El lector triga: no hi ha cap altra ordre per esperar.
        time.sleep(SLOW_READER_SECONDS)
        os.set_blocking(reader, False)
        received = bytearray()
        deadline = time.monotonic() + PATIENCE_SECONDS
        while True:
            exited = self.process.poll() is not None
            try:
                while chunk := os.read(reader, 65536):
                    received += chunk
            except BlockingIOError:
                pass
            if exited:
                break
            self.assertLess(time.monotonic(), deadline, "measure() no acaba")
            time.sleep(0.05)
        # El que hi havia al pipe són punts; després ve l'informe.
        output = received.decode().lstrip(".")
        self.assertTrue(output, f"L'informe s'ha perdut: {self.err()}")
        self.assertEqual(json.loads(output)["aborted"], "interrupted")
        self.assertEqual(self.process.returncode, 1, self.err())


class WriterThreadFailureTest(MeasureCase):
    """No es pot arrencar cap fil d'escriptura; el guardià sí que arrenca."""

    ERRORS = ("RuntimeError", "MemoryError")

    def test_tg101_failed_removal_does_not_stop_the_next_one_without_writer_threads(
        self,
    ) -> None:
        # Amb la càrrega completa, la primera que s'elimina és la càrrega.
        for error in self.ERRORS:
            with self.subTest(error):
                self.setUp()
                self.set("thread-fails", error)
                self.set("load-seconds", "1.5")
                self.set(f"rm-fails-{LOADER}")
                self.start()
                returned = self.finish()
                self.assertIn(["rm", "-f", SERVICE], self.commands(), self.err())
                self.assertEqual(self.remaining(), [LOADER], self.err())
                self.assertEqual(returned, 0, self.err())
                self.assertEqual(self.report()["verdict"], "compleix")

    def test_tg101_signal_removes_both_containers_without_writer_threads(
        self,
    ) -> None:
        # Sense lectures, la primera que s'elimina és el servei.
        for error in self.ERRORS:
            with self.subTest(error):
                self.setUp()
                self.set("thread-fails", error)
                self.set(f"rm-fails-{SERVICE}")
                self.await_load()
                self.process.send_signal(signal.SIGTERM)
                returned = self.finish()
                self.assertIn(["rm", "-f", LOADER], self.commands(), self.err())
                self.assertEqual(self.remaining(), [SERVICE], self.err())
                self.assertEqual(returned, 1, self.err())
                self.assertEqual(self.report()["aborted"], "interrupted")

    def test_tg101_guard_keeps_killing_without_writer_threads(self) -> None:
        for error in self.ERRORS:
            with self.subTest(error):
                self.setUp()
                self.set("thread-fails", error)
                self.await_load()
                # El mostreig encallat: només el guardià pot actuar.
                self.set("hang-exec-service")
                self.await_hung("exec-service")
                # Amb el `kill` fallant, el guardià ha d'avisar i continuar.
                self.set("kill-fails")
                self.set("mem", str(CRITICAL_BELOW - 1))
                deadline = time.monotonic() + REACTION_SECONDS
                while (kills := self.commands().count(["kill", SERVICE])) < 3:
                    if time.monotonic() >= deadline:
                        break
                    time.sleep(0.05)
                self.assertGreaterEqual(
                    kills, 3, f"El guardià no insisteix: {self.err()}"
                )
                self.unset("hang-exec-service")
                self.assertEqual(self.finish(), 1, self.err())
                self.assertEqual(self.report()["aborted"], "host_memory")
                self.assertEqual(self.remaining(), [])


class CleanupTest(MeasureCase):
    def test_tg101_removes_both_containers_after_a_complete_load(self) -> None:
        self.set("load-seconds", "1.5")
        self.start()
        self.assertEqual(self.finish(), 0, self.err())
        self.assertEqual(self.report()["verdict"], "compleix")
        self.assertIn(["start", "--attach", LOADER], self.commands())
        self.assertEqual(self.remaining(), [])

    def test_tg101_removes_both_containers_when_signalled_during_the_load(
        self,
    ) -> None:
        for number in SIGNALS:
            with self.subTest(number.name):
                self.setUp()
                self.await_load()
                self.process.send_signal(number)
                self.assertEqual(self.finish(), 1, self.err())
                self.assertEqual(self.report()["aborted"], "interrupted")
                self.assertEqual(self.remaining(), [])

    def test_tg101_removes_the_service_when_signalled_while_it_starts(self) -> None:
        for number in SIGNALS:
            with self.subTest(number.name):
                self.setUp()
                self.set("hang-start-service")
                self.start()
                self.await_hung("start-service")
                self.process.send_signal(number)
                self.assertEqual(self.finish(), 1, self.err())
                self.assertEqual(self.report()["aborted"], "interrupted")
                self.assertEqual(self.remaining(), [])

    def test_tg101_removes_both_containers_after_an_unexpected_exception(
        self,
    ) -> None:
        self.await_load()
        self.set("mem", "raise")
        self.assertNotEqual(self.finish(), 0)
        self.assertEqual(self.remaining(), [])

    def test_tg101_leaves_an_existing_container_untouched(self) -> None:
        for name in (SERVICE, LOADER):
            with self.subTest(name):
                self.setUp()
                self.set(f"state-{name}", "running")
                self.start()
                self.assertEqual(self.finish(), 2, self.err())
                self.assertEqual(self.remaining(), [name])
                for args in self.commands():
                    self.assertIn(args[0], ("inspect", "ps"))

    def test_tg101_does_not_start_without_enough_known_memory(self) -> None:
        for value in (str(START_MINIMUM - 1), "none"):
            with self.subTest(value):
                self.setUp()
                self.set("mem", value)
                self.start()
                self.assertEqual(self.finish(), 2, self.err())
                self.assertEqual(self.remaining(), [])
                for args in self.commands():
                    self.assertIn(args[0], ("inspect", "ps"))

    def test_tg101_leaves_nothing_when_memory_events_is_unreadable(self) -> None:
        self.set("events-unreadable")
        self.start()
        self.assertEqual(self.finish(), 2, self.err())
        self.assertEqual(self.remaining(), [])
        self.assertIn(READ_EVENTS, self.commands())
        self.assertIn("memory.events", self.err())
        self.assertNotIn(["start", "--attach", LOADER], self.commands())

    def test_tg101_unhealthy_api_kills_the_service_first(self) -> None:
        self.await_load()
        self.set("api-unhealthy")
        self.assertEqual(self.finish(), 1, self.err())
        self.assertEqual(self.report()["aborted"], "api_unhealthy")
        self.assertIn(["kill", SERVICE], self.commands())
        self.assert_service_stopped_first()
        self.assertEqual(self.remaining(), [])

    def test_tg101_failed_kill_prints_the_manual_command(self) -> None:
        self.await_load()
        self.set("kill-fails")
        self.set("api-unhealthy")
        self.assertEqual(self.finish(), 1, self.err())
        self.assertIn(f"docker rm -f {SERVICE}", self.err())
        self.assertEqual(self.remaining(), [])

    def test_tg101_failed_removal_prints_the_manual_command(self) -> None:
        self.set("load-seconds", "0")
        self.set(f"rm-fails-{LOADER}")
        self.start()
        self.assertEqual(self.finish(), 0, self.err())
        self.assertIn(f"docker rm -f {LOADER}", self.err())
        self.assertEqual(self.remaining(), [LOADER])

    def test_tg101_creates_the_service_with_fixed_limits(self) -> None:
        self.set("load-seconds", "0")
        self.start()
        self.finish()
        created = next(a for a in self.commands() if a[0] == "create" and SERVICE in a)
        for option, value in (
            ("--memory", "2300m"),
            ("--memory-swap", "2300m"),
            ("--cpus", "1.0"),
            ("--oom-score-adj", "1000"),
            ("--pull", "never"),
        ):
            with self.subTest(option):
                self.assertIn(option, created)
                self.assertEqual(created[created.index(option) + 1], value)

    def test_tg101_creates_the_loader_with_its_own_limits(self) -> None:
        self.set("load-seconds", "0")
        self.start()
        self.finish()
        created = next(
            (a for a in self.commands() if a[0] == "create" and LOADER in a), None
        )
        self.assertIsNotNone(created, self.err())
        for option in ("--memory", "--memory-swap"):
            with self.subTest(option):
                self.assertEqual(created[created.index(option) + 1], "128m")


class MemoryEventsVerdictTest(MeasureCase):
    """`memory.events` es llegeix quan la càrrega ja ha acabat."""

    def finish_after_changing(self, name: str, value: str = "") -> int:
        # El canvi arriba amb la càrrega en marxa: una lectura d'abans no el veu.
        self.set("load-seconds", "3")
        self.await_load()
        self.set(name, value)
        return self.finish()

    def test_tg101_complies_without_reading_memory_peak(self) -> None:
        self.set("load-seconds", "1.5")
        self.start()
        self.assertEqual(self.finish(), 0, self.err())
        report = self.report()
        self.assertEqual(report["verdict"], "compleix")
        self.assertEqual(report["reasons"], [])
        self.assertEqual(report["measurement"]["oom_kills"], 0)
        self.assertNotIn("peak_bytes", report["measurement"])
        self.assertNotIn("loader_peak_bytes", report)
        self.assertEqual(
            [a for a in self.commands() if any("memory.peak" in x for x in a)], []
        )

    def assert_complies_with_events(self, events: str) -> None:
        self.assertEqual(
            self.finish_after_changing("memory-events", events), 0, self.err()
        )
        report = self.report()
        self.assertEqual(report["verdict"], "compleix")
        self.assertEqual(report["reasons"], [])
        self.assertIsNone(report["aborted"])
        self.assertNotIn("memory_max_events", report["measurement"])
        self.assertEqual(report["memory_events"], events.splitlines())
        self.assertEqual(self.remaining(), [])

    def test_tg101_complies_when_the_limit_has_been_hit(self) -> None:
        self.assert_complies_with_events("low 0\nhigh 0\nmax 7\noom 0\noom_kill 0")

    def test_tg101_complies_without_the_max_line(self) -> None:
        self.assert_complies_with_events("low 0\nhigh 0\noom 0\noom_kill 0")

    def test_tg101_does_not_comply_without_the_oom_kill_line(self) -> None:
        events = "low 0\nhigh 0\nmax 0\noom 0"
        self.assertEqual(
            self.finish_after_changing("memory-events", events), 1, self.err()
        )
        report = self.report()
        self.assertEqual(report["verdict"], "no compleix")
        self.assertEqual(report["reasons"], ["missing_data"])
        self.assertIsNone(report["measurement"]["oom_kills"])
        self.assertEqual(self.remaining(), [])

    def test_tg101_does_not_comply_when_events_cannot_be_read_at_the_end(
        self,
    ) -> None:
        self.assertEqual(self.finish_after_changing("events-unreadable"), 1, self.err())
        report = self.report()
        self.assertEqual(report["verdict"], "no compleix")
        self.assertEqual(report["reasons"], ["missing_data"])
        self.assertIsNone(report["measurement"]["oom_kills"])
        self.assertEqual(self.remaining(), [])


class HostMemoryVerdictTest(MeasureCase):
    """El veredicte surt del mínim mostrejat de `MemAvailable` del host."""

    def await_sample(self, value: int) -> None:
        """Espera que s'hagi llegit aquest valor de la memòria del host."""
        path = self.root / "mem-reads"
        deadline = time.monotonic() + PATIENCE_SECONDS
        while str(value) not in path.read_text().split():
            if time.monotonic() >= deadline:
                self.fail(f"No s'ha mostrejat {value}: {self.err()}")
            time.sleep(0.05)

    def test_tg101_does_not_comply_when_host_memory_dropped_below_500_mib(
        self,
    ) -> None:
        low = HOST_MINIMUM - 1
        self.set("load-seconds", "5")
        self.await_load()
        self.set("mem", str(low))
        self.await_sample(low)
        # Es recupera abans d'acabar: compta el mínim, no l'última mostra.
        self.set("mem", PLENTY)
        self.assertEqual(self.finish(), 1, self.err())
        report = self.report()
        self.assertEqual(report["verdict"], "no compleix")
        self.assertEqual(report["reasons"], ["memory"])
        self.assertIsNone(report["aborted"])
        self.assertEqual(report["measurement"]["min_host_available_bytes"], low)
        self.assertEqual(report["min_sampled_host_mem_available_bytes"], low)
        self.assertNotIn(["kill", SERVICE], self.commands())
        self.assertEqual(self.remaining(), [])

    def assert_memory_not_met(self, low: int) -> None:
        """La càrrega acaba sense avortar i el mínim incompleix la memòria."""
        self.assertEqual(self.finish(), 1, self.err())
        report = self.report()
        self.assertEqual(report["reasons"], ["memory"])
        self.assertIsNone(report["aborted"])
        self.assertEqual(report["measurement"]["min_host_available_bytes"], low)

    def test_tg101_samples_taken_while_the_service_starts_count(self) -> None:
        low = HOST_MINIMUM - 1
        self.set("load-seconds", "1")
        self.set("hang-start-service")
        self.start()
        self.await_hung("start-service")
        self.set("mem", str(low))
        self.await_sample(low)
        self.set("mem", PLENTY)
        # La baixada és d'abans de la càrrega.
        self.assertNotIn(["start", "--attach", LOADER], self.commands())
        self.unset("hang-start-service")
        self.assert_memory_not_met(low)

    def test_tg101_host_memory_is_sampled_while_docker_hangs(self) -> None:
        low = HOST_MINIMUM - 1
        self.set("load-seconds", "5")
        self.await_load()
        self.set("hang-exec-service")
        self.await_hung("exec-service")
        self.set("mem", str(low))
        self.await_sample(low)
        # Es recupera amb Docker encara encallat: després ja no es pot veure.
        self.set("mem", PLENTY)
        self.unset("hang-exec-service")
        self.assert_memory_not_met(low)

    def test_tg101_a_critical_abort_also_reports_the_memory_reason(self) -> None:
        self.await_load()
        self.set("mem", str(CRITICAL_BELOW - 1))
        self.assertEqual(self.finish(), 1, self.err())
        report = self.report()
        self.assertEqual(report["aborted"], "host_memory")
        self.assertIn("memory", report["reasons"])
        self.assertEqual(
            report["measurement"]["min_host_available_bytes"], CRITICAL_BELOW - 1
        )

    def test_tg101_without_samples_the_minimum_is_missing(self) -> None:
        # La lectura d'abans de començar no és una mostra de la mesura.
        self.set("mem-only-first")
        self.start()
        self.assertEqual(self.finish(), 1, self.err())
        report = self.report()
        self.assertEqual(report["aborted"], "host_memory")
        self.assertIn("min_host_available_bytes", report["measurement"])
        self.assertIsNone(report["measurement"]["min_host_available_bytes"])
        self.assertEqual(report["reasons"].count("missing_data"), 1)
        self.assertNotIn("memory", report["reasons"])
        self.assertEqual(self.remaining(), [])


if __name__ == "__main__":
    unittest.main()
