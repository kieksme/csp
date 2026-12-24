# @kieksme/csp-cli

Kommandozeile des Customer Service Portal (CSP). Das Paket installiert den Befehl `csp` und deckt den kompletten Lebenszyklus einer **eigenständigen Kundeninstanz** ab:

- neue Kundeninstanz aus der Vorlage erzeugen (`init`),
- Profil (`portal.config.json`) prüfen und aufgelöste Werte ansehen (`validate`, `inspect`),
- Frontend und API entwickeln, bauen und starten (`dev`, `build`, `start`),
- Plugins hinzufügen, entfernen und auflisten (`plugin add|remove|list`),
- ältere Instanzen auf das Profil-Format umstellen (`migrate`).

Die CLI enthält keine Produktlogik. Die gemeinsame Anwendung liegt in `@kieksme/csp-core`, die Plugin-Schnittstelle in `@kieksme/csp-sdk`; die CLI orchestriert Vite, esbuild und pnpm um diese Pakete herum. Weitere Hintergründe: [Installation](../../docs/installation.md), [Plugins und CLI](../../docs/plugins.md), [Konfiguration](../../docs/configuration.md).

## Voraussetzungen

- Node.js **22.12 oder neuer**
- **pnpm** (die CLI ruft `pnpm add`, `pnpm remove` und `pnpm install` selbst auf)

## Installation und Aufruf

Neue Instanzen werden ohne vorherige Installation erzeugt:

```sh
pnpm dlx @kieksme/csp-cli init mein-kundenportal
```

Die erzeugte Instanz hat `@kieksme/csp-cli` als `devDependency` und verdrahtet die Befehle als Skripte (`pnpm validate`, `pnpm dev`, `pnpm build`, `pnpm start`). Direkt aufrufen geht mit `pnpm exec csp <befehl>`.

## Hilfe und Terminal-Ausgabe

`csp`, `csp help` und `csp --help` zeigen das CSP-Logo als ASCII-Art, alle Befehle, Optionen und Beispiele. `csp --version` (`-v`) gibt die CLI-Version aus.

