"""Tests de `scripts/run_mutmut_diff.py` (selecció de fitxers de domini a mutar)."""

from __future__ import annotations

import subprocess
from pathlib import Path

import pytest

from scripts import run_mutmut_diff


def _fake_git_diff(monkeypatch: pytest.MonkeyPatch, changed: list[str]) -> None:
    def fake_run(cmd: list[str], **_kwargs: object) -> subprocess.CompletedProcess[str]:
        return subprocess.CompletedProcess(cmd, 0, stdout="\n".join(changed), stderr="")

    monkeypatch.setattr(subprocess, "run", fake_run)
    monkeypatch.setattr(Path, "is_file", lambda _self: True)


def test_ignora_els_ports_perque_son_protocols_sense_logica(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _fake_git_diff(monkeypatch, ["backend/app/domain/chat/ports.py"])

    assert run_mutmut_diff.get_changed_domain_files("origin/develop") == []


def test_conserva_els_fitxers_de_domini_amb_logica(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _fake_git_diff(
        monkeypatch,
        [
            "backend/app/domain/chat/ports.py",
            "backend/app/domain/chat/entities.py",
            "backend/app/domain/events/services.py",
        ],
    )
    _fake_file_content(monkeypatch, "def rule() -> None: ...\n")

    assert run_mutmut_diff.get_changed_domain_files("origin/develop") == [
        "app/domain/chat/entities.py",
        "app/domain/events/services.py",
    ]


def test_un_fitxer_que_nomes_acaba_en_ports_no_s_ignora(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _fake_git_diff(monkeypatch, ["backend/app/domain/chat/transports.py"])
    _fake_file_content(monkeypatch, "def rule() -> None: ...\n")

    assert run_mutmut_diff.get_changed_domain_files("origin/develop") == [
        "app/domain/chat/transports.py"
    ]


def _fake_file_content(monkeypatch: pytest.MonkeyPatch, source: str) -> None:
    monkeypatch.setattr(Path, "read_text", lambda _self, **_kwargs: source)


def test_ignora_els_errors_de_domini_que_nomes_son_constants(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Un fitxer de codis d'error no té cap funció: mutmut s'atura amb "no test case".
    _fake_git_diff(monkeypatch, ["backend/app/domain/outings/errors.py"])
    _fake_file_content(monkeypatch, 'OUTING_NOT_FOUND = "OUTING_NOT_FOUND"\n')

    assert run_mutmut_diff.get_changed_domain_files("origin/develop") == []


def test_conserva_els_errors_de_domini_amb_logica(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _fake_git_diff(monkeypatch, ["backend/app/domain/shared/errors.py"])
    _fake_file_content(
        monkeypatch,
        "class DomainError(Exception):\n"
        "    def __init__(self, code: str) -> None:\n"
        "        self.code = code\n",
    )

    assert run_mutmut_diff.get_changed_domain_files("origin/develop") == [
        "app/domain/shared/errors.py"
    ]


def test_ignora_un_fitxer_que_no_es_errors_si_nomes_son_constants(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _fake_git_diff(monkeypatch, ["backend/app/domain/outings/limits.py"])
    _fake_file_content(monkeypatch, "MAX_OUTINGS = 50\n")

    assert run_mutmut_diff.get_changed_domain_files("origin/develop") == []


def test_llegeix_el_fitxer_d_errors_amb_la_ruta_relativa_a_backend(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # La CI executa l'script des de backend/: la ruta del diff porta el prefix
    # `backend/` i s'ha de treure abans de llegir el fitxer.
    _fake_git_diff(monkeypatch, ["backend/app/domain/outings/errors.py"])
    read: list[Path] = []

    def fake_read_text(self: Path, **_kwargs: object) -> str:
        read.append(self)
        return 'OUTING_NOT_FOUND = "OUTING_NOT_FOUND"\n'

    monkeypatch.setattr(Path, "read_text", fake_read_text)

    run_mutmut_diff.get_changed_domain_files("origin/develop")

    assert read == [Path("app/domain/outings/errors.py")]


@pytest.mark.parametrize(
    ("changed", "source"),
    [
        (
            "app/domain/moderation/models.py",
            "class ModerationVerdict(BaseModel):\n    flagged: bool\n",
        ),
        ("app/domain/moderation/__init__.py", ""),
    ],
)
def test_ignora_qualsevol_fitxer_de_domini_sense_funcions(
    monkeypatch: pytest.MonkeyPatch, changed: str, source: str
) -> None:
    # TG-101 (#514): sense funcions mutmut no genera mutants i s'atura amb
    # "could not find any test case for any mutant".
    _fake_git_diff(monkeypatch, [f"backend/{changed}"])
    _fake_file_content(monkeypatch, source)

    assert run_mutmut_diff.get_changed_domain_files("origin/develop") == []


def test_conserva_un_models_amb_metodes(monkeypatch: pytest.MonkeyPatch) -> None:
    _fake_git_diff(monkeypatch, ["backend/app/domain/moderation/models.py"])
    _fake_file_content(
        monkeypatch,
        "class ModerationVerdict(BaseModel):\n"
        "    def is_blocked(self) -> bool:\n"
        "        return self.flagged\n",
    )

    assert run_mutmut_diff.get_changed_domain_files("origin/develop") == [
        "app/domain/moderation/models.py"
    ]
