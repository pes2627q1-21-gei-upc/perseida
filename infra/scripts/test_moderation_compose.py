"""Proves del servei `moderation` al Compose RESOLT (TG-101, #513; stdlib):

    python3 infra/scripts/test_moderation_compose.py

Només executa `docker compose config`: no arrenca, no construeix ni descarrega res.
Els fitxers de Compose es copien a un directori temporal, així el resultat no depèn
de l'`infra/.env` ni de les variables de qui l'executa. Sense Docker Compose, falla.

El healthcheck s'executa de debò contra un servidor local de la biblioteca estàndard,
canviant només `localhost:8000` pel port lliure del servidor.
"""

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

INFRA = Path(__file__).resolve().parents[1]
BASE = "docker-compose.yml"
OVERRIDE = "docker-compose.override.yml"
HEALTH_URL = "http://localhost:8000/health"
MEM_LIMIT = 2300 * 1024 * 1024
IMAGE = "perseida-moderation:latest"


def resolve(*files: str, profile: bool = True, interpolate: bool = True) -> tuple[dict, Path]:
    """Compose resolt i el directori `infra/` (temporal) des del qual s'ha resolt."""
    with tempfile.TemporaryDirectory() as tmp:
        infra = Path(tmp).resolve() / "infra"
        infra.mkdir()
        for name in files:
            shutil.copy(INFRA / name, infra / name)
        command = ["docker", "compose"]
        for name in files:
            command += ["-f", str(infra / name)]
        if profile:
            command += ["--profile", "moderation"]
        command += ["config", "--format", "json"]
        if not interpolate:
            command.append("--no-interpolate")
        # Entorn mínim: sense COMPOSE_PROFILES, COMPOSE_FILE ni variables d'interpolació.
        env = {k: os.environ[k] for k in ("PATH", "HOME", "DOCKER_CONFIG") if k in os.environ}
        env["POSTGRES_PASSWORD"] = "fake-password-for-config"
        done = subprocess.run(command, env=env, capture_output=True, text=True, check=False)
    if done.returncode != 0:
        raise AssertionError(f"`docker compose config` ha fallat:\n{done.stderr}")
    return json.loads(done.stdout), infra


def seconds(duration: str) -> float:
    """Durada de Compose (`3m0s`, `180s`) en segons."""
    units = {"h": 3600, "m": 60, "s": 1, "ms": 0.001}
    return sum(float(n) * units[u] for n, u in re.findall(r"([\d.]+)(ms|h|m|s)", duration))


class ModerationServiceChecks:
    """Propietats que ha de complir `moderation`, a producció i en local."""

    FILES: tuple[str, ...]

    @classmethod
    def setUpClass(cls) -> None:
        cls.config, cls.infra = resolve(*cls.FILES)
        cls.service = cls.config["services"]["moderation"]

    def healthcheck(self) -> dict:
        check = self.service.get("healthcheck") or {}
        self.assertFalse(check.get("disable"), "el healthcheck està desactivat")
        self.assertTrue(check.get("test"), "`moderation` no té healthcheck")
        return check

    def test_tg101_moderation_uses_the_local_image(self) -> None:
        self.assertEqual(self.service.get("image"), IMAGE)
        # Sense interpolar: `${VARIABLE:-...}` donaria el mateix valor resolt.
        raw, _ = resolve(*self.FILES, interpolate=False)
        self.assertEqual(raw["services"]["moderation"].get("image"), IMAGE)

    def test_tg101_moderation_never_pulls_the_image(self) -> None:
        # La imatge no és a cap registre: a la VM es carrega amb `docker load`.
        self.assertEqual(self.service.get("pull_policy"), "never")

    def test_tg101_moderation_runs_the_image_as_built(self) -> None:
        # `config` dona `null` si no se sobreescriuen; `[]` ja anul·laria el de la imatge.
        for key in ("command", "entrypoint"):
            with self.subTest(key):
                self.assertIsNone(self.service.get(key))
        # `env_file` també apareix resolt dins d'`environment`.
        for key in ("volumes", "environment"):
            with self.subTest(key):
                self.assertFalse(self.service.get(key))

    def test_tg101_moderation_restarts_unless_stopped(self) -> None:
        self.assertEqual(self.service.get("restart"), "unless-stopped")

    def test_tg101_moderation_keeps_its_profile(self) -> None:
        self.assertEqual(self.service.get("profiles"), ["moderation"])
        without_profile, _ = resolve(*self.FILES, profile=False)
        self.assertIn("api", without_profile["services"])
        self.assertNotIn("moderation", without_profile["services"])

    def test_tg101_moderation_is_only_in_the_internal_network(self) -> None:
        self.assertEqual(list(self.service.get("networks", {})), ["internal"])
        self.assertIs(self.config["networks"]["internal"].get("internal"), True)
        self.assertNotIn("network_mode", self.service)

    def test_tg101_api_shares_the_internal_network(self) -> None:
        # Sense això, `api` no arribaria a `moderation`.
        self.assertIn("internal", self.config["services"]["api"].get("networks", {}))

    def test_tg101_moderation_publishes_no_ports(self) -> None:
        self.assertFalse(self.service.get("ports"))

    def test_tg101_moderation_is_limited_to_one_cpu(self) -> None:
        self.assertEqual(float(self.service.get("cpus", 0)), 1.0)

    def test_tg101_moderation_is_limited_to_2300_mib(self) -> None:
        self.assertEqual(int(self.service.get("mem_limit", 0)), MEM_LIMIT)

    def test_tg101_healthcheck_asks_health_with_python(self) -> None:
        test = self.healthcheck()["test"]
        command = " ".join(test[1:])

        self.assertIn(test[0], ("CMD", "CMD-SHELL"))
        self.assertIn(HEALTH_URL, command)
        self.assertRegex(command, r"^python3?\s")
        # La imatge `python:slim` no porta ni wget ni curl.
        self.assertNotRegex(command, r"\b(wget|curl)\b")

    def test_tg101_healthcheck_timing(self) -> None:
        check = self.healthcheck()
        self.assertEqual(seconds(check.get("interval", "")), 10)
        self.assertEqual(seconds(check.get("timeout", "")), 5)
        self.assertEqual(check.get("retries"), 3)

    def test_tg101_healthcheck_waits_180s_for_the_models_to_load(self) -> None:
        self.assertEqual(seconds(self.healthcheck().get("start_period", "")), 180)

    def test_tg101_api_does_not_depend_on_moderation(self) -> None:
        self.assertNotIn("moderation", self.config["services"]["api"].get("depends_on", {}))