Die Ausgabe ist farbig (Bibliothek [`picocolors`](https://github.com/alexeyraspopov/picocolors)): Erfolge `✔` grün, Fehler `✖` rot auf stderr, Hinweise und Befehle in Cyan/Gelb. Fehler wegen falscher Bedienung verweisen zusätzlich auf `csp --help`. Farben werden automatisch abgeschaltet, wenn die Ausgabe kein Terminal ist (Pipe, Datei, viele CI-Systeme). Steuerbar über die üblichen Variablen: `NO_COLOR=1` schaltet Farben ab, `FORCE_COLOR=1` erzwingt sie.

**Skriptfreundlich:** Ist stdout kein Terminal, bleibt die Ausgabe maschinenlesbar. `validate` und `inspect` liefern JSON, `plugin list|add|remove` einen Paketnamen pro Zeile. Im Terminal zeigen `validate` eine Zusammenfassung und `plugin` eine formatierte Liste; `validate --json` erzwingt auch dort JSON.

## Schnellstart

```sh
pnpm dlx @kieksme/csp-cli init mein-kundenportal
cd mein-kundenportal
cp .env.example .env      # Provider und Runtime konfigurieren
pnpm install
pnpm exec csp validate    # Profil, Plugins und Env prüfen
pnpm dev                  # Frontend :5173 + API :3001
```

Für Produktion: `pnpm build`, danach `pnpm start`. Das Lockfile nach der ersten Installation einchecken.

## Befehle

| Befehl                                      | Zweck                                                                          |
| ------------------------------------------- | ------------------------------------------------------------------------------ |
| `csp init <verzeichnis>`                    | Kundeninstanz aus der Vorlage anlegen                                          |
| `csp validate [--production] [--json]`      | Profil und Plugin-Registrierung prüfen                                         |
| `csp inspect`                               | Aufgelöste öffentliche Konfiguration samt Herkunft der Werte als JSON ausgeben |
| `csp dev`                                   | Vite-Dev-Server (Frontend) und API gemeinsam starten                           |
| `csp build [--production] [--mode <modus>]` | Frontend nach `dist/` und API nach `dist-api/` bauen                           |
| `csp build-admin [--config <datei>]`        | Admin-SPA mit den Admin-Teilen der Plugins nach `dist-api/admin/` bauen        |
| `csp start`                                 | Gebaute API (`dist-api/server.js`) starten                                     |
| `csp migrate`                               | Basisprofil aus einer alten `portal.plugins.json` erzeugen                     |
| `csp plugin add <paket>`                    | Plugin installieren und registrieren                                           |
| `csp plugin remove <paketname>`             | Plugin entfernen und Registrierung bereinigen                                  |
| `csp plugin list`                           | Registrierte Plugins ausgeben                                                  |

### Gemeinsame Optionen

| Option             | Bedeutung                                                                                                                                      |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `--config <datei>` | Pfad zum Profil. Standard: `CSP_CONFIG_PATH`, sonst `portal.config.json` im aktuellen Verzeichnis. Alle Dateipfade im Profil sind relativ dazu |
| `--mode <modus>`   | Vite-Modus für `.env.[modus]`-Dateien beim Build/Dev. Standard: `production` (bei `dev`: `development`)                                        |
| `--json`           | Nur `validate`: JSON statt Zusammenfassung ausgeben. Ohne Terminal (Pipe/CI) ist JSON ohnehin Standard                                         |
| `-h`, `--help`     | Hilfe mit Logo anzeigen                                                                                                                        |
| `-v`, `--version`  | CLI-Version anzeigen                                                                                                                           |
| `--production`     | Strengere Prüfung: Beispiel-Hotline und `example.invalid`-Adressen werden abgelehnt, außer die Instanz ist ausdrücklich eine Demo              |

### `init`

Zeigt nach dem Anlegen das Logo und die nächsten Schritte. Kopiert die Kunden-Vorlage (`portal.config.json`, `content.json`, `.env.example`, `.env.*.example`, `package.json`, CI-Vorlage) in ein **noch nicht vorhandenes** Verzeichnis. Es werden keine Abhängigkeiten installiert. Die Instanz sollte außerhalb des Produkt-Workspaces liegen, damit Plugin-Mutationen dessen Lockfile nicht verändern. Die Vorlage aktiviert `contact`, `content` und `chat`.

### `validate` und `inspect`

Beide laden das Profil strikt (Schema-Version 1), lösen Env-Overrides auf und prüfen, dass die Plugins in `dependencies` stehen und `./browser`- sowie `./server`-Exporte liefern. `validate` gibt im Terminal eine farbige Zusammenfassung aus, sonst (oder mit `--json`) `{ valid, id, plugins }` als JSON; `inspect` immer JSON mit der öffentlichen Konfiguration und der Herkunft jedes Werts. Beides eignet sich als CI-Schritt; `inspect` enthält keine Provider-Schlüssel.

### `dev`

Erzeugt Einstiegsdateien im Arbeitsverzeichnis `.csp/`, startet Vite auf `127.0.0.1` und dem Port aus `CSP_WEB_PORT` (Standard `5173`, `strictPort`) und die API parallel. Ein ungültiger `CSP_WEB_PORT` bricht vor dem Start ab; `build`, `start`, `validate` und `inspect` lesen ihn nicht. `CSP_ALLOWED_ORIGINS` und gegebenenfalls `CSP_API_URL` müssen zum gewählten Port passen. Änderungen am Profil oder an Plugins erfordern einen Neustart.

### `build`

Baut das Frontend nach `dist/` und bündelt die API nach `dist-api/server.js`; das Profil wird nach `dist-api/portal.config.json` kopiert. Am Ende meldet die CLI Dauer und Ausgabeverzeichnisse. Die Paketversion der Instanz erscheint im Footer. Frontend und API müssen mit **demselben Profil** gebaut werden: ändert sich die Plugin-Auswahl, lehnt die API den Start ab, bis neu gebaut wurde.

### `build-admin`

Baut die Admin-SPA des Plugins `@kieksme/csp-plugin-admin` für diese Instanz nach `dist-api/admin/` (nie nach `dist/`). Die CLI liest die Plugin-Namen wie `plugin list`, nimmt Pakete `csp-plugin-admin-*` über `<paket>/browser` und Plugins mit `cspPlugin.admin` über `<paket>/admin` auf (Typ `AdminBrowserPlugin`, siehe [Admin-Plugin](../../docs/admin.md#browser-modulvertrag)) und schreibt dafür `.csp/admin-modules.ts`. Ohne das Plugin `admin` baut der Befehl nichts. `build` ruft ihn bei installiertem `admin` selbst auf. Pakete `csp-plugin-admin-*` stehen nicht in `portal.browser.ts`, sondern nur in `portal.server.ts`.

### `start`

Validiert das Profil und startet `dist-api/server.js`. Port und Bind-Adresse kommen aus `CSP_PORT` (Standard `3001`) und `CSP_HOST` (Standard `0.0.0.0`). Das statische Frontend (`dist/`) wird separat ausgeliefert.

### `migrate`

Erzeugt aus einer vorhandenen `portal.plugins.json` ein Basisprofil. Bestehende Dateien werden **nie überschrieben**; existiert das Profil bereits, bricht der Befehl ab. Kundenspezifische TypeScript-Anpassungen migriert die CLI nicht.

## Plugins verwalten

Im eigenständigen Kundenrepo:

```sh
pnpm exec csp plugin list
pnpm exec csp plugin add @kieksme/csp-plugin-signl4
pnpm exec csp plugin add @kieksme/csp-plugin-kuma@<version>
pnpm exec csp plugin remove @kieksme/csp-plugin-kuma   # ohne Versionsangabe
```

`add` führt `pnpm add --save-exact` aus, prüft die `cspPlugin`-Metadaten (IDs, SDK-Kompatibilität, `requires`) und trägt das Plugin in `portal.config.json` ein. Bei Instanzen mit `portal.plugins.json` wird stattdessen diese Liste samt `portal.browser.ts` und `portal.server.ts` gepflegt. `remove` wird abgelehnt, wenn ein verbleibendes Plugin vom entfernten abhängt.

Schlägt eine Änderung fehl, stellt die CLI `package.json`, Lockfile, Workspace-Datei und Registrierungen aus Sicherungen wieder her und versucht, den vorherigen Dependency-Baum zu installieren.

Plugin-Mutationen sind nur in einem **eigenständigen** Kundenrepo erlaubt. Ein übergeordneter pnpm-Workspace oder eine eigene Paketliste in `pnpm-workspace.yaml` wird abgelehnt. Nach einer Änderung Provider-Variablen am API-Host anpassen, Frontend und API neu bauen und deployen.

## Konfiguration und Umgebung

- Profil: `portal.config.json` (Editor-Schema: `runtime/portal.schema.json` in diesem Paket). Priorität: zentrale Defaults → Profil → unterstützte öffentliche Env-Overrides.
- Builds (`build`, `dev`) lesen `.env.branding`, `.env`, `.env.local`, die modusspezifischen Vite-Dateien und danach Prozessvariablen. `start` und die API laden `.env.branding`, `.env`, `.env.local` und Prozessvariablen.
- Geheimnisse und Provider-Schlüssel gehören nur in die API-Umgebung, nie in `VITE_*`-Variablen.
- OpenTelemetry wird beim Start der API automatisch vorgeladen; siehe [Datadog](../../docs/datadog.md).

Vollständige Referenz: [Konfiguration](../../docs/configuration.md).

## Betrieb

Das Paket liefert unter `runtime/` ein `Dockerfile` für das API-Image sowie das Editor-Schema des Profils mit. Das Image enthält standardmäßig `curl` für HTTP-Healthchecks von Hosting-Plattformen; mit `--build-arg INSTALL_CURL=false` entfällt die Installation (zum Beispiel bei Kubernetes-Probes). Für Coolify `GET /health` auf dem internen Port 3001 prüfen und HTTP 200 erwarten. Einstellungen: [Deployment](../../docs/deployment.md).

## Suchmaschinen

Alle Portal-Builds enthalten standardmäßig `noindex, nofollow`, eine sperrende `robots.txt` und eine `_headers`-Vorlage. Bei Unterpfad-Hosting muss `robots.txt` zusätzlich am Domain-Root veröffentlicht werden. Suchmaschinensteuerung ist keine Zugriffssperre und garantiert keine Entfernung bestehender Suchtreffer.

## Fehlerbehebung

| Meldung                                                    | Ursache / Lösung                                                                        |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `Target already exists`                                    | `init` überschreibt nie; neues oder noch nicht vorhandenes Verzeichnis wählen           |
| `Run plugin mutations in a standalone customer repository` | Plugin-Befehl läuft in oder unter einem pnpm-Workspace; Kundenrepo separat auslagern    |
| `Plugin selection changed. Rebuild frontend and API.`      | Profil-Plugins weichen vom Build ab; `csp build` erneut ausführen                       |
| `Replace the example hotline before production`            | `--production` erkennt Beispielwerte; echte Hotline und URLs eintragen                  |
| `Profile already exists; migration never overwrites it`    | `migrate` ist additiv; vorhandenes Profil prüfen oder anderen `--config`-Pfad nutzen    |
| Port 5173 (oder `CSP_WEB_PORT`) belegt                     | `dev` nutzt `strictPort`; belegenden Prozess beenden oder anderen `CSP_WEB_PORT` setzen |
| `CSP_WEB_PORT must be between 1 and 65535`                 | `CSP_WEB_PORT` ist keine ganze Zahl von 1 bis 65535 (auch leer); Wert korrigieren       |
