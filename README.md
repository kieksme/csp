<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/readme-banner-dark.svg">
  <img src="assets/readme-banner-light.svg" alt="Customer Service Portal: Gemeinsame Produktbasis, viele eigenständige Kundeninstanzen" width="100%">
</picture>

# Customer Service Portal

[![Build-Status](https://github.com/kieksme/csp/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/kieksme/csp/actions/workflows/ci.yml?query=branch%3Amain)

Eine gemeinsame Produktbasis, viele eigenständige Kundeninstanzen. Neutrales React/PWA-Frontend, Fastify-API und versionierte npm-Plugins; TypeScript, pnpm und automatische Tests.

## Lokal starten

Voraussetzungen: Node **22.12+**, pnpm **12.8.1**.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm dev:api   # Terminal 1: synthetische Service-Desk-API auf :3001
pnpm dev       # Terminal 2: http://localhost:5173
```

Die Demo verwendet ausschließlich erfundene Personen, Kontakte und Alerts. `apps/northstar` zeigt eine zweite Marke mit weniger Plugins. Die Kunden-Vorlage unter `templates/customer` aktiviert Demo-Daten nur, wenn dies ausdrücklich konfiguriert wird.

```sh
pnpm check             # TypeScript, Unit-/Integrationstests, alle Builds
pnpm test:packages     # npm-Tarballs in frischer Instanz, externes Plugin add/remove
pnpm exec playwright install chromium
pnpm test:browser      # Desktop/Mobile, zwei Instanzen, Offline, Fehlerfälle
```

## Kundeninstanz erstellen

Nach der ersten npm-Veröffentlichung:

```sh
pnpm dlx @kieksme/csp-cli init mein-kundenportal
cd mein-kundenportal
cp .env.example .env
# Branding/Kontakt in portal.config.json, Provider in .env konfigurieren
pnpm install
pnpm build
pnpm start:api
```

Vor der Veröffentlichung: `pnpm build` und `node packages/cli/dist/index.js init <absoluter-neuer-pfad>`. Die entstandene Instanz benötigt dann lokale Tarballs/Overrides, wie sie `scripts/package-smoke.ts` prüft; die Namen sind noch nicht auf npm veröffentlicht.

Plugins lassen sich pro Kundenrepo installieren und entfernen:

```sh
pnpm dlx @kieksme/csp-cli plugin add @kieksme/csp-plugin-signl4
pnpm dlx @kieksme/csp-cli plugin add @kieksme/csp-plugin-kuma
pnpm dlx @kieksme/csp-cli plugin list
pnpm dlx @kieksme/csp-cli plugin remove @kieksme/csp-plugin-kuma
```

Nach einer Änderung Frontend und API neu bauen und deployen. Die CLI hält Paketabhängigkeiten, Lockfile und das Profil synchron; getrennte Browser-/Server-Imports entstehen im ignorierten .csp-Verzeichnis. SDK-Inkompatibilitäten, fehlende Plugin-Abhängigkeiten und fehlende Provider-Konfiguration führen zu klaren Fehlern.

## Deklaratives Kundenprofil und Deployment

Das Template enthält acht Basisdateien plus das nach der Installation erzeugte Lockfile. Name, Theme, Hotline, Plugin-Auswahl sowie Logo-, Icon- und Avatar-Verweise liegen in `portal.config.json`; Prozesse, Tickets und FAQ liegen in `content.json`. Die Anwendungseinstiege und Build-Konfiguration werden von Core/CLI bereitgestellt. Die [lokale FAQ-CMS-Referenz](docs/content.md#optionale-lokale-faq-redaktion-mit-payload) bietet einen optionalen Redaktionsworkflow mit einer eigenen PostgreSQL-Datenbank pro Portal und Export in diese Inhaltsdatei.

```sh
pnpm exec csp validate --config portal.config.json
pnpm exec csp inspect --config portal.config.json
pnpm exec csp dev --config portal.config.json
pnpm exec csp build --config portal.config.json
pnpm exec csp start --config portal.config.json
```

`--production` prüft produktive Beispielwerte. `csp migrate` ergänzt bestehende Kundenrepos ohne Überschreiben; kundenspezifische Codeanpassungen benötigen einen expliziten Verhaltensvergleich. Ein API-Neustart verändert kein gebautes Frontend.

Der kurze Kundenworkflow ruft den gemeinsamen [Build-Workflow](.github/workflows/customer-build.yml) auf. Der Workflow ist auf eine konkrete CSP-Commit-SHA fixiert. Er baut Frontend und API-Image als Artefakte; Pages ist ausdrücklich optional. Öffentliche Overrides werden als JSON übergeben; fehlende GitHub-Variablen werden nicht als leere Overrides eingetragen. Provider-Secrets bleiben ausschließlich im API-Hosting. Das API-Deployment ist separat einzurichten.

Details: [Template](templates/customer/README.md), [Konfiguration](docs/configuration.md), [Deployment](docs/deployment.md).

## Pakete

Alle Pakete verwenden das Präfix `@kieksme/csp-` und werden mit identischen Versionen bei npmjs und GitHub Packages veröffentlicht. Standardmäßig installieren die gezeigten Befehle von npmjs. Für GitHub Packages sind eine Scope-Zuordnung und Authentifizierung nötig; siehe [Contribute.md](Contribute.md#github-packages-zugriff-und-installation). Die Tabelle wird mit `pnpm sync:readme` aus den `package.json` der Pakete erzeugt.

<!-- packages:start -->

| Paket                                | Plugin-ID        | Aufgabe                                                                                                            |
| ------------------------------------ | ---------------- | ------------------------------------------------------------------------------------------------------------------ |
| `@kieksme/csp-sdk`                   |                  | Verträge, Schemas, Live-Cache, UI-Hooks und vCard für CSP-Plugins und Kundeninstanzen                              |
| `@kieksme/csp-core`                  |                  | Portal-Shell, öffentliche Konfiguration, PWA-Build und API-Host                                                    |
| `@kieksme/csp-cli`                   |                  | Kundeninstanz erstellen, bauen und Plugins verwalten                                                               |
| `@kieksme/csp-plugin-admin`          | `admin`          | Geschützte Admin-API mit OIDC-Anmeldung, Modulvertrag und Admin-Oberfläche                                         |
| `@kieksme/csp-plugin-admin-chats`    | `admin-chats`    | Optional: KI-Chats aufzeichnen, Admin-API und Gesprächsansicht                                                     |
| `@kieksme/csp-plugin-admin-realtime` | `admin-realtime` | Optional: WebSocket-Hub für Live-Updates im Admin-Portal                                                           |
| `@kieksme/csp-plugin-admin-tickets`  | `admin-tickets`  | Optional: Tickets aus Quellen wie SIGNL4 zählen, Admin-API und Abschnitt „Tickets“                                 |
| `@kieksme/csp-plugin-admin-topics`   | `admin-topics`   | Optional: trendende Themen der KI-Chats per Modellklassifikation                                                   |
| `@kieksme/csp-plugin-chat`           | `chat`           | Öffentlicher KI-Chat mit OpenAI, Azure OpenAI oder Ollama                                                          |
| `@kieksme/csp-plugin-contact`        | `contact`        | Öffentlicher Notfallkontakt (Hotline)                                                                              |
| `@kieksme/csp-plugin-content`        | `content`        | Prozesse, Ticketlinks und -vorlagen sowie FAQ                                                                      |
| `@kieksme/csp-plugin-datadog`        | `datadog`        | Cases, Monitorstatus, SLOs und Bereitschaften aus Datadog                                                          |
| `@kieksme/csp-plugin-kuma`           | `kuma`           | Öffentlicher Systemstatus aus Uptime Kuma, mit Admin-Teil                                                          |
| `@kieksme/csp-plugin-mcp`            | `mcp`            | MCP-Endpunkt /mcp für externe Agents, Werkzeuge kommen von den Plugins                                             |
| `@kieksme/csp-plugin-signl4`         | `signl4`         | Teamprofile, Avatare, Schichten, vCards und aktuelle Alerts aus SIGNL4                                             |
| `@kieksme/csp-plugin-slack`          | `slack`          | Support-Chat mit menschlicher Übernahme in Slack-Threads                                                           |
| `@kieksme/csp-plugin-swetrix`        | `swetrix`        | Anonyme Nutzungsanalyse mit Swetrix                                                                                |
| `@kieksme/csp-plugin-teams`          | `teams`          | Support-Chat mit Entra-Anmeldung und menschlicher Übernahme in Microsoft Teams                                     |
| `@kieksme/csp-plugin-telegram`       | `telegram`       | Support-Chat mit menschlicher Übernahme in Telegram-Themen                                                         |
| `@kieksme/csp-support`               |                  | Support-Chat-Laufzeit: Anmeldung, Konversationen, Speicher und menschliche Übernahme für Teams, Slack und Telegram |

<!-- packages:end -->

Vollständige Kontaktinformationen und Alert-Beschreibungen sind öffentlich. Provider-Schlüssel bleiben im API-Service. Der Chat liest statische Inhalte und die Live-Daten **seiner eigenen Instanz**, führt aber keine Aktionen aus. Die Plugins contact, signl4, kuma, content, chat und datadog stellen zusätzlich lesende [WebMCP](docs/webmcp.md)-Tools für Browser-Agenten bereit (Dienst und Schichten, Team, Alerts, Status, Hotline, FAQ, Ticketvorlagen, Datadog, Chat); standardmäßig an, mit `public.webmcp: false` abschaltbar. Gesprächsverläufe werden standardmäßig weder in einer Datenbank noch im Browser-Storage gespeichert; nur das optionale Modul `admin-chats` zeichnet KI-Chats auf (Aufbewahrung, Datenschutz: [Sicherheit und Daten](docs/security.md#datenschutz-der-chat-aufzeichnung)).

Projekt-Dokumentation: [Startseite und Übersicht](docs/Home.md), [Architektur](docs/architecture.md), [Installation](docs/installation.md), [Deployment](docs/deployment.md), [API](docs/api.md), [Dokumentation und Wiki](docs/wiki.md).

Weitere Dokumentation: [Plugin-SDK](docs/plugin-sdk.md), [Konfiguration](docs/configuration.md), [Betrieb und Releases](docs/operations.md). Umsetzung der Anforderungen aus [circle-zero #304](https://github.com/ThinkportRepo/circle-zero/issues/304). Das bestehende PoC bleibt unverändert.

Chat-Antworten verwenden die aktuelle Bereitschaftsperson in Ich-Form, mit Name und Kennzeichnung als digitaler Assistent. Ohne bestätigte Bereitschaft antwortet das Service-Team. Dienststatus wird nur für passende Monitore bestätigt; Ticketquellen werden als direkte Links angezeigt. Details: [Chat-Vertrag](docs/plugin-sdk.md#persönliche-chat-antworten).

Optional: [Teams-Support mit Entra-Anmeldung und menschlicher Chat-Übernahme](docs/teams-support.md), einschließlich lokaler Demo ohne Microsoft-Zugangsdaten. Außerdem [Slack-Support mit Channel-Threads und menschlicher Übernahme](docs/slack-support.md). Für Acme sind echte Slack-Abnahmen vom 11./12.10.2026 dokumentiert; andere Kundeninstanzen und spätere Images benötigen eine eigene Abnahme ([Infrastrukturstand](docs/infrastructure.md)).

Telegram-Support ist als separates `@kieksme/csp-plugin-telegram` mit Themen, Übernahme und anonymen Besuchersitzungen verfügbar. [Einrichtung](docs/telegram-support.md); reale Verbindung noch ungetestet.

### Datadog

Das optionale `@kieksme/csp-plugin-datadog` zeigt Cases, Monitorstatus, SLOs und Bereitschaften. Es enthält eine lokale und statische Demo ohne Provider-Zugriff. [Einrichtung, Konfiguration und API](docs/datadog.md). Die Live-Anbindung ist noch ungetestet.

Optional [Swetrix analytics](docs/analytics.md) tracks anonymous portal interactions and support funnels through a dedicated CSP plugin.

Externe AI Agents können über die optionale [MCP-Schnittstelle](docs/mcp.md) auf öffentliche Backend-Daten zugreifen. Die [Nutzeranleitung](docs/mcp-client.md) beschreibt Verbindung und Verwendung.

Alle Portal-Builds enthalten standardmäßig `noindex, nofollow`, eine sperrende `robots.txt` und eine `_headers`-Vorlage. Bei Unterpfad-Hosting muss `robots.txt` zusätzlich am Domain-Root veröffentlicht werden. Suchmaschinensteuerung ist keine Zugriffssperre und garantiert keine Entfernung bestehender Suchtreffer.

## Lizenz

CSP steht unter der [GNU General Public License v3.0](LICENSE) (`GPL-3.0-only`). Die veröffentlichten `@kieksme/csp-*`-Pakete tragen dieselbe Lizenz.