class ProductionComposeTest(ModerationServiceChecks, unittest.TestCase):
    """Només `docker-compose.yml`, l'únic fitxer de Compose que el CD copia a la VM."""

    FILES = (BASE,)

    def test_tg101_production_does_not_build(self) -> None:
        self.assertNotIn("build", self.service)


class LocalComposeTest(ModerationServiceChecks, unittest.TestCase):
    """`docker-compose.yml` amb l'override de desenvolupament."""

    FILES = (BASE, OVERRIDE)

    def test_tg101_local_builds_the_default_model_stage(self) -> None:
        build = self.service.get("build")
        self.assertIsNotNone(build, "`moderation` no té `build` en local")
        self.assertEqual(Path(build["context"]), self.infra / "moderation")
        self.assertEqual(build.get("dockerfile", "Dockerfile"), "Dockerfile")
        self.assertNotIn("dockerfile_inline", build)
        self.assertFalse(build.get("args"))
        self.assertIn(build.get("target", "model"), ("model",))
        # Sense `target`, Docker construeix l'última etapa del Dockerfile.
        dockerfile = (INFRA / "moderation" / "Dockerfile").read_text(encoding="utf-8")
        stages = re.findall(r"(?im)^FROM\s+(?:--\S+\s+)*\S+(?:\s+AS\s+(\S+))?\s*$", dockerfile)
        self.assertEqual(stages[-1], "model")


class HealthcheckBehaviourTest(unittest.TestCase):
    """L'ordre del healthcheck ha de distingir un servei sa d'un que no ho és."""

    @classmethod
    def setUpClass(cls) -> None:
        config, _ = resolve(BASE)
        cls.test = (config["services"]["moderation"].get("healthcheck") or {}).get("test", [])

    def run_healthcheck(self, port: int) -> int:
        self.assertIn(HEALTH_URL, " ".join(self.test), "el healthcheck no demana /health")
        # `config` escapa `$` com `$$`.
        parts = [
            part.replace("$$", "$").replace("localhost:8000", f"127.0.0.1:{port}")
            for part in self.test
        ]
        argv = ["/bin/sh", "-c", parts[1]] if parts[0] == "CMD-SHELL" else parts[1:]
        with tempfile.TemporaryDirectory() as bin_dir:
            # Com a la imatge: hi ha Python, però no wget ni curl.
            for name in ("python", "python3"):
                os.symlink(sys.executable, Path(bin_dir, name))
            if argv[0] in ("python", "python3"):
                argv[0] = str(Path(bin_dir, argv[0]))
            done = subprocess.run(
                argv, env={"PATH": bin_dir}, capture_output=True, timeout=30, check=False
            )
        return done.returncode

    def check_against(self, status: int) -> tuple[int, list[str]]:
        requested: list[str] = []

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                requested.append(self.path)
                self.send_response(status)
                self.send_header("Content-Length", "0")
                self.end_headers()

            def log_message(self, *args: object) -> None:
                pass

        with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            try:
                code = self.run_healthcheck(server.server_address[1])
            finally:
                server.shutdown()
        return code, requested

    def test_tg101_healthcheck_succeeds_when_health_answers_200(self) -> None:
        code, requested = self.check_against(200)
        self.assertEqual(requested, ["/health"])
        self.assertEqual(code, 0)

    def test_tg101_healthcheck_fails_when_health_answers_503(self) -> None:
        code, requested = self.check_against(503)
        self.assertEqual(requested, ["/health"])
        self.assertNotEqual(code, 0)

    def test_tg101_healthcheck_fails_when_nothing_is_listening(self) -> None:
        with ThreadingHTTPServer(("127.0.0.1", 0), BaseHTTPRequestHandler) as server:
            port = server.server_address[1]
        self.assertNotEqual(self.run_healthcheck(port), 0)


if __name__ == "__main__":
    unittest.main()
