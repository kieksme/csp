# Architektur und Repository

## Instanzen und Datenfluss

Jede Kundeninstanz besitzt Branding, Inhalte, Plugin-Registrierung und Lockfile. Die Anwendung importiert Core, SDK und Plugins als npm-Pakete. Plugins werden beim Build eingebunden; im Browser findet kein dynamischer Download von Plugin-Code statt. Admin-Teile von Plugins gehen nicht in dieses öffentliche Bundle: `csp build-admin` (von `csp build` bei installiertem Plugin `admin` aufgerufen) baut sie mit der Admin-SPA nach `dist-api/admin/`, die der API-Host unter `/admin` ausliefert; `pnpm test:bundle` sichert die Trennung ([Admin-Plugin](admin.md#bundle-trennung)).

```mermaid
flowchart LR
  Customer[Kundenrepo: Konfiguration und Plugins] --> Build[Vite-Build]
  Build --> Static[Statisches Frontend und PWA]
  Static --> Browser[Browser]
  Browser --> API[Fastify-API der Kundeninstanz]
  API --> SIGNL4[SIGNL4]
  API --> Kuma[Uptime Kuma]
  API --> AI[OpenAI / Azure OpenAI / Ollama]
  Content[content.json] --> Build
  Content --> API
  Customer --> AdminBuild[csp build-admin: Admin-SPA mit Modulen]
  AdminBuild --> AdminSpa[dist-api/admin, vom API-Host ausgeliefert]
```

Der Browser enthält ausschließlich die öffentliche Konfiguration aus `publicConfig`. Core registriert außerdem die Tools der installierten Plugins über WebMCP (`packages/core/src/webmcp.ts`, Hilfen im SDK), sofern der Browser die Schnittstelle bietet und `public.webmcp` nicht `false` ist; die Tools rufen dieselben öffentlichen `/api/v1`-Routen wie die Oberfläche, die API bleibt unverändert ([WebMCP](webmcp.md)). Die API validiert die Konfiguration aller Server-Plugins vor ihrer Registrierung. Pro API-Prozess teilen sich Plugins einen `LiveCache` und eine Wissensquellen-Map für den Chat.

## Repository-Struktur

| Pfad                 | Verantwortung                                                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `packages/sdk`       | TypeScript-Verträge, Zod-Inhaltsschema, Plugin-Prüfung, Live-Cache, Browser-Hooks und vCards                                   |
| `packages/core`      | React-Shell und Styles, öffentliche Konfiguration, Vite/PWA-Build und Fastify-Host                                             |
| `packages/cli`       | Profil validieren, Kundenrepo initialisieren, entwickeln, bauen/starten und Plugins verwalten                                  |
| `packages/plugin-*`  | Kontakt, SIGNL4, Kuma, Inhalte, Chat, Admin-API und -Oberfläche, Admin-Chats sowie Teams-/Slack-Support als unabhängige Pakete |
| `apps/demo`          | Vollständige synthetische Demo mit allen Plugins einschließlich Admin                                                          |
| `apps/northstar`     | Zweite Marke mit Kontakt, Inhalten und Chat                                                                                    |
| `templates/customer` | Deklaratives Kundenprofil, Inhalte und kurzer Aufruf des gemeinsamen Workflows                                                 |
| `scripts`            | Versions-/Paketprüfung, Vorlagensynchronisation, Paket-Smoke-Test und Wiki-Abgleich                                            |
| `tests`              | Unit-/Integrationstests; `tests/browser` enthält Playwright-Fälle                                                              |
| `docs`               | Quellen für die Projekt- und Wiki-Dokumentation                                                                                |
| `.github/workflows`  | CI, Release Please/npm-Veröffentlichung und Wiki-Spiegelung                                                                    |

`scripts/sync-template.mjs` übernimmt die Kunden-Vorlage beim CLI-Build und ersetzt Workspace-Abhängigkeiten durch die aktuellen Paketversionen. Die generierte Kopie unter `packages/cli/template` wird nicht manuell bearbeitet.

## Paketfamilie

Die zwanzig öffentlichen Pakete heißen `@kieksme/csp-sdk`, `@kieksme/csp-core`, `@kieksme/csp-support`, `@kieksme/csp-cli` und `@kieksme/csp-plugin-{contact,signl4,kuma,content,chat,mcp,teams,slack,telegram,datadog,swetrix,admin,admin-chats,admin-tickets,admin-topics,admin-realtime}`. Das Plugin `admin` ergänzt die API um einen geschützten Bereich `/admin/api/v1` und eine vorgebaute Admin-SPA unter `/admin`, die der API-Prozess ausliefert ([Admin-Plugin](admin.md)); das optionale Plugin `admin-realtime` ergänzt darin einen WebSocket-Hub für Live-Updates unter `/admin/ws`. Das Plugin `admin-chats` ist das erste Admin-Modul: es beobachtet den KI-Chat (`ChatEngine.observe`), speichert Anfragen in der Admin-Datenbank und liefert sie schreibgeschützt unter `/admin/api/v1/chats` sowie in der getrennt gebauten Gesprächsansicht `/admin/chats` ([Modul Chats](admin.md#modul-chats)). Das Plugin `admin-tickets` zählt Tickets aus optionalen Quellen: andere Plugins melden über `ServerContext.tickets` einen `TicketProvider` an, ein Poller ruft sie ab, speichert die Tickets dedupliziert in der Admin-Datenbank und liefert sie schreibgeschützt unter `/admin/api/v1/tickets` ([Modul Tickets](admin.md#modul-tickets)). Das Plugin `admin-topics` liest dessen Gespräche über eine schmale Lese-Schnittstelle (`ctx.admin.service('chats')`), ordnet sie per Modell (`ChatEngine.complete`) Themen zu und liefert den Trend unter `/admin/api/v1/topics` ([Modul Topics](admin.md#modul-topics)). Alle erhalten dieselbe Release-Version. Private Apps und Kunden-Vorlage werden ebenfalls versioniert, aber nicht auf npm veröffentlicht.

Die Core-API trennt Exporte für `./browser`, `./server`, `./config`, `./profile`, `./build`, sowie `./tracing` / `./tracing-node` für OpenTelemetry (OTLP an den Collector). Die Support-Chat-Laufzeit liegt im eigenen Paket `@kieksme/csp-support` (Bibliothek, kein Plugin); Teams, Slack und Telegram hängen davon ab, der Kern nicht. Plugins haben getrennte Browser- und Server-Exporte. SDK-Kompatibilität und Plugin-Abhängigkeiten werden zur Laufzeit überprüft. Kundenupdates erfolgen über Paketversionen und Lockfile mit anschließendem Build und Deployment.

## Cache und Offline-Verhalten

Provider-Daten werden je Prozess 30 Sekunden im Speicher gehalten. Gleichzeitige Abfragen desselben Cache-Schlüssels werden gebündelt. Bei Fehlern bleibt der letzte Erfolg als `stale: true` verfügbar; ohne erfolgreichen Vorwert ist `data: null`. Fehlversuche werden ebenfalls für die Cache-TTL gebremst.

Das Frontend pollt standardmäßig alle 60 Sekunden. Schichtgrenzen werden lokal alle 15 Sekunden neu bewertet. Die PWA lädt nach einem ersten erfolgreichen Besuch statische Hilfe und Assets auch offline. API- und Chat-Antworten werden nicht im Service Worker gespeichert; externe Bilder benötigen weiterhin Netzwerkzugriff.

Weiter: [Plugins](plugins.md), [API](api.md), [Betrieb](operations.md).

Die optionalen Teams- und Slack-Plugins verwenden die gemeinsame serverseitige Gesprächslogik in `@kieksme/csp-support`: PostgreSQL-Persistenz, Entra-Zugriffsschutz und menschliche Übernahme. Pro Instanz ist genau ein Supporttransport zulässig. Frontend und Runtime aktivieren diese Funktion explizit. Details: [Teams-Support](teams-support.md) und [Slack-Support](slack-support.md).

## Infrastruktur der eingerichteten Instanzen

Die [Infrastrukturübersicht](infrastructure.md) dokumentiert Hosting, Netzgrenzen, Releasewege und den belegten Live-Stand. Details: [Coolify](infrastructure-coolify.md), [Thinkport und Teams](infrastructure-thinkport.md), [Lieferkette und Wiederherstellung](infrastructure-operations.md).
