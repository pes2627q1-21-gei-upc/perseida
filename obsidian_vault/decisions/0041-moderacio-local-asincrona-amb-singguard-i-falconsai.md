---
titol: "Moderació local asíncrona amb SingGuard i Falconsai"
tipus: adr
estat: acceptada
data: "2026-12-03"
us: ["TG-101", "TG-81", "TG-68"]
font: "US TG-101 (#510); criteris d'acceptació de TG-81 (Taiga, 03/12/2026); informe de l'spike de moderació (fora del repo, INFORME-spike-moderacion.md, §0, §10.1 i §14, 02/12/2026); nota afegida amb la mesura dins de Docker a la VM (TG-101, #513, 04/12/2026); nota amb les decisions de l'equip comunicades per la persona responsable (04/12/2026); nota amb la segona mesura a la VM (TG-101, #513, 04/12/2026); nota amb les xifres de text vigents (TG-101, #515, 04/12/2026); nota amb la comprovació de la llicència de Falconsai a l'API i la fitxa de Hugging Face (TG-101, #516, 04/12/2026); nota dels estats de moderació del domini (TG-81, #707, 05/12/2026); nota del worker de la cua (TG-81, #710, 07/12/2026); nota de la cua persistent i dels punts resolts (TG-81, #714, ADR-0046, 08/12/2026)"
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
- **Moderació asíncrona (TG-81):** el text es desa com a pendent en una cua persistent i la petició respon sense esperar el model. Un sol worker avalua d'un en un, per ordre d'arribada.
- **Res es difon sense avaluar:** el contingut pendent o marcat no surt als historials, previsualitzacions, comptadors de no llegits ni difusions dels altres.
- **`allow`:** passa a aprovat i es difon.
- **`flagged`:** passa a revisió humana. No es difon, no es rebutja automàticament i el compte no canvia.
- **Servei no disponible** (timeout, error o resposta invàlida): no s'aprova mai per defecte; l'avaluació es reintenta sense duplicats, també després de reiniciar l'API.
- **Imatge:** espera a la cua persistent i no es publica sense avaluar (s'integra a TG-68).
- **Xat:** TG-81 modificarà el flux d'[[0033-xat-per-esdeveniment-sala-missatge-i-flux]] (i l'enviament del xat directe, [[0034-outbox-xat-directe]]). Des de la tasca 3/8 (07/12/2026) el xat i les publicacions es desen `pending` i s'encuen en la mateixa transacció, sense moderació síncrona ([[model-de-domini#Encuament en la mateixa transacció (TG-81, tasca 3/8)]]). Des de la 4/8 hi ha el worker i des de la 5/8 només es difon i es mostra als altres el contingut aprovat (vegeu les notes de sota).
- Límits previstos del contenidor: `cpus: 1.0`, `mem_limit: 2300m`.

El contracte HTTP i l'estructura del servei són a [[moderation]]. El servei és un paquet pla, sense capes hexagonals: excepció a [[0004-arquitectura-hexagonal-i-tdd-al-domini]] i [[0016-ports-i-entitats-riques-al-domini]] perquè és un microservei a part.

## Mesures

Fetes a la VM, **fora de Docker**, amb el límit `MemoryMax=2300M` de systemd. En decidir, el límit encara no s'havia provat amb Docker (vegeu la nota de sota).

| Mesura | Resultat |
|---|---|
| Pic de memòria conjunt | 1,56 GiB |
| p95 text | 0,63 s |
| p95 imatge | 0,45 s |
| p95 en sèrie (imatge + text) | 1,10 s (12 MP) i 1,23 s (1080p) |
| Primera petició de text en fred | 6,6 s |

