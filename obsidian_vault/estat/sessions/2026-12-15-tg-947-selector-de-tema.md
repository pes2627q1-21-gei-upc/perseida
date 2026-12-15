---
titol: "Sessió TG-947: selector de tema al perfil"
tipus: sessio
estat: vigent
data: "2026-12-15"
us: ["TG-947"]
font: "US #947; decisions de la persona (modes Clar, Fosc i Sistema; persistència local)"
etiquetes: [sessio, frontend, tema, accessibilitat]
---

# Sessió 2026-12-15 · Selector de tema al perfil

## Què s'ha fet

- Test en vermell (`test:`) abans del codi (ADR-0028), després store de mode, persistència local i `ThemeModeCard` sota de Notificacions.
- Documentat a [[frontend#Selector de tema (TG-947)]].

## Decisions preses

- Només Clar, Fosc i Sistema; per defecte Sistema. Sense «Seguir Sol», `posta` ni mode vermell (US apart).
- Persistència només local, mateix mecanisme que l'idioma; sense camp al backend.
- Reutilitzat `GelSegmented` (`kind="choice"`) en comptes d'un control nou.
