---
titol: "Sessió 2026-12-04: avaluació del conjunt de text de la moderació (TG-101)"
tipus: sessio
estat: vigent
data: "2026-12-04"
us: ["TG-101"]
font: "US TG-101 (#515); branca feature/TG-101-moderation-dataset; backend/scripts/evaluate_moderation.py, backend/tests/moderation_dataset/text.jsonl i backend/tests/unit/scripts/test_evaluate_moderation.py; execució local, revisió del conjunt i estat de la pila comunicats per la persona responsable (04/12/2026)"
etiquetes: [sessio, moderacio, backend, testing]
---

# Sessió 2026-12-04 · Avaluació del text de la moderació

## Objectiu

Conjunt de text ca/es/en i script per avaluar [[moderation]] (tasca 6 de 7 de TG-101). Continua [[2026-12-04-tg-101-client-moderacio]].

## Què s'ha fet

- Script `backend/scripts/evaluate_moderation.py` i els seus tests a `backend/tests/unit/scripts/test_evaluate_moderation.py`.
- Conjunt `backend/tests/moderation_dataset/text.jsonl` (153 frases), revisat per la persona responsable.
- Execució a mà en local; xifres i límits a [[moderation#Avaluació del text (TG-101, #515)]].
- Review de la tasca, sense troballes crítiques. Corregit: l'error d'un conjunt que no és UTF-8 ja no arrossega el contingut del fitxer, l'informe identifica el conjunt, un test exigeix totes les combinacions d'idioma i grup i tres números de telèfon s'han substituït pel fictici `000000000`. Queden obertes troballes de severitat baixa.
- Documentació del vault i dels README del backend.

## Decisions preses

Cap ADR nova; la decisió de [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]] no canvia (només s'hi afegeix una nota amb les xifres vigents). L'avaluació no té llindar d'aprovació. Al vault no es publica el creuament d'idioma i grup.

## Canvis al vault

- [[moderation]]
- [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]]
- [[2026-12-04-tg-101-conjunt-no-utf8-arrossegava-el-contingut]]

## Pendent / següents passos

- [ ] Tasques 4/7 (#237) i 5/7 (#243): en revisió.
- [ ] Tasca 6/7: encara sense pujar.
- [ ] Tasca 7/7: no començada.
- [ ] Decidir si s'accepta la qualitat de text mesurada i quin mínim s'exigeix (pendent a l'ADR-0041).

## US de Taiga

- TG-101
