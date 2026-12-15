---
titol: Índex del vault de Perseida
tipus: index
estat: vigent
data: 2026-10-07
us: ["TG-85"]
font: memòria i incepcions del projecte
etiquetes: [index]
---

# Índex del vault de Perseida

Memòria compartida de Perseida (PES UPC-FIB) per a agents d'IA i per als 6 membres de l'equip: arquitectura, decisions, convencions i estat.
Cada nota té frontmatter (`tipus`, `estat`, `us`, `font`); llegeix-lo abans del cos i segueix els enllaços (wikilinks).

## Per on començar (agents i persones)

1. [[onboarding-enginyeria]]
2. [[visio-general]]
3. [[arquitectura-fisica]] i [[backend-hexagonal]]
4. [[definition-of-done]] i [[actualitzacio-del-vault]]
5. [[llegir-el-vault-com-a-agent]]

## Fonts de veritat

ADR acceptada > arquitectura vigent > README dels directoris. Si hi ha conflicte, guanya el vault i es corregeix el README.

## Mapa per carpetes

**arquitectura/**: [[visio-general]], [[arquitectura-fisica]], [[backend-hexagonal]], [[frontend]], [[model-de-domini]], [[serveis-externs]], [[contracte-spotwise]], [[contracte-esdeveniments]], [[contracte-quiz]], [[contracte-zones-recomanades]]

**arquitectura/components/**: [[api]], [[postgres]], [[redis]], [[nginx-proxy-manager]], [[moderation]], [[chat]], [[libretranslate]]

**decisions/**
- [[0001-monorepo-quatre-directoris|ADR-0001 Monorepo]]
- [[0002-docker-compose-en-lloc-de-kubernetes|ADR-0002 Docker Compose]]
- [[0003-un-sol-proces-fastapi|ADR-0003 Un sol procés FastAPI]]
- [[0004-arquitectura-hexagonal-i-tdd-al-domini|ADR-0004 Hexagonal i TDD]]
- [[0005-redis-nomes-com-a-cache-lazy|ADR-0005 Redis cache lazy]]
- [[0006-postgresql-postgis-font-de-veritat|ADR-0006 PostgreSQL/PostGIS]]
- [[0007-moderacio-local-kev-4b-sincrona|ADR-0007 Moderació local (substituïda per ADR-0041)]]
- [[0008-google-oauth2-pkce-jwks-i-sessio-propia|ADR-0008 Google OAuth2 PKCE]]
- [[0009-nginx-proxy-manager-serveix-media-i-spa-admin|ADR-0009 Nginx Proxy Manager]]
- [[0010-gitflow-i-politica-de-pull-requests|ADR-0010 Gitflow i PR]]
- [[0011-client-offline-sqlite-last-write-wins|ADR-0011 Client offline]]
- [[0012-sonarqube-cloud-i-quality-gate|ADR-0012 SonarQube Cloud]]
- [[0013-uv-i-pnpm-com-a-gestors-de-dependencies|ADR-0013 uv i pnpm]]
- [[0014-context-compartit-per-a-assistents-d-ia|ADR-0014 Context compartit IA]]
- [[0015-skills-agnostiques-i-vault-en-catala|ADR-0015 Skills i vault en català]]
- [[0016-ports-i-entitats-riques-al-domini|ADR-0016 Ports i entitats riques al domini]]
- [[0017-injeccio-de-dependencies-i-services-singleton|ADR-0017 DI i services singleton]]
- [[0018-errors-rfc-9457-amb-codis-estables|ADR-0018 Errors RFC 9457]]
- [[0019-tests-despres-del-codi|ADR-0019 Tests després del codi (substituïda per ADR-0028)]]
- [[0020-frontend-expo-router-i-estetica-frutiger-cosmo|ADR-0020 Frontend i Frutiger Cosmo]]
- [[0021-subagents-agnostics-i-generador|ADR-0021 Subagents agnòstics]]
- [[0022-logging-json-global-amb-stdlib|ADR-0022 Logging JSON global]]
- [[0023-convencions-del-model-de-dades|ADR-0023 Convencions del model de dades]]
- [[0024-defensa-en-profunditat-contra-injeccio-sql-i-xss|ADR-0024 Defensa contra injecció SQL i XSS]]
- [[0025-cd-per-ssh-amb-rollback-i-downgrade-de-migracions|ADR-0025 CD per SSH amb rollback i downgrade]]
- [[0026-produccio-per-ports-nat-amb-duckdns-i-certificat-dns-01|ADR-0026 Producció per ports NAT amb DuckDNS]]
- [[0027-skills-de-disseny-de-tercers-subordinades-a-frutiger-cosmo|ADR-0027 Skills de disseny de tercers]]
- [[0028-tdd-estricte-i-politica-de-testing-avancada|ADR-0028 TDD estricte i política de testing]]
- [[0029-apk-android-a-github-releases-amb-obtainium|ADR-0029 APK d'Android a GitHub Releases amb Obtainium]]
- [[0030-protocol-websocket-i-revocacio-per-pub-sub|ADR-0030 Protocol WebSocket i revocació per pub/sub]]
- [[0031-fonts-d-esdeveniments-sota-demanda|ADR-0031 Fonts d'esdeveniments sota demanda]]
- [[0032-leaflet-per-al-mapa-web-i-webview|ADR-0032 Leaflet per al mapa (web i WebView)]]
- [[0033-xat-per-esdeveniment-sala-missatge-i-flux|ADR-0033 Xat per esdeveniment: sala, missatge i flux]]
- [[0034-outbox-xat-directe|ADR-0034 Outbox transaccional per al xat directe]]
- [[0035-copies-de-seguretat-de-postgresql-al-cd|ADR-0035 Còpies de seguretat de PostgreSQL al CD]]
- [[0036-notificacions-push-amb-fcm-directe-i-registre-de-tokens|ADR-0036 Notificacions push amb FCM directe i registre de tokens]]
- [[0037-fonts-de-meteorologia-i-contaminacio-luminica|ADR-0037 Fonts de meteorologia i contaminació lumínica]]
- [[0038-xat-per-sortida-sala-generalitzada-i-participants|ADR-0038 Xat per sortida: sala generalitzada i participants]]
- [[0039-fonts-d-asteroides-propers-cad-i-sentry|ADR-0039 Fonts dels asteroides propers: CAD i Sentry de JPL]]
- [[0040-recordatoris-d-esdeveniments-amb-el-planificador|ADR-0040 Recordatoris d'esdeveniments amb el planificador]]
- [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai|ADR-0041 Moderació local asíncrona]]
- [[0042-una-connexio-de-pub-sub-per-proces|ADR-0042 Una connexió de pub/sub per procés]]
- [[0043-dades-tecniques-dels-esdeveniments-en-jsonb-i-calcul-en-lectura|ADR-0043 Dades tècniques dels esdeveniments: JSONB, càlcul en lectura i circumstàncies locals]]
- [[0044-imatges-de-les-publicacions-al-volum-de-media|ADR-0044 Imatges de les publicacions al volum de media]]
- [[0045-configuracio-avancada-de-npm-desplegada-pel-cd|ADR-0045 Configuració avançada del proxy host desplegada pel CD]]
- [[0046-xat-a-la-cua-persistent-del-client|ADR-0046 Xat a la cua persistent del client]]
- [[0047-seguiment-d-usuaris-escriptures-substituibles-i-conjunt-persistent|ADR-0047 Seguiment d'usuaris]]
- [[0048-cua-persistent-de-moderacio-amb-un-sol-worker|ADR-0048 Cua persistent de moderació amb un sol worker]]
- [[0049-revisio-humana-de-moderacio-i-estat-rebutjat|ADR-0049 Revisió humana de moderació i estat rebutjat]]
- [[0050-interruptors-per-tipus-d-avis-sense-proximitat|ADR-0050 Interruptors per tipus d'avís sense proximitat]]
- [[0051-avisos-socials-i-de-la-imatge-del-dia|ADR-0051 Avisos socials i de la imatge del dia]]
- [[0052-traduccio-de-l-apod-amb-libretranslate|ADR-0052 Traducció de l'APOD amb LibreTranslate]]
- [[0053-fotos-als-xats|ADR-0053 Fotos als xats]]

**convencions/**: [[gitflow]], [[definition-of-done]], [[qualitat]], [[seguretat]], [[testing]], [[retroalimentacio-de-testing]], [[assistents-ia]], [[actualitzacio-del-vault]], [[notes-obsidian]]

**producte/**: [[not-list]], [[stakeholders]], [[epiques-i-us]]

**estat/**: les sessions de treball són a `estat/sessions/` i el registre d'errors de testing a `estat/errors/` ([[errors-de-testing.base]]); l'estat de les US és a Taiga

**guies/**: [[onboarding-enginyeria]], [[llegir-el-vault-com-a-agent]], [[arrencada]], [[proves-e2e]], [[skills-de-disseny-de-tercers]], [[pr-apilades-amb-gh-stack]]

## Plantilles

A `plantilles/`: `adr`, `component`, `convencio`, `sessio`.
Per usar-les, activa el connector Plantilles d'Obsidian (carpeta `plantilles`, ja configurada) i executa «Insereix plantilla» en una nota nova.
