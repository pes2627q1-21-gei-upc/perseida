"""The follows are isolated from other features (TG-62, review of PR 1).

backend-hexagonal.md: no imports between features in domain and application.
The import-linter contract that enforces it must exist and cover both layers.
"""

import tomllib
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[2]
CONTRACT = "The follows do not import other features"


def _contract() -> dict[str, object]:
    config = tomllib.loads((BACKEND_DIR / "pyproject.toml").read_text("utf-8"))
    contracts = config["tool"]["importlinter"]["contracts"]
    found = [c for c in contracts if c["name"] == CONTRACT]
    assert found, f"missing import-linter contract: {CONTRACT}"
    return dict(found[0])


def test_tg62_follows_contract_covers_domain_and_application() -> None:
    contract = _contract()

    assert contract["type"] == "forbidden"
    assert set(contract["source_modules"]) == {  # type: ignore[call-overload]
        "app.domain.follows",
        "app.application.follows",
    }


def test_tg62_follows_contract_forbids_the_users_domain() -> None:
    contract = _contract()

    assert "app.domain.users" in contract["forbidden_modules"]  # type: ignore[operator]
