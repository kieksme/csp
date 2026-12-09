# Acme und NetCom BW auf Coolify

Stand und Instanzinventar: [Infrastrukturübersicht](infrastructure.md). Die APIs laufen als getrennte Anwendungen auf einem gemeinsamen VPS. Der Coolify-Server ist ein eigener Verwaltungsdienst; seine Oberfläche und Zugangsdaten gehören nicht zum öffentlichen Portal.

## Architektur

```mermaid
flowchart LR
  User["Browser"] --> Frontend["Statisches Kundenfrontend"]
  User --> DNS["HTTPS-API-Origin / DNS"]
  subgraph VPS["Gemeinsamer VPS: APIs und interne Datenbank"]
    Proxy["Coolify Reverse-Proxy / TLS"]
    Acme["Acme Fastify API: Port 3001"]
    Netcom["NetCom BW Fastify API: Port 3001"]
    PG[("Acme PostgreSQL: nur intern")]
    Acme <--> PG
    Manager["Coolify: Konfiguration und Rollouts"]
    Proxy --> Acme
    Proxy --> Netcom
    Manager -. "betreibt getrennte Anwendungen" .-> Acme
    Manager -.-> Netcom
  end
  DNS --> Proxy
  Frontend -. "API-Aufrufe durch den Browser" .-> DNS
  Registry["Private GHCR-Images"] --> Manager
  Acme --> External["SIGNL4 / Kuma / konfigurierter KI-Provider"]
  Netcom --> External
  Acme <--> Slack["Privater Slack-Support-Channel"]
```

Der interne Port darf in beiden Containern gleich sein; der Proxy entscheidet anhand des Hostnamens. Die Kunden teilen Host-Ressourcen, aber nicht automatisch Konfiguration, Inhalte oder API-Schlüssel. Ein Host-Ausfall kann beide Instanzen und Acmes Datenhaltung treffen. Acme verwendet signierte anonyme Besuchersitzungen ohne Entra-Login; Slack ist der tatsächliche Supporttransport. PostgreSQL läuft auf vorhandener Server-Infrastruktur ohne öffentlichen Datenbankport. Eine zusätzliche Azure-Datenbank ist dafür nicht erforderlich.

## Belegter Stand am 8. Dezember 2026

Coolify ordnet Acme, NetCom BW und `csp-acme-support-db` demselben aktuellen VPS zu; der frühere Standort auf nze-two aus den Oktober-Abnahmen ist kein aktueller Hostingnachweis. Hostkennungen und Zugangsdaten bleiben im geschützten Betriebsinventar.

