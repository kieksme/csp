# Entwicklung und Tests

## Arbeitsablauf

Node.js 22.12+ und pnpm 12.8.1 verwenden. Nach `pnpm install --frozen-lockfile` zunächst `pnpm build`, damit Workspace-Exporte verfügbar sind. Die Demo dient zur lokalen Produktentwicklung; Kundenanpassungen gehören in eigenständige Kundenrepos.

| Befehl                | Prüfung / Zweck                                                                                             |
| --------------------- | ----------------------------------------------------------------------------------------------------------- |
| `pnpm check:versions` | Gemeinsame Version, Release-Konfiguration, Plugin-Kompatibilität und Paketnamen                             |
| `pnpm check:readme`   | Paketliste der README stimmt mit den `package.json`-Beschreibungen überein (`pnpm sync:readme` erzeugt sie) |
| `pnpm lint`           | Prettier für Quellcode, Workflows und Dokumentation                                                         |
| `pnpm typecheck`      | TypeScript ohne Ausgabe                                                                                     |
| `pnpm test`           | Vitest-Unit-/Integrationstests für SDK, Server, Provider, CLI und Releases                                  |
| `pnpm test:docs`      | Wiki-Abgleich einschließlich Links, Header, Löschungen und Wiederholung                                     |
| `pnpm build`          | Alle Pakete, Demo (einschließlich Admin-SPA in `dist-api/admin`), Northstar, Vorlage                        |
| `pnpm test:bundle`    | Prüft nach `pnpm build`, dass kein Admin-Code im öffentlichen Bundle liegt                                  |
| `pnpm check`          | Versionsprüfung, Formatierung, Typen, Tests, Dokumentationsprüfung und Builds                               |
| `pnpm test:packages`  | Gepackte npm-Pakete in frischer Kundeninstanz und externes Plugin add/remove                                |
| `pnpm test:browser`   | Playwright für Desktop/Mobile, zwei Instanzen, Offline, Fehlerfälle und Admin-SPA                           |

Vor Browsertests `pnpm exec playwright install chromium` ausführen. In CI installiert Playwright zusätzlich die Systemabhängigkeiten. `pnpm format` formatiert die Dateien; generiertes `CHANGELOG.md` ist von der allgemeinen Prüfung ausgenommen.

## Admin-Oberfläche lokal

