---
titol: "Moderació local asíncrona amb SingGuard i Falconsai"
tipus: adr
estat: proposada
data: "2026-12-02"
us: ["TG-101", "TG-81", "TG-68"]
font: "US TG-101 (#510); informe de l'spike de moderació (fora del repo, INFORME-spike-moderacion.md, §0, §10.1 i §14, 02/12/2026)"
etiquetes: [adr, moderacio, privacitat, singguard, falconsai]
---

# ADR-0041 · Moderació local asíncrona amb SingGuard i Falconsai

Substitueix [[0007-moderacio-local-kev-4b-sincrona]].

## Context

[[0007-moderacio-local-kev-4b-sincrona]] preveia Kev-4B cridat de manera síncrona. La VM de producció té 1 vCPU i 3,8 GiB, i l'spike va descartar Kev-4B per latència. La US TG-101 prevaleix sobre ADR-0007.

## Decisió

- La moderació continua sent local: un servei `moderation` a la xarxa interna de Docker, sense ports publicats i sense descarregar pesos en execució.
- **Text:** regles de spam (provisionals) i SingGuard-0.8b (GGUF Q4_K_M, llama.cpp `e5cd6e3`, `thinking_type=fast`, `enable_thinking=false`).
- **Imatge:** `Falconsai/nsfw_image_detection` (torch `2.15.0+cpu`).
- **Moderació asíncrona:** el que es marca (`flagged`) va a revisió humana (TG-81); `flagged` no és un rebuig.
- Les imatges esperen en una cua persistent abans de publicar-se (s'integra a TG-68).
- Límits previstos del contenidor: `cpus: 1.0`, `mem_limit: 2300m`.

El contracte HTTP i l'estructura del servei són a [[moderation]]. El servei és un paquet pla, sense capes hexagonals: excepció a [[0004-arquitectura-hexagonal-i-tdd-al-domini]] i [[0016-ports-i-entitats-riques-al-domini]] perquè és un microservei a part.

## Mesures

Fetes a la VM, **fora de Docker**, amb el límit `MemoryMax=2300M` de systemd. El límit **no s'ha provat amb Docker**.

| Mesura | Resultat |
|---|---|
| Pic de memòria conjunt | 1,56 GiB |
| p95 text | 0,63 s |
| p95 imatge | 0,45 s |
| p95 en sèrie (imatge + text) | 1,10 s (12 MP) i 1,23 s (1080p) |
| Primera petició de text en fred | 6,6 s |

## Límits no validats

> [!warning] La qualitat de la moderació no està validada
> - **Text:** regles de spam **provisionals** + SingGuard amb la **política per defecte**: 48/69 infraccions detectades i 16/66 falsos positius (informe, §14.3) en un conjunt sintètic **sense revisar**, amb la part de spam inflada (les regles es van escriure veient el conjunt). Les amenaces velades són un punt feble.
> - **Imatge:** en local, amb llindar 0,5, 56/60 positius detectats i 2/99 falsos positius (informe, §10.1). Els positius eren **dibuixos** (`hentai`), no fotos; els negatius, 60 dibuixos `anime` i 39 imatges de la NASA. **No s'ha provat amb fotos reals** de contingut sexual ni amb violència, i la qualitat no s'ha mesurat a la VM.
> - **`off_topic`:** sense solució (9/20).
> - El temps d'espera de 10 s és una proposta sense validar.
> - La llicència de Falconsai no s'ha verificat.

## Conseqüències

### Positives

- No es depèn d'un tercer i el contingut dels usuaris no surt del servidor.
- Un veredicte erroni de `flagged` no elimina res sense revisió humana.

### Negatives (assumides)

- Es perd la garantia d'ADR-0007 que cap contingut es difon abans d'avaluar-lo, tret de les imatges, que esperen a la cua.
- Cal revisió humana.
- El que el model no detecta no arriba a la revisió.

## Fora d'abast de TG-101

`off_topic`, context de la conversa, pujada d'imatges, cua de revisió i accions sobre comptes.

## Pendent de decidir

- Com s'integra la moderació asíncrona al xat: [[0033-xat-per-esdeveniment-sala-missatge-i-flux]] modera abans de desar i difondre i no es reescriu aquí.
- Qui revisa i en quin termini, què veu l'autor mentrestant i com es detecta el que el model deixa passar.

## Alternatives descartades

- Kev-4B síncron (ADR-0007): latència.
- Llama Guard 3 1B: amb Falconsai no cap en el criteri de memòria (estimació) i no detecta insults.
- mDeBERTa (zero-shot): molts falsos positius i no cap en memòria amb Falconsai.
- `textdetox`: detecta poc i amb Falconsai superaria el criteri de memòria (estimació).
- API externa de moderació: es manté el descart d'ADR-0007 (dependència d'un tercer i enviament del contingut).

## US de Taiga relacionades

- TG-101 (servei de moderació)
- TG-81 (moderació i revisió humana)
- TG-68 (integració de la cua d'imatges)

## Enllaços

- [[moderation]], [[api]], [[chat]], [[arquitectura-fisica]]
- [[0007-moderacio-local-kev-4b-sincrona]]
