---
titol: "Sessió 2026-12-03: inferència del servei de moderació (TG-101)"
tipus: sessio
estat: vigent
data: "2026-12-03"
us: ["TG-101"]
font: "US TG-101 (#511); branca feature/TG-101-moderation-inferencia"
etiquetes: [sessio, moderacio]
---

# Sessió 2026-12-03 · Inferència del servei de moderació

## Objectiu

Implementar la inferència de `moderation` (tasca 2 de 7 de TG-101). Continua [[2026-12-02-tg-101-contracte-moderacio]].

## Què s'ha fet

- Regles de spam, SingGuard sobre `llama-server`, Falconsai i avaluació en sèrie: test en vermell `c1793c3d`, implementació `e8cc571d`.
- Textos que el model no avalua, marcats: `46193538` i `5212a381`.
- Preparació d'imatges, formats admesos i opcions de `llama-server`: `6884621c` i `fd1ca60c`; límit de píxels per format i sense `--ctx-checkpoints`: `f0048dfe` i `ec4a62bd`.
- Review: validació del `score` de cada vista i `MemoryError` com a 500. Tests a `8e893e5a`.
- **375 tests en verd en local** sobre l'arbre de treball.
- Observat en local un fals positiu del model de text (frase benigna en català).

## Decisions preses

- Cap decisió nova ni canvi d'estat: [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]] continua `proposada`. S'hi anota el risc acceptat de manipulació del model de text.

## Canvis al vault

- [[moderation]], [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]]
- [[2026-12-02-tg-101-bandit-b615-fals-positiu]]
- [[2026-12-02-tg-101-context-excedit-donava-500]]
- [[2026-12-02-tg-101-mypy-httpx2-del-testclient]]
- [[2026-12-02-tg-101-os-exit-del-loader-matava-pytest]]
- [[2026-12-03-tg-101-ctx-checkpoints-aprovat-sense-mesurar]]
- [[2026-12-03-tg-101-lifespan-sense-tancament]]
- [[2026-12-03-tg-101-max-ocultava-un-score-invalid]]
- [[2026-12-03-tg-101-memoryerror-com-a-imatge-illegible]]
- [[2026-12-03-tg-101-transparencia-i-16-bits-com-a-imatge-llisa]]

## Pendent / següents passos

- [ ] Tasques 3/7 a 5/7: límit de la cua de peticions (risc de memòria).
- [ ] Tasca 4/7: mesurar a la VM la memòria conjunta amb el servei real i imatges grans, incloent-hi un WEBP amb transparència de 25 milions de píxels.
- [ ] Tasca 6/7: mesurar per idioma la qualitat i el risc de manipulació del model de text.
- [ ] Validar els límits de píxels, el llindar d'imatge i els temps màxims.

Els riscos oberts són a [[moderation]].

## US de Taiga

- TG-101
