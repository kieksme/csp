# Plugins und CLI

## Mitgelieferte Plugins

| Paket                                | ID               | Funktionen                                                                                            | Produktionskonfiguration                                                                         |
| ------------------------------------ | ---------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `@kieksme/csp-plugin-contact`        | `contact`        | Notfall-Hotline und Kontakt-Wissensquelle                                                             | `CSP_CONTACT_PHONE`                                                                              |
| `@kieksme/csp-plugin-signl4`         | `signl4`         | Teamprofile, Bilder, vCards, Schichten und Alerts                                                     | API-Key und Team-ID                                                                              |
| `@kieksme/csp-plugin-kuma`           | `kuma`           | Monitorstatus und Vorfall der veröffentlichten Statusseite; mit `admin` Statusmonitor im Admin-Portal | URL und Statusseiten-Slug; optional `CSP_ADMIN_STATUS_INTERVAL_SECONDS`                          |
| `@kieksme/csp-plugin-content`        | `content`        | Prozesse, Ticketlinks/-vorlagen, FAQ und Chat-Quellen                                                 | `CSP_CONTENT_PATH`                                                                               |
| `@kieksme/csp-plugin-chat`           | `chat`           | Gestreamte Antworten aus statischen und Live-Quellen                                                  | Provider, Modell und gegebenenfalls API-Key                                                      |
| `@kieksme/csp-plugin-admin`          | `admin`          | Geschützte Admin-API unter `/admin/api/v1` mit OIDC-Anmeldung                                         | `CSP_ADMIN_OIDC_*`, Berechtigungsregel                                                           |
| `@kieksme/csp-plugin-admin-chats`    | `admin-chats`    | KI-Chats aufzeichnen, schreibgeschützt unter `/admin/api/v1/chats`                                    | `CSP_ADMIN_DATABASE_URL`, `CSP_ADMIN_CHATS_*` (optional)                                         |
| `@kieksme/csp-plugin-admin-tickets`  | `admin-tickets`  | Tickets aus optionalen Quellen zählen, schreibgeschützt unter `/admin/api/v1/tickets`                 | `CSP_ADMIN_DATABASE_URL`, `CSP_ADMIN_TICKETS_RETENTION_DAYS` (optional)                          |
| `@kieksme/csp-plugin-admin-topics`   | `admin-topics`   | Trendende Themen der KI-Chats per Modellklassifikation, unter `/admin/api/v1/topics`                  | `CSP_ADMIN_DATABASE_URL`, `CSP_ADMIN_TOPICS_DAILY_TOKEN_BUDGET`, `CSP_ADMIN_TOPICS_*` (optional) |
| `@kieksme/csp-plugin-admin-realtime` | `admin-realtime` | WebSocket-Hub für Live-Updates unter `/admin/ws` (optional, nach `admin`)                             | optional `CSP_ADMIN_WS_*`                                                                        |

Die Hotline-Karte des Kontakt-Plugins hebt die vollständige Telefonnummer in
ihrem konfigurierten Anzeigeformat mit größerer Schrift und einem Telefonsymbol
hervor. Auf schmalen Displays kann die Nummer umbrechen. Der Link „Jetzt
anrufen“ öffnet die Telefon-App mit der konfigurierten Nummer.

Die Plugins `contact`, `signl4`, `kuma`, `content`, `chat` und `datadog` stellen zusätzlich WebMCP-Tools für Browser-Agenten bereit: `signl4_*` (Dienst, Schichtplan, Team, vCard, Alerts), `kuma_get_status`, `contact_get_hotline`, `content_*` (FAQ, Prozesse, Ticketvorlagen), `datadog_*` (Bereitschaft, Monitore, SLOs, Cases) und `chat_ask`; die Teams-, Slack- und Telegram-Plugins sowie `swetrix` stellen keine Tools bereit. Die Liste mit Parametern steht unter [WebMCP](webmcp.md). Mit dem Hinzufügen oder Entfernen eines Plugins ändern sich die Tools automatisch; `public.webmcp: false` schaltet sie ab.

`apps/demo` registriert alle Plugins einschließlich `admin` (Admin-Oberfläche unter `/admin`, nur im Demo-Modus mit `CSP_DEMO=true`) `admin-chats`, `admin-tickets` und `admin-topics`. `apps/northstar` und `templates/customer` registrieren Kontakt, Inhalte und Chat. Teams, Slack und Telegram benötigen `chat`; `admin-chats` benötigt `chat` (und lädt nach `admin`, wenn es installiert ist); `admin-tickets` benötigt `admin`; `admin-topics` hat nur weiche Abhängigkeiten (`admin`, `admin-chats`, `chat`); die übrigen mitgelieferten Plugins, auch `admin`, haben keine verpflichtenden Plugin-Abhängigkeiten; der Chat verwendet die Wissensquellen der tatsächlich installierten Plugins.