| Komponente                | Frisch gelesener Nachweis                                                                                                                                                                                                        | Grenze                                                                                                                                                         |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Acme API                  | `running:healthy`; externes `/health` HTTP 200, Plugins einschließlich `slack`                                                                                                                                                   | Keine erneute fachliche Slack-Abnahme                                                                                                                          |
| Acme laufendes Image      | `ghcr.io/kieksme/csp-acme-api:c6d1ecc27938e38b370245b86a397e454c95e4e5`; zugehöriger [Kundencommit](https://github.com/kieksme/csp-acme/blob/c6d1ecc27938e38b370245b86a397e454c95e4e5/package.json) deklariert CSP 0.14.0        | Docker bestätigt den Tag und Image-ID `sha256:207b2b246489da67c8a689a373cf611f7b08b704f9422fc4e51a39e655577c27` (Config-Digest, kein Registry-Manifest-Digest) |
| NetCom BW API             | `running:healthy`; externes `/health` HTTP 200, ohne Supportplugin                                                                                                                                                               | Prozessbereitschaft, kein fachlicher Providertest                                                                                                              |
| NetCom BW laufendes Image | `ghcr.io/kieksme/csp-netcombw-api:6467e18ba5b6a0ab296bb2b396097bdd0077d3bb`; zugehöriger [Kundencommit](https://github.com/kieksme/csp-netcombw/blob/6467e18ba5b6a0ab296bb2b396097bdd0077d3bb/package.json) deklariert CSP 0.7.0 | Docker bestätigt den Tag und Image-ID `sha256:f34b073ce35d4d6705effb76b39a9c089878a2b2938a968e81e2620deaee247c` (Config-Digest, kein Registry-Manifest-Digest) |
| Acme PostgreSQL           | `running:healthy`, PostgreSQL 18 Alpine, 384 MiB Limit, `is_public=false`, keine Portfreigabe                                                                                                                                    | Persistenz bestätigt keinen getesteten Backup-/Restorebetrieb                                                                                                  |

Die [Slack-Abnahmen vom 11./12.10.2026](https://github.com/kieksme/csp-acme/blob/8df57ffa51bceba01855e0bf12697d47e74335bd/docs/slack-support.md) bleiben historische Nachweise für die jeweils genannten Versionen. Der Kunden-Hauptbranch mit CSP 0.15.1 und das aktuelle Produktrelease sind eigene Stände; Frontend-Artefakt, API-Image und vollständige Live-Abnahme getrennt prüfen. Telegram ist in der aktuellen Acme-API nicht registriert.

## Build und Rollout

1. Kundenrepo aktualisiert CSP-Pakete und Lockfile; CI validiert Profile und baut Frontend/API.
2. Der Kundenworkflow veröffentlicht das API-Image in seinem privaten GHCR-Paket. GitHub Actions benötigt Schreibrechte für genau dieses Paket; Pull-Zugänge des Hosts werden getrennt verwaltet.
3. Coolify lädt die gewünschte Image-Version und führt den Rollout der entsprechenden Anwendung aus. Ein Push nach GHCR bestätigt noch keinen Rollout.
4. Runtime-Secrets und Origins werden an der Anwendung gesetzt. `.env` und Provider-Schlüssel werden nicht in Git oder im Frontend veröffentlicht.
5. Laufenden Image-Stand, Container-Healthcheck und externes `/health` prüfen; danach echte Providerdaten und Chat separat testen.

Das Frontend-Deployment ist unabhängig. Ein API-Rollout aktualisiert kein bereits veröffentlichtes statisches Frontend. Beim gemeinsamen Upgrade oder Rollback müssen Kundencommit, Lockfile, Frontend-Artefakt, API-Image und Runtime-Konfiguration zusammenpassen.

## Healthchecks und Ressourcen

Der API-Healthcheck verwendet `GET /health`, intern `localhost:3001`, erwarteter Status `200`, Intervall 30 Sekunden, Timeout 5 Sekunden und Startzeit 15 Sekunden. Das Kundenimage enthält `curl`. Ein gesundes `/health` bestätigt den Prozess und seine registrierten Plugins, keine Provider-Anmeldung.

Builds und parallele Rollouts können auf dem gemeinsam genutzten Host Speicherdruck erzeugen. Zunächst RAM, Swap, Pressure-Stall-Daten, Containerverbrauch und Deploymentwarteschlangen lesen. Rollouts bei Engpässen nacheinander ausführen. Die frühere Behauptung, der temporäre Rollout-Swap sei bereits im Oktober entfernt gewesen, war falsch ([Issue #47](https://github.com/kieksme/csp/issues/47)). Am 08.12.2026 wurde auf dem früheren Host geprüft: `/swapfile-csp-rollout` war eine inaktive reguläre 1-GiB-Datei ohne gefundene fstab-, Cron- oder systemd-Referenz. Sie wurde gezielt entfernt, ohne `swapoff` und ohne Neustart. Danach waren rund 2665 MiB RAM verfügbar, alle gemessenen PSI-Durchschnitte null; der normale 4-GiB-Swap blieb aktiv. Coolify, dessen Datenbank, Redis und Proxy waren anschließend gesund. Das ist eine datierte Bereinigung auf dem früheren Host, keine Kapazitätszusage für den aktuellen API-Host.

## Rücksetzen und Betrieb

Vor einem Rollout den laufenden unveränderlichen Image-Stand und die dazugehörige Konfiguration festhalten. Bei Fehlern auf diesen Stand zurückrollen und externe Erreichbarkeit erneut prüfen. `latest` ist kein verlässlicher Rollbackbezug. Provider-Schlüsselrotation und Coolify-Verwaltung sind getrennte Betriebsänderungen.

Logs und Metriken dürfen keine Tokens, Geheimnisse oder vollständigen Kundengespräche enthalten. Überwachen: externe Erreichbarkeit, TLS, Containerneustarts, Provider-Fehler, RAM/Disk und Rolloutfehler. Auf einem gemeinsamen Host keine anderen Anwendungen im Rahmen einer CSP-Wartung neu starten.

Weiter: [Deployment](deployment.md), [Lieferkette und Betrieb](infrastructure-operations.md).
