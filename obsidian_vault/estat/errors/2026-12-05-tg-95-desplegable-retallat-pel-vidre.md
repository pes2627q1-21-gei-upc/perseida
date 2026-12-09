---
titol: "TG-95: el desplegable d'idioma de la barra quedava retallat pel GlassPanel"
tipus: error-testing
estat: corregit
data: "2026-12-05"
us: ["TG-95"]
font: "Implementació de TG-95, revisió del verd de la primera ronda (05/12/2026)"
fase: review
capa: frontend
regressio: "frontend/src/features/admin/components/AdminShell.test.tsx (cap ancestre de la llista oberta fins al banner té overflow hidden) i frontend/src/shared/ui/GlassPanel.test.tsx (clip={false})"
commit: "06bd38c3"
llico: cap
etiquetes: [error-testing, frontend, accessibilitat, panell]
---

# TG-95: el desplegable d'idioma de la barra quedava retallat pel GlassPanel

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Amb el `LanguageMenu` a la barra del panell, els tests de la primera ronda passaven, però la llista oberta (uns 196 px) sortia per sota de la barra (uns 82 px) i quedava tallada: a la web no es podia triar cap idioma.

## Causa

`GlassPanel` (`src/shared/ui/GlassPanel.tsx`) té `overflow: 'hidden'` per arrodonir el blur. Al perfil el desplegable cap dins de la targeta; a la barra, no. Els tests de RNTL no calculen disposició i no ho podien veure.

## Correcció

Prop `clip` a `GlassPanel` (per defecte `true`; amb `false`, sense `overflow: 'hidden'` i amb el radi al blur i al fons), `placement="inline"` a `LanguageMenu` (botó en flux, només la llista superposada) i `clip={false}` a la barra. Decisió de Raquel (05/12/2026).

## Test de regressió

`AdminShell.test.tsx` obre el menú i comprova que cap ancestre de la llista fins al banner té `overflow: 'hidden'`; `GlassPanel.test.tsx` comprova la prop.

## Lliçó

Cap: el límit ja és documentat a [[frontend#Selector d'idioma i preferència (TG-92)]] («`GlassPanel` retalla el que sobresurt»); va ser una omissió en reutilitzar el component en un altre lloc.
