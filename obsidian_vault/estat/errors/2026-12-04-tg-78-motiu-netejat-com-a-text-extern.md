---
titol: "TG-78: el motiu de suspensió es netejava com a text extern"
tipus: error-testing
estat: obert
data: "2026-12-04"
us: ["TG-78"]
font: "Segona review de la PR #217 (04/12/2026)"
fase: review
capa: backend
regressio: "backend/tests/unit/domain/users/test_suspension.py (motiu invisible, salts de línia, caràcters perillosos i llargada després de la neteja)"
commit: "56141c96"
llico: skill
etiquetes: [error-testing, seguretat, domini]
---

# TG-78: el motiu de suspensió es netejava com a text extern

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`"Spam\nrepetit"` es desava com `"Spamrepetit"`, i un motiu fet només d'espais d'amplada zero s'acceptava tot i que el motiu és obligatori (criteri 4).

## Causa

`_clean_suspension_reason` feia servir `clean_text`, pensat per a text extern (perfil de Google): treu tots els caràcters de control, també `\n`, i no treu els invisibles de format (`Cf`). Per al text que escriu una persona, `domain/shared/text.py` ja té `clean_user_text` i `has_visible_text`.

## Correcció

`clean_user_text` + `has_visible_text`, i la llargada (500) es valida a part, sense retallar ([[0024-defensa-en-profunditat-contra-injeccio-sql-i-xss|ADR-0024]]). Test en vermell a `db4fbac8`.

## Test de regressió

8 casos nous a `test_suspension.py`. Mutation testing del domini canviat: 104 de 104 mutants morts.

## Lliçó

Skill (pendent): `backend-entitat-domini` hauria de dir quan es fa servir `clean_text` (text extern) i quan `clean_user_text` + `has_visible_text` (text escrit per una persona).
