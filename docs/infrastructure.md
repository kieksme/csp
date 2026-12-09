# Infrastrukturübersicht

Diese Seite dokumentiert die Infrastruktur der CSP-Produktfamilie und der eingerichteten Kundeninstanzen. Abgleich: **8. Dezember 2026**. Historische Live-Abnahmen sind mit ihrem eigenen Datum gekennzeichnet. Sie unterscheidet laufende Infrastruktur, vorbereitete Änderungen und offene Betriebsaufgaben. Eine erfolgreiche CI oder ein gesunder Prozess ersetzt keinen Test der Provider oder der vollständigen Supportstrecke.

## Systemgrenzen und Verantwortlichkeiten

```mermaid
flowchart TB
  Product["CSP-Produktrepository: Core, SDK, CLI und Plugins"] --> Registry["npmjs und GitHub Packages"]
  Registry --> Customers["Kundenrepositories: Branding, Inhalte und Lockfile"]
  Customers --> CI["GitHub Actions: Validierung und Kundenbuild"]
  CI --> Static["Statisches Frontend / GitHub Pages"]
  CI --> Images["Private Kundenimages in GHCR"]
  Images --> Coolify["Coolify: Acme und NetCom BW API"]
  Images --> GitOps["Thinkport Clusterrepo: Image-Digests und Kubernetes-Manifeste"]
  GitOps --> Argo["Argo CD"]
  Argo --> AKS["AKS: privates Thinkport-Portal"]
  Browser["Browser"] --> Static
  Browser --> AKS
  Static --> Coolify
  Coolify --> Providers["SIGNL4, Uptime Kuma und KI-Provider"]
  Coolify --> DB[("Interne Acme-Supportdatenbank")]
  Coolify --> Slack["Acme: Slack-Support mit Besuchersitzungen"]
  AKS --> Providers
  AKS -. "vorbereiteter Teams-Support" .-> Teams["Azure Bot, Microsoft Graph und Teams"]
```