Die Admin-SPA des Plugins `@kieksme/csp-plugin-admin` ist ein Build-Artefakt und läuft im API-Prozess, nicht im Vite-Dev-Server. Zuerst `pnpm build` (erzeugt `packages/plugin-admin/dist/spa/` und für die Demo `apps/demo/dist-api/admin/`), dann `pnpm dev:api` und `http://localhost:3001/admin/` öffnen (Demo-Anmeldung, `CSP_DEMO=true` ist in `apps/demo/.env.development` gesetzt; Redirect-URI eines echten Anbieters im Entwicklungsmodus: `http://localhost:3001/admin/auth/callback`). Auf Port 5173 ist `/admin` nicht erreichbar. Nach Änderungen an der SPA erneut `pnpm build` ausführen (oder für die Demo `pnpm --filter csp-demo build`, das `csp build-admin` mit aufruft) und die API neu starten (der Index wird beim Start gelesen); die Demo liest `apps/demo/dist-api/admin/` vor dem Paket-SPA. Der Browser-Modulvertrag wird mit `tests/browser/admin-modules.spec.ts` geprüft: Der Host `tests/helpers/admin-modules-server.ts` (Port 3021) baut die SPA mit den Testmodulen aus `tests/fixtures/admin-modules/` in ein Temp-Verzeichnis und startet mit `CSP_DEMO=true`. Die Playwright-Tests der Admin-SPA starten zusätzlich einen Mock-Identitätsanbieter (`tests/helpers/admin-idp.ts`, Port 3020) und eine OIDC-API (`tests/helpers/admin-oidc-server.ts`, Port 3019); damit sind auch die Ports 3019, 3020 und 3021 belegt. Details: [Admin-Plugin](admin.md#entwicklungsmodus).

## Mehrere Instanzen parallel betreiben

`csp dev` startet das Frontend standardmäßig auf Port 5173 und die API auf 3001. Für mehrere Instanzen gleichzeitig braucht jede ein eigenes Port-Paar:

- `CSP_WEB_PORT`: Frontend-Dev-Server (`strictPort`, ein belegter Port führt zum Abbruch)
- `CSP_PORT`: API
- `CSP_ALLOWED_ORIGINS`: Web-Origin der Instanz, z. B. `http://localhost:5201`
- `CSP_API_URL`: API-Origin der Instanz, z. B. `http://localhost:3201`, sofern das Frontend die API nicht über den Standard erreicht

```sh
# .env.local einer Instanz (nur ein Beispiel; der Code erzwingt kein Portschema)
CSP_WEB_PORT=5201
CSP_PORT=3201
CSP_ALLOWED_ORIGINS=http://localhost:5201
CSP_API_URL=http://localhost:3201
```

Factory-Jobs verwenden Ports ab 5100 und sollten nicht mit den Instanz-Ports kollidieren. Details zu den Variablen: [Konfiguration](configuration.md#build-und-runtime-getrennt-konfigurieren).

## Dokumentation bei Feature-Änderungen

Jede Ergänzung, Änderung oder Entfernung eines Features muss im selben PR die betroffene Dokumentation aktualisieren. Die Dokumentationsänderung ist Teil der Fertigstellung und muss vor dem Merge vorhanden sein; sie darf nicht auf einen späteren PR verschoben werden.

Für neue oder geänderte Konfigurationsoptionen in [Konfiguration](configuration.md) Name, Zweck, Pflichtstatus, Standardwert, zulässige Werte und Grenzen sowie Build-/Runtime-Zuordnung dokumentieren. Beispiele, Env-Vorlagen und das Editor-Schema bei Änderungen ihres Vertrags ebenfalls aktualisieren. Bei Änderungen an Verhalten, Plugins, CLI, API oder Deployment die jeweiligen Seiten unter `docs/` und betroffene README-Dateien anpassen; entfernte Funktionen auch aus Beispielen entfernen.

`docs/` ist die Quelle für das GitHub-Wiki. Verwaltete Wiki-Seiten nicht direkt bearbeiten; sie werden aus dem Release-Tag veröffentlicht. Im PR die geänderten Dokumentationsdateien nennen und die Dokumentationsprüfung bestätigen. `pnpm test:docs` sowie die Formatierungsprüfung müssen erfolgreich sein. Die Linkprüfung ersetzt nicht den inhaltlichen Abgleich mit dem implementierten Verhalten.

## Software Factory

Issues mit dem Label `factory` baut die Software Factory über Intake → Spec → Build → Gate → Review → Approve zu je einem Pull Request. Die Mechanik (Orchestrator-Skill, Agenten, Skripte, Dashboard) liegt zentral im Plugin [`kieksme/csp-factory`](https://github.com/kieksme/csp-factory) und ist in `.claude/settings.json` auf eine Version gepinnt. In diesem Repo bleiben `factory/checks.sh`, `factory/config.json` (nur Abweichungen von den Plugin-Defaults) und die Rollenregeln in `AGENTS.md`. Laufzeitdaten stehen in `factory/jobs/` und sind nicht versioniert.

`factory/checks.sh` führt `pnpm install --frozen-lockfile` und `pnpm check` aus und ist das Gate jedes Jobs; Jobs dürfen `factory/checks.sh`, `factory/config.json`, `.claude/*` und `.github/workflows/*` nicht ändern. Das Dashboard startet `/csp-factory:dashboard` in einer Claude-Code-Session in diesem Repo (erster freier Port ab 8787, nur 127.0.0.1). Jeder Job arbeitet in einem eigenen Worktree unter `.worktrees/<job-id>`; Werkzeuge, die `.gitignore` nicht auswerten, müssen dieses Verzeichnis ausnehmen.

## CI

`.github/workflows/ci.yml` läuft bei Pull Requests und Pushes auf `main`. Der Prüfjob führt `pnpm check`, den Paket-Smoke-Test und Browsertests aus und lädt Browser-Belege als Artefakt hoch. Ein separater Job baut das API-Image und prüft `/health` im Demo-Modus.

Tests verwenden Mocks und synthetische Daten. Produktionszugänge separat prüfen: Team, Schichten, Bilder, Alerts, Kuma-Monitore und eine Chat-Antwort mit dem gewählten Provider. `/health` allein deckt diese Integration nicht ab.

## Änderungen an Paketen und Vorlage

Neue Plugins müssen Browser-/Server-Exporte, deklarierte SDK-Kompatibilität, veröffentlichte Typen und konsistente Metadaten bereitstellen. Neue Workspace-Pakete in `release-please-config.json` aufnehmen. Eigene Versionen nicht unabhängig erhöhen; Release Please verwaltet die gemeinsame Produktversion.

Die CLI-Vorlage stammt aus `templates/customer`. Änderungen dort vornehmen und mit Paket-Smoke-Tests prüfen. Kundeninstanzen erhalten spätere Vorlagenänderungen nicht automatisch; bestehende Repos müssen die betroffenen Konfigurations-/Workflow-Dateien bewusst aktualisieren.

Änderungen als Conventional Commits liefern, einschließlich des Squash-Merge-Titels. `fix:` löst Patch-, `feat:` Minor- und `feat!:`/`BREAKING CHANGE:` inkompatible Releases aus. Dokumentation im selben PR wie die betroffene Funktion aktualisieren. Secrets und reale Kundendaten nicht in Testfixtures aufnehmen.

Weiter: [Plugin-SDK](plugin-sdk.md), [Betrieb und Releases](operations.md), [Dokumentation und Wiki](wiki.md).

Teams-Support wird über API-/JWT-/Übernahme-Tests sowie `tests/browser/support.spec.ts` geprüft. CI startet PostgreSQL 17 für Persistenz-, Outbox- und Lease-Tests; lokal mit `CSP_TEST_DATABASE_URL` aktivieren. Der Support-Browser-Test nutzt die gebaute synthetische Demo auf Port 4176 und deren API auf 3017. Echte Teams-Verbindung separat abnehmen.

Slack-Support wird in `tests/slack.test.ts` geprüft: HMAC, Kontextgrenzen, Mitgliedschaft, Übernahme, Antworten, Duplikate, Inbox-Neustart, Aufbewahrung, Bestätigungsfrist und API-Limits. Mit `CSP_TEST_DATABASE_URL` laufen Datenbanktests seriell, da beide Transporte denselben exklusiven Runtime-Lock prüfen. `pnpm test:packages` installiert beide Supporttransporte nacheinander als Tarballs in einer frischen Kundeninstanz. Echte Slack-Verbindung separat abnehmen.

### Chats-Admin im Browser prüfen

`pnpm test:browser -- tests/browser/admin-chats.spec.ts` prüft Desktop und Mobil mit einem isolierten synthetischen Testhost (`tests/helpers/admin-chats-server.ts`): echte Chats-REST-Routen, MemoryStore und gemeinsamer Realtime-Hub, keine Provider oder Kundendaten. `playwright.config.ts` startet ihn auf Port 3023 (mit Realtime-Hub) und auf Port 3024 (ohne Hub, mit `CSP_ADMIN_CHATS_POLL_SECONDS=5`, für den Polling-Nachweis des konfigurierten Takts). Die Teststeuerung `POST /__chats/reset` und `/__chats/record` gibt es nur in diesem Host unter `tests/`: er speichert ein synthetisches Gespräch und veröffentlicht erst danach auf dem Topic `chats`. Der Test prüft Seed, Filter, Seiten, Live-Aktualisierung über die echte WebSocket-Verbindung samt Reconnect, Polling, Leseposition und Banner, Fehlerzustände, Angriffstexte als reinen Text, Tastatur, Axe, Sprachen sowie 320 px; Screenshots für hell, dunkel und 320 px liegen als Playwright-Testartefakte vor. Die Datenschutz-Regressionstests der Demo (kein Besuchertext in Liste, Detail und Realtime-Nutzlast) stehen in `tests/admin-chats.test.ts`, die Reader-Logik in `tests/admin-chats-browser.test.ts`.

## GitHub-Actions-Runner

Die Workflows verwenden die Organisationsgruppe `homelab-public` für CI, Builds und Releases. Die Gruppe stellt den Homelab-Runner `runner-kieksme` bereit und ist auch für öffentliche Repositories vorgesehen. Bereits getrennte interne Deploy-Jobs bleiben auf `homelab-private`; öffentliche PR-Jobs werden dieser privaten Gruppe nicht zugeordnet. Ein verfügbarer Runner in der jeweiligen Gruppe ist Voraussetzung für die Ausführung.