## Art, Fähigkeiten und Außenkommunikation

Jedes Plugin deklariert im Manifest (`cspPlugin` der package.json) drei Pflichtfelder. Die CLI lehnt Plugins ohne gültige Angaben ab ([Plugin-SDK](plugin-sdk.md#manifest)).

- `kind`: Rolle im Produkt. `connector` liest Daten aus einem Fremdsystem, `content` liefert Inhalte der Instanz, `channel` ist ein Support-Transport mit menschlicher Übernahme, `assistant` beantwortet Fragen per KI, `admin` ist der Rahmen des Operations-Portals, `admin-module` erweitert ihn, `analytics` misst Nutzung.
- `provides`: Fähigkeiten, die das Plugin der Instanz bereitstellt.
- `egress`: ausgehender Verkehr. `none` spricht mit keinem Fremdsystem, `operator` nur mit Zielen, die der Betreiber konfiguriert (diese können intern sein, das Ziel ist zu prüfen), `external` spricht konstruktionsbedingt mit einem Drittanbieter-Dienst.

<!-- plugins:start -->

| Plugin           | Art            | Fähigkeiten                               | Außenkommunikation |
| ---------------- | -------------- | ----------------------------------------- | ------------------ |
| `admin`          | `admin`        | `admin-host`                              | Ziel vom Betreiber |
| `admin-chats`    | `admin-module` | `admin-module`                            | keine              |
| `admin-realtime` | `admin-module` | `admin-module`, `admin-transport`         | keine              |
| `admin-tickets`  | `admin-module` | `admin-module`, `ticket-registry`         | keine              |
| `admin-topics`   | `admin-module` | `admin-module`                            | Ziel vom Betreiber |
| `chat`           | `assistant`    | `chat-engine`                             | Ziel vom Betreiber |
| `contact`        | `content`      | `hotline`                                 | keine              |
| `content`        | `content`      | `faq`, `processes`, `ticket-links`        | keine              |
| `datadog`        | `connector`    | `duty`, `team`, `status`, `cases`         | externer Dienst    |
| `kuma`           | `connector`    | `status`                                  | Ziel vom Betreiber |
| `mcp`            | `assistant`    | `mcp-server`, `mcp-tools`                 | keine              |
| `signl4`         | `connector`    | `duty`, `team`, `alerts`, `ticket-source` | externer Dienst    |
| `slack`          | `channel`      | `support-transport`                       | externer Dienst    |
| `swetrix`        | `analytics`    | `analytics`                               | externer Dienst    |
| `teams`          | `channel`      | `support-transport`                       | externer Dienst    |
| `telegram`       | `channel`      | `support-transport`                       | externer Dienst    |

<!-- plugins:end -->

`csp validate --offline` prüft die Plugin-Auswahl eines Profils gegen `egress`: Ein Plugin mit `external` lässt die Prüfung scheitern, Plugins mit `operator` erscheinen als „Prüfen“ (das konfigurierte Ziel muss intern sein). Die Prüfung bewertet nur die Manifeste, nicht die tatsächlich konfigurierten Adressen. Sie ersetzt keine Netzwerkrichtlinie am Betriebsort.

## CLI verwenden

Im eigenständigen Kundenrepo:

```sh
pnpm dlx @kieksme/csp-cli plugin list
pnpm dlx @kieksme/csp-cli plugin add @kieksme/csp-plugin-signl4
pnpm dlx @kieksme/csp-cli plugin add @kieksme/csp-plugin-kuma
pnpm dlx @kieksme/csp-cli plugin remove @kieksme/csp-plugin-kuma
pnpm dlx @kieksme/csp-cli build-admin
```

`add` akzeptiert auch eine Paketversion, beispielsweise `@kieksme/csp-plugin-kuma@<version>`; `<version>` durch die verwendete Release-Version ersetzen. Für `remove` den Paketnamen ohne Versionsangabe verwenden. Alle Pakete der Produktfamilie sollten auf demselben Release-Stand bleiben.

Im Terminal gibt `plugin` eine farbige, formatierte Liste aus; ohne Terminal (Pipe, Skript, CI) bleibt es bei einem Paketnamen pro Zeile. `build-admin` baut die Admin-SPA der Instanz (Plugin `admin`) mit den Admin-Teilen der installierten Plugins nach `dist-api/admin/`; `csp build` ruft diesen Schritt bei installiertem `admin` mit auf. `pnpm dlx @kieksme/csp-cli --help` zeigt alle Befehle; `NO_COLOR=1` schaltet Farben ab.

Die CLI führt `pnpm add --save-exact` beziehungsweise `pnpm remove` aus, überprüft Plugin-Metadaten und erzeugt `portal.plugins.json`, `portal.browser.ts` und `portal.server.ts`. Paketdatei, Lockfile und Registrierungen bleiben synchron. Fehlgeschlagene Änderungen stellen gesicherte Dateien wieder her und versuchen, den vorherigen Dependency-Baum zu installieren.

Vor dem Hinzufügen muss das Paket `cspPlugin`-Metadaten und Browser-/Server-Exporte bereitstellen. IDs, SDK-Kompatibilität, `requires` und `optionalRequires` werden geprüft; ein optionales Feld `cspPlugin.admin` muss `"./admin"` lauten und im Paket exportiert sein. Entfernen wird abgelehnt, wenn ein verbleibendes Plugin von der entfernten ID abhängt.

## Nach einer Plugin-Änderung

Provider-Variablen am API-Host ergänzen oder entfernen, Frontend und API neu bauen und deployen. Ein bloßes Installieren des Pakets aktiviert weder seine Oberfläche noch seine Routen; die Registrierung muss mit aktualisiert werden. Generierte TypeScript-Registrierungen deshalb über die CLI pflegen.

Plugin-Mutationen sind in einem übergeordneten pnpm-Workspace nicht erlaubt. Eine `pnpm-workspace.yaml` mit reinen pnpm-Einstellungen ist in einem eigenständigen Kundenrepo zulässig; eine eigene Workspace-Paketliste wird abgelehnt.

Weiter: [Plugin-SDK](plugin-sdk.md), [Konfiguration](configuration.md), [API](api.md).

## Admin

`@kieksme/csp-plugin-admin` stellt eine OIDC-geschützte JSON-API unter `/admin/api/v1`, einen Modulvertrag für Admin-Erweiterungen (serverseitig und im Browser als `AdminBrowserPlugin`), optionalen PostgreSQL-Zugriff für Module (`CSP_ADMIN_DATABASE_URL`) und eine Admin-Oberfläche (SPA) unter `/admin` bereit. Es ist in `apps/demo` registriert, in `apps/northstar` und der Kunden-Vorlage nicht; Es hat keine verpflichtenden Plugin-Abhängigkeiten, andere Plugins können es über `requires` oder `optionalRequires` voraussetzen. Admin-Teile werden pro Instanz in die SPA gebaut: Pakete `csp-plugin-admin-*` über `./browser` (fehlen deshalb in `portal.browser.ts`), bestehende Plugins mit `cspPlugin.admin` über `./admin`. Der Build läuft mit `csp build` (bei installiertem `admin`) oder einzeln mit `csp build-admin`, Ausgabe `dist-api/admin/`. [Einrichtung, Konfiguration und Modulvertrag](admin.md).

## Admin-Chats

`@kieksme/csp-plugin-admin-chats` benötigt `chat` (harte Abhängigkeit) und lädt nach `admin` (`optionalRequires`). Es zeichnet jede KI-Anfrage von `POST /api/v1/chat` über `ctx.chat.observe` auf und liefert sie schreibgeschützt als Admin-Modul `chats` (`/admin/api/v1/chats`). Ohne `admin` bleibt es ohne Wirkung, ohne Datenbank antworten die Routen mit 503, im Demo-Modus zeigt es synthetische Daten. Es liefert die Chats-Ansicht unter `/admin/chats` (Polling-Takt `CSP_ADMIN_CHATS_POLL_SECONDS`) und ist in `apps/demo` registriert, nicht in `apps/northstar` und der Kunden-Vorlage. Chat-Inhalt ist personenbezogene Daten: Aufbewahrung (`CSP_ADMIN_CHATS_RETENTION_DAYS`, Standard 30 Tage) und `CSP_ADMIN_CHATS_STORE_CONTENT` in [Sicherheit und Daten](security.md#datenschutz-der-chat-aufzeichnung). [Aktivierung, Routen und Tabellen](admin.md#modul-chats).

## Admin-Tickets

`@kieksme/csp-plugin-admin-tickets` benötigt `admin` (harte Abhängigkeit). Es zählt Tickets aus beliebig vielen optionalen Quellen, speichert sie dedupliziert (nach Entstehungszeit der Quelle) und liefert sie schreibgeschützt als Admin-Modul `tickets` (`/admin/api/v1/tickets`) samt Abschnitt „Tickets“ in der Admin-Oberfläche. Quellen melden andere Plugins über `ctx.capabilities.get('ticket-registry')?.registerProvider(…)` an (`TicketProvider`, [Plugin-SDK](plugin-sdk.md#ticket-quellen-ticketprovider-und-die-fähigkeit-ticket-registry)); `@kieksme/csp-plugin-signl4` tut das mit `optionalRequires: ['admin-tickets']`, nur lesend und nur, wenn `admin-tickets` installiert ist. Ohne Datenbank antworten die Routen mit 503, im Demo-Modus zeigt es synthetische Tickets. Der `./browser`-Export ist der Admin-Teil (das Paket fehlt deshalb in `portal.browser.ts`); es ist in `apps/demo` registriert, nicht in `apps/northstar` und der Kunden-Vorlage. Ticket-Titel können personenbezogene Daten tragen: Aufbewahrung (`CSP_ADMIN_TICKETS_RETENTION_DAYS`, Standard 30 Tage) in [Sicherheit und Daten](security.md#datenschutz-der-ticket-erfassung). Support-Übergaben als Quelle sind ein Folgeauftrag. [Aktivierung, Routen und Tabelle](admin.md#modul-tickets).

## Admin-Topics

`@kieksme/csp-plugin-admin-topics` (ID `admin-topics`) hat keine harten Abhängigkeiten und lädt nach `admin`, `admin-chats` und `chat`, soweit installiert (`optionalRequires`). Es ordnet abgeschlossene KI-Chats per Modell (`ChatEngine.complete` des Chat-Plugins) einem stabilen Themenstamm zu und liefert den Trend schreibgeschützt als Admin-Modul `topics` (`/admin/api/v1/topics/trending` und `/status`). Die Gespräche liest es über die Lese-Schnittstelle, die `admin-chats` per `ctx.admin.provideService('chats', …)` anbietet; es importiert `admin-chats` nicht. Ohne `admin` bleibt es ohne Wirkung, ohne Datenbank antworten die Routen mit 503, ohne Modellzugriff, Tagesbudget oder `admin-chats` mit Text bleibt die Funktion aus und `status` nennt den Grund; im Demo-Modus zeigt es synthetische Daten ohne Netzwerkzugriff. Es hat keine Browser-Oberfläche und ist in `apps/demo` registriert, nicht in `apps/northstar` und der Kunden-Vorlage. Chat-Inhalt geht maskiert an den Modellanbieter: [Sicherheit und Daten](security.md#datenschutz-der-themenklassifikation), [Modul Topics](admin.md#modul-topics).

`@kieksme/csp-plugin-kuma` (ID `kuma`) hat zusätzlich einen Admin-Teil im selben Paket (`cspPlugin.admin: "./admin"`, `optionalRequires: ['admin']`): Mit `admin` registriert es das Modul `kuma` (`GET /admin/api/v1/kuma/status`), das Thema `kuma.status` und einen Poller, und die Admin-Oberfläche zeigt den Abschnitt „Status“ live (mit `admin-realtime`) oder per Abfrage. Ohne `admin` ändert sich nichts. Aktivierung gemeinsam mit `admin`; die Variable `CSP_ADMIN_STATUS_INTERVAL_SECONDS` ist nur dann wirksam. [Admin-Teil von Kuma](admin.md#admin-teil-von-kuma).

Das Statusband von `@kieksme/csp-plugin-kuma` zeigt je Monitor einen Verlauf der letzten 90 Tage (`Monitor.days`, [API](api.md)). Das Plugin leitet ihn aus den Heartbeats der öffentlichen Statusseite ab, es gibt keine neue Quelle, kein neues Secret und keine neue Konfiguration. Tagesregel: Tagesgrenze ist 00:00 UTC (Kuma liefert Heartbeat-Zeiten in UTC); es zählen Heartbeats mit Status down, up und maintenance, `pending` und unbekannte Codes werden ignoriert. Ohne zählenden Heartbeat ist der Tag `nodata` (neutraler Balken). Ohne Down-Heartbeat ist er `ok`, Wartung gilt als nicht gestört. Machen Down-Heartbeats weniger als 50 % der zählenden Heartbeats des Tages aus, ist er `partial` (Teilstörung), sonst `outage` (Ausfall). Die Antwort enthält immer 90 Tage. Im Live-Betrieb liefert Kuma nur die jüngsten Heartbeats; das Band ist deshalb meist überwiegend neutral. Die Uptime-Angabe unter dem Band ist weiterhin der 24-Stunden-Wert von Kuma, es wird nichts über 90 Tage berechnet. Der Demo-Modus zeigt einen vollständigen, deterministischen Verlauf. Eine eigene Aufzeichnung der Tageswerte ist einem späteren Ticket vorbehalten. Chat-Wissensquelle und WebMCP-Tool `kuma_get_status` enthalten `days` nicht, die Route `GET /api/v1/status` schon.

Zusätzlich zeigt das Portal je Monitor mit `Monitor.hours` einen Streifen mit 24 Stundensegmenten (UTC, ältester zuerst) unter dem 90-Tage-Band; Zustände `up`, `down`, `maintenance` und `unknown` sind farblich und durch die Segmenthöhe unterscheidbar, der `aria-label` des Bands nennt sie als Text. An jedem Segment beider Bänder erscheint ein eigener Tooltip (`role="tooltip"`) mit Monitorname, Zeitpunkt (UTC) und Status samt Farbmarker; Auslöser sind Hover, Tastaturfokus (die Segmente sind per Tab erreichbar und über `aria-describedby` verknüpft) und Antippen, Escape oder Tippen außerhalb schließt ihn. Das native `title` entfällt. Nur der Demo-Modus liefert `hours` (Ausfallstunde beim Kundenportal, Wartungsfenster bei Cloud-Infrastruktur); eine echte Kuma-Anbindung liefert es noch nicht, dort fehlt der Streifen. Chat-Wissensquelle und `kuma_get_status` lassen `hours` wie `days` weg.

`@kieksme/csp-plugin-admin-realtime` (ID `admin-realtime`) ist optional und lädt nach `admin` (`optionalRequires`); ohne `admin` richtet es nichts ein. Es ergänzt `GET /admin/ws` (WebSocket) und lässt `ctx.admin.publish` Ereignisse an angemeldete Admin-Clients verteilen. Es ist in `apps/demo`, `apps/northstar` und der Kunden-Vorlage nicht registriert und erzeugt keine sichtbaren Texte. [Protokoll, Close-Codes und Betriebsgrenzen](admin.md#echtzeit-updates-adminws).

## Teams-Support

`@kieksme/csp-plugin-teams` benötigt `chat`, registriert Gesprächs- und Bot-Routen bei Aktivierung und hat keine eigene Browser-Sektion. Die Chat-UI nutzt `chatSupport` im Profil. [Einrichtung und Demo](teams-support.md).

## Slack-Support

`@kieksme/csp-plugin-slack` benötigt `chat`, hat keine eigene Browser-Sektion und nutzt dieselben authentifizierten Gesprächsrouten wie Teams. Zusätzlich registriert es signierte Slack-Events und Button-Aktionen. `chatSupport.mode: "slack"` aktiviert die gemeinsame Support-UI; pro Instanz ist genau ein Supporttransport zulässig. [Installation, Manifest, Berechtigungen und Demo](slack-support.md).

## Telegram-Support

`@kieksme/csp-plugin-telegram` benötigt `chat` und nutzt die gemeinsame Support-UI ohne zusätzliche Browser-Sektion. `chatSupport.mode: "telegram"` wählt diesen Transport; anonyme Besuchersitzungen und Entra sind verfügbar. Ein Thema je Gespräch in einer Forum-Supergruppe, Secret-geschützte Webhooks, dauerhafte Inbox und aktuelle Mitgliedschaftsprüfung. [Einrichtung und Architektur](telegram-support.md).

## Datadog

`@kieksme/csp-plugin-datadog` zeigt Cases, Monitorstatus, SLOs und On-Call-Schichten. Es hat keine verpflichtenden Plugin-Abhängigkeiten und liefert eigene Wissensquellen sowie synthetische Browser-Daten. [Einrichtung und API](datadog.md).

## Swetrix

`@kieksme/csp-plugin-swetrix` adds anonymous browser analytics with no visible portal section. Configure the public project ID, HTTPS ingestion endpoint and variant through `analytics.swetrix`. See [Swetrix analytics](analytics.md) for events, funnels and privacy defaults. Browser plugins can provide an optional `integration` component for invisible integrations; Core mounts it with `BrowserContext` and React runs its cleanup when unmounted.