| Ebene            | Quelle / Betreiber                            | Aufgabe                                                                       |
| ---------------- | --------------------------------------------- | ----------------------------------------------------------------------------- |
| Produkt          | [kieksme/csp](https://github.com/kieksme/csp) | Gemeinsame Pakete, Kundenworkflow, Verträge, Tests und Wiki-Quellen           |
| Kundeninstanz    | Eigenes Kundenrepo                            | Profil, Plugins, Inhalte, Assets, Lockfile und kundenspezifisches Hosting     |
| Artefakte        | GitHub Actions, npmjs, GitHub Packages, GHCR  | Reproduzierbare Builds und unveränderliche Versions-/Image-Zuordnung          |
| Acme / NetCom BW | Coolify auf gemeinsamem VPS                   | Separate API-Container, Runtime-Konfiguration, Reverse-Proxy und Healthchecks |
| Thinkport        | AKS und Argo CD                               | Geschütztes Portal, Anmeldung, Kubernetes-Konfiguration und Secret-Zufuhr     |
| Externe Dienste  | Jeweilige Anbieter                            | Bereitschaft, Status, KI, Identität und Teams-Zustellung                      |

Das öffentliche Wiki enthält Architektur, Rollen und Betriebsabläufe. Geheimnisse, interne Hostadressen, Azure-Abonnement-/Tenant-IDs und personenbezogene Supportdaten gehören in die zugriffsgeschützten Instanz- und Infrastrukturquellen.

## Instanzinventar und belegter Zustand

| Instanz                 | Hosting / Eintrittspunkt                                                            | Stand und Nachweis                                                                                                                                                                                          |
| ----------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Produktdemos            | GitHub Pages / statische Builds                                                     | Synthetische Daten; kein Nachweis einer produktiven Provider-Anbindung                                                                                                                                      |
| Acme                    | Coolify auf gemeinsamem VPS, `https://csp-acme.kieks.me/health`                     | API und interne PostgreSQL-Datenbank am 08.12.2026 `running:healthy`, extern HTTP 200; API registriert Slack und kein Telegram                                                                              |
| NetCom BW               | Gleicher Coolify-VPS, `https://csp-netcom-bw.kieks.me/health`                       | API am 08.12.2026 `running:healthy`, extern HTTP 200; kein Supporttransport registriert                                                                                                                     |
| Thinkport               | AKS, `https://support.thinkport.cloud`                                              | Argo CD `Synced` / `Healthy`, ein bereites Deployment-Replikat; Live-Deployment weiterhin auf Kundencommit `ed289c5d188d770cda841075bdc5065dcc80e399` (CSP 0.7.0)                                           |
| Thinkport Teams-Support | Vorbereiteter [Cluster-PR #42](https://github.com/ThinkportRepo/tp-cluster/pull/42) | PR am 08.12.2026 offen, Supportdatenbank/PVC noch nicht ausgerollt; Bot-Teams-Channel am 08.12.2026 frisch als aktiviert bestätigt; Support-App laut Graph nicht installiert, RSC-Grants nicht nachgewiesen |

Acme ist eine offene Webseite mit anonymen Besuchersitzungen, ohne Entra-Login und ohne zusätzliche Azure-Datenbank. Die [kundenspezifische Slack-Abnahme](https://github.com/kieksme/csp-acme/blob/8df57ffa51bceba01855e0bf12697d47e74335bd/docs/slack-support.md) belegt die echte Strecke am 11. und 12.10.2026 bis CSP 0.12.0; sie bestätigt keine erneute vollständige Abnahme des heutigen Images. Andere Kundeninstanzen benötigen eine eigene Abnahme. Aktuelle Container und Image-Zuordnung: [Coolify-Infrastruktur](infrastructure-coolify.md).

Produktrelease, Registry, Kundenpakete und Laufzeit sind getrennte Stände: Der [GitHub-Release CSP v0.19.0](https://github.com/kieksme/csp/releases/tag/v0.19.0) wurde am 30.11.2026 erstellt. Am 08.12.2026 ist 0.19.0 für alle 13 Produktpakete auf GitHub Packages nachgewiesen; npmjs liefert für alle 13 weiterhin `latest=0.15.1`. Der npm-Publish für 0.19.0 ist mit `ERR_PNPM_OTP_NON_INTERACTIVE` fehlgeschlagen; ein erfolgreicher GitHub-Release bestätigt deshalb keine gleichzeitige npm-Veröffentlichung. Acme und Thinkport deklarieren auf ihren am 08.12.2026 gelesenen Hauptbranches CSP 0.15.1. Das allein aktualisiert keine laufende API. Die im Thinkport-Cluster-PR vorbereiteten Images stammen weiterhin aus Kundencommit `d488f939ef0939e14807f05d5a2150f522f18bec` (CSP 0.8.0), nicht aus dem aktuellen Kunden-Hauptbranch. Vor dem Rollout Paketstand, Profil, Image-Digests und GitOps-Konfiguration gemeinsam abgleichen.

Telegram ist als Produktplugin implementiert. Die [Wiki-Veröffentlichung für v0.11.0](https://github.com/kieksme/csp/actions/runs/38223860934/job/114726530896) enthält die Telegram-Anleitung; der [Wiki-Abgleich für v0.19.0](https://github.com/kieksme/csp/actions/runs/46434939718/job/141904478809) war ebenfalls erfolgreich. Diese Seite unter `docs/` wird erst mit dem nächsten regulären Release-Abgleich im Wiki aktualisiert; verwaltete Wiki-Seiten werden nicht direkt geändert. Im Acme-Kunden-Hauptbranch ist am 08.12.2026 kein Telegram-Paket installiert; die API meldet weiterhin Slack. Eine Veröffentlichung des Plugins belegt weder Bot-/Gruppeneinrichtung noch Installation, Profilwechsel oder Live-Abnahme. Offene Schritte: [Telegram-Support](telegram-support.md) und [Issue #43](https://github.com/kieksme/csp/issues/43).

## Netz, DNS und TLS

Jede Instanz benötigt einen DNS-Namen zum tatsächlichen Hosting-Eintrittspunkt und ein gültiges HTTPS-Zertifikat. `CSP_DOMAIN` erzeugt Metadaten und legt keinen DNS-Eintrag an. GitHub Pages verwaltet Frontend-Hosting getrennt vom API-Host. Coolify terminiert TLS am Reverse-Proxy. Thinkport verwendet den vorhandenen ingress-nginx und die clusterseitige Zertifikatskonfiguration.

Frontend und API dürfen getrennte Origins haben; `CSP_ALLOWED_ORIGINS` muss die realen Frontend-Origins enthalten. CORS schützt keinen öffentlichen Dienst durch Anmeldung. Thinkport nutzt dieselbe HTTPS-Origin und einen authentifizierenden Proxy vor allen Browserzugriffen.

## Abhängigkeiten und Ausfallgrenzen

Die Provider-Schlüssel bleiben am API-Host. Plugins werden beim Build installiert; Browser laden keinen neuen Plugin-Code zur Laufzeit. Prozesslokale Provider-Caches liefern bei Fehlern den letzten Erfolg als veraltet. KI-Ausfälle, Statusdaten und Bereitschaftsdaten sind getrennte Fehlerquellen. GitHub-/Registry-Ausfälle betreffen neue Releases und Deployments; laufende Images benötigen dafür keinen erneuten Download.

Thinkport ergänzt Entra ID für Anmeldung sowie in der vorbereiteten Supportstrecke Azure Bot, Teams, Graph und PostgreSQL. Eine Supportübernahme bleibt bei Teams-Ausfall bestehen; der Bot startet nicht eigenständig wieder. Datenhaltung, Backups und externe Teams-Aufbewahrung sind getrennte Zuständigkeiten.

Weiter: [Coolify-Infrastruktur](infrastructure-coolify.md), [Thinkport-Infrastruktur](infrastructure-thinkport.md), [Lieferkette und Betrieb](infrastructure-operations.md), [Produktarchitektur](architecture.md).