> [!note] Mesura posterior dins de Docker (04/12/2026, TG-101 #513)
> A la VM, amb un límit de 2252 MiB i la memòria cau buidada: 251 de 251 peticions sense fallides, sense OOM ni reinicis, però `max` de `memory.events` 447, de manera que, amb la regla vigent en mesurar, el criteri de memòria de la US (2,2 GiB) no es complia. p95 de text 4,88 s; en ràfega, fins a uns 30 s. La decisió d'aquesta ADR no canvia. Detall a [[moderation#Mesura a la VM (04/12/2026, 15:44-16:03 CET)]].

> [!note] Decisions de l'equip posteriors a la mesura (04/12/2026, TG-101)
> - El criteri 3 passa a ser «sense OOM, reinicis ni errors, i la VM sempre amb almenys 500 MiB disponibles» (llindar sense validar); es revisarà amb usuaris reals. La mesura anterior el compleix (mínim mostrejat d'uns 1,94 GiB, amb límit de 2252 MiB; els `2300m` no s'han mesurat). L'script i la US a Taiga encara no s'han adaptat.
> - El backend enviarà les peticions de moderació d'una en una i la resta esperarà a la cua (tasca 5/7, sense implementar). El temps d'espera continua sense validar.
> - Provisional, no tancat: la imatge arribarà a producció copiada a mà (`docker save` i `docker load`); publicar-la en un registre exigiria revisar abans les llicències.
>
> Detall a [[moderation#Redefinició del criteri 3 (decisió de l'equip, 04/12/2026)]].

> [!note] Script i US adaptats (04/12/2026, TG-101 #513)
> Posterior a la nota anterior: la US de Taiga ja té el criteri 3 redefinit i `measure_moderation.py` l'aplica, amb `2300m`. La mesura a la VM no s'ha repetit i l'script nou no s'ha executat amb un Docker real. La decisió d'aquesta ADR no canvia. Detall i limitacions a [[moderation#Mesura de càrrega i criteri de memòria]].

> [!note] Mesura repetida (04/12/2026, 21:55-22:14 CET, TG-101 #513)
> Posterior a les notes anteriors: a la VM, amb l'script adaptat i `2300m`, «compleix»: 251 de 251 peticions sense fallides, sense OOM ni reinicis i un mínim disponible mostrejat d'uns 1,83 GiB. La decisió d'aquesta ADR no canvia. Detall a [[moderation#Segona mesura a la VM (04/12/2026, 21:55-22:14 CET)]].

## Límits no validats

> [!warning] La qualitat de la moderació no està validada
> - **Text:** regles de spam **provisionals** + SingGuard amb la **política per defecte**: 48/69 infraccions detectades i 16/66 falsos positius (informe, §14.3) en un conjunt sintètic **sense revisar**, amb la part de spam inflada (les regles es van escriure veient el conjunt). Les amenaces velades són un punt feble.
> - **Imatge:** en local, amb llindar 0,5, 56/60 positius detectats i 2/99 falsos positius (informe, §10.1). Els positius eren **dibuixos** (`hentai`), no fotos; els negatius, 60 dibuixos `anime` i 39 imatges de la NASA. **No s'ha provat amb fotos reals** de contingut sexual ni amb violència, i la qualitat no s'ha mesurat a la VM.
> - **`off_topic`:** sense solució (9/20).
> - El temps d'espera de 10 s és una proposta sense validar.
> - La llicència de Falconsai no s'ha verificat.

> [!note] Xifres de text vigents (04/12/2026, TG-101 #515)
> Les 48/69 i 16/66 de dalt són històriques (conjunt sense revisar). Les vigents, d'un altre conjunt i per tant no comparables directament, són 63/87 deteccions i 16/66 falsos positius, en local. La part de spam continua inflada. La decisió d'aquesta ADR no canvia. Detall i límits a [[moderation#Avaluació del text (TG-101, #515)]].

> [!note] Llicència de Falconsai comprovada (04/12/2026, TG-101 #516)
> Posterior a la llista de dalt. A l'API i la fitxa de Hugging Face (revisió `96cb0d0342c7afb80cab76ecc58b265fa44da256`) les metadades declaren `license: apache-2.0`; el repositori del model no té cap fitxer `LICENSE` ni `NOTICE`; la fitxa diu que s'ha ajustat amb un conjunt propietari d'unes 80.000 imatges, no publicat; el model base que cita, `google/vit-base-patch16-224-in21k`, també declara apache-2.0 (revisió d'aquell dia, no fixada). **No és una revisió legal.** La decisió d'aquesta ADR no canvia. Detall a [[moderation#Llicències]].

> [!note] Estats de moderació del domini (05/12/2026, TG-81 #707)
> Posterior a la llista de dalt. Decisions de la persona responsable a la tasca 1/8 de TG-81:
> - **Sense estat `rejected`:** el contingut és `pending`, `approved` o `in_review`, i res no es rebutja automàticament. Resol la part «si el contingut es rebutja» de «Pendent de decidir».
> - **Edició d'una publicació aprovada:** és una revisió pendent amb versió. Es continua mostrant el text aprovat fins que la revisió s'aprova; una edició nova la substitueix i tornar al text aprovat la descarta. Cada canvi puja la versió i el veredicte d'una versió antiga s'ignora.
> - **Edició de contingut no aprovat:** si la publicació (o la seva revisió) és `pending` o `in_review`, el text nou substitueix el marcat i torna a `pending`. És intencionat: el text marcat ja no és el contingut, ningú més no el veu i el nou passa pel model; si també es marca, torna a revisió.
>
> La decisió d'aquesta ADR no canvia. Detall a [[model-de-domini#Estats de moderació del contingut (TG-81)]].

> [!note] Worker de la cua (07/12/2026, TG-81 #710)
> Posterior a la llista de dalt. El worker de TG-81 modera també la imatge de les publicacions (TG-96), no a TG-68: primer el text i, si és `allow`, la imatge. Amb l'ajust `MODERATION_ENABLED` (`false` per defecte) el worker aprova sense avaluar: és l'estat de producció fins que hi hagi la cua de revisió humana. La decisió d'aquesta ADR no canvia. Detall a [[model-de-domini#Worker de la cua (TG-81, tasca 4/8)]].

> [!note] Difusió i lectures (07/12/2026, TG-81 #711)
> Posterior a la llista de dalt. El worker difon el missatge del xat d'esdeveniment o de sortida quan l'aprova (*best effort*), l'outbox del directe espera el veredicte, i les lectures i les denúncies mostren als altres només l'aprovat; l'autora veu el seu contingut en qualsevol estat. La decisió d'aquesta ADR no canvia. Detall a [[model-de-domini#Difusió i lectures (TG-81, tasca 5/8)]].

> [!note] Cua persistent i punts resolts (08/12/2026, TG-81 #714)
> Posterior a la llista de dalt. Les decisions de la cua i del worker són a [[0046-cua-persistent-de-moderacio-amb-un-sol-worker]]. De «Pendent de decidir»:
> - **Què veu l'autor:** resolt. L'autora veu el seu contingut en qualsevol estat i l'etiqueta «s'està avaluant» o «en revisió» ([[frontend#Estat de moderació al client (TG-81, tasca 7/8)]]). No hi ha estat `rejected` ([[model-de-domini#Estats de moderació del contingut (TG-81)]]).
> - **Reintents:** resolt a [[0046-cua-persistent-de-moderacio-amb-un-sol-worker]].
> - **Continuen pendents:** qui revisa, en quin termini i la cua de revisió; i si s'accepta la qualitat del text mesurada.
>
> La decisió d'aquesta ADR no canvia.

## Conseqüències

### Positives

- No es depèn d'un tercer i el contingut dels usuaris no surt del servidor.
- Un veredicte erroni de `flagged` no elimina res sense revisió humana.

### Negatives (assumides)

- El contingut triga més a veure's: espera torn a la cua, i si `moderation` no respon queda pendent.
- Cal una cua persistent i estats de moderació (TG-81).
- El contingut legítim marcat queda retingut fins que es revisa.
- Cal revisió humana.
- El que el model no detecta no arriba a la revisió.
- El model de text pot ser manipulat: risc acceptat, que es mesurarà per idioma a la tasca 6/7 de TG-101 (vegeu [[moderation]]).

## Fora d'abast de TG-101

`off_topic`, context de la conversa, pujada d'imatges, cua de revisió i accions sobre comptes.

## Pendent de decidir

- Qui revisa, en quin termini i amb quina US es fa la cua de revisió. La moderació no s'activa a producció sense aquesta cua.
- Què veu l'autor mentre està pendent o en revisió.
- ~~Si el contingut es rebutja.~~ **Resolt** (05/12/2026, TG-81 #707): el contingut marcat no es rebutja automàticament, passa a revisió humana. Vegeu la nota «Estats de moderació del domini», més amunt.
- Quants reintents es fan i què passa quan s'esgoten.
- Si s'accepta la qualitat de text mesurada i quin mínim s'exigeix.

## Alternatives descartades

- Kev-4B (ADR-0007): latència.
- Publicar el text marcat o sense avaluar i revisar-lo després: contradiu els criteris d'acceptació de TG-81.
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
