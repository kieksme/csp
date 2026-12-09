# Betrieb und Releases

## Eine Instanz pro Kunde

Jedes Kundenrepo enthält seine Plugin-Registrierung, Inhalte, Branding und Lockfile. SDK, Core und Plugins kommen aus derselben npm-Paketfamilie. Die CLI erzeugt getrennte Plugin-Imports im ignorierten `.csp/`-Verzeichnis; kundenspezifische Core-Forks sind nicht erforderlich. Updates laufen über normale Dependency-PRs mit neuem Build.

Das Frontend ist ein statisches `dist/` und läuft auf GitHub Pages, einem Webserver oder Hosting beim Kunden. Für Pages im Repo-Unterpfad `CSP_BASE_PATH=/<repo>/` setzen. Custom Domain über DNS/Hosting konfigurieren; `CSP_DOMAIN` setzt lediglich die Metadaten. Bei Pages mit Custom Domain DNS und die Pages-Domain in GitHub konfigurieren.

Der API-Service läuft separat als Node-Prozess oder Container. `.env` gehört weder ins Repo noch in das Image. Runtime-Variablen per Hosting-Secrets oder `docker run --env-file …` übergeben.

Der gemeinsame [Kundenworkflow](deployment.md) liefert ein API-Image-Artefakt aus dem Dockerfile im CLI-Paket. Kunden pflegen kein eigenes Dockerfile. Das API-Deployment erfolgt separat beim gewählten Host; das Frontend kann optional auf Pages veröffentlicht werden.

```sh
docker load -i api-image.tar
docker run --rm -p 3001:3001 --env-file customer-runtime.env customer-api
```

`CSP_ALLOWED_ORIGINS` enthält eine kommagetrennte Liste tatsächlicher Frontend-Origins. `CSP_PORT=3001`, `CSP_HOST=0.0.0.0` sind Runtime-Defaults. `CSP_TRUST_PROXY=true` nur hinter einem vertrauenswürdigen Proxy setzen, der eingehende Forwarded-Header ersetzt; standardmäßig sind sie nicht vertrauenswürdig. CORS ist kein Login: das Portal und seine Daten sind wie vereinbart öffentlich.

## API und Monitoring

- `GET /health`: Prozesszustand und registrierte Plugin-IDs. Dies bestätigt **keine** erfolgreiche Provider-Verbindung.
- `GET /api/v1/team`, `/schedule`, `/alerts`, `/status`: JSON mit Datenstand und Veraltet-Markierung.
- `GET /api/v1/team/:id/avatar` und `/vcard`: nur Mitglieder des konfigurierten Teams.
- `POST /api/v1/chat`: `{ "messages": [{ "role": "user", "content": "…" }] }`, Antwort als SSE mit Absender (`responder`), Quellen und Text pro Antwort.
- OpenTelemetry APM: optionale `OTEL_*`-Runtime-Variablen am API-Host; Traces/Metriken gehen per OTLP HTTP an den Collector (`otel-collector`). Ohne Collector `OTEL_SDK_DISABLED=true` oder Spans werden still verworfen. [APM](datadog.md#apm-opentelemetry).

Nur installierte Plugins registrieren die jeweiligen Routen. API-Antworten sind `no-store`. PWA-Caches enthalten statische Hilfe und Assets; API- und Chat-Daten werden nicht vom Service Worker gecacht. Veraltete Statusdaten werden nicht als aktuelle grüne Verfügbarkeit dargestellt. Die Hotline bleibt auch bei Offline-/Provider-Ausfall nutzbar.

Live-Datenfehler sind über `stale`/`error` sichtbar und können von der externen Überwachung der Kundeninstanz geprüft werden. Der In-Memory-Cache und die Chat-Limits gelten je Prozess. Die erste Version betreibt einen API-Prozess pro Kunde; mehrere Replikas benötigen eine zusätzliche gemeinsame Limitierung am Gateway. TLS wird am Hosting/Reverse-Proxy terminiert.

## npm-Releases

1. Paketnamen vor der ersten Veröffentlichung mit `node scripts/check-package-names.mjs` prüfen. Nicht veröffentlicht heißt nicht, dass Publishing-Rechte für `@kieksme` bestätigt sind.
2. Für jedes Paket auf npmjs den Trusted Publisher einrichten (Repository `kieksme/csp`, Workflow `release.yml`); neue Pakete einmalig manuell anlegen, siehe [Contribute.md](https://github.com/kieksme/csp/blob/main/Contribute.md). Es wird kein npm-Token als GitHub-Secret benötigt. Öffentlichen Paketinhalt prüfen. Reale Kundeninhalte bleiben in Kundenrepos.
3. Änderungen als Conventional Commits liefern (auch den Squash-Merge-Titel entsprechend setzen): `fix:` erhöht die Patch-Version, `feat:` die Minor-Version, `feat!:` oder `BREAKING CHANGE:` kennzeichnet inkompatible Änderungen. Release Please erstellt daraus automatisch den Changelog und einen Release-PR auf `main`.
4. Release-PR prüfen und mergen. Release Please erstellt einen GitHub-Release mit Tag `v<version>`. Der anschließende Publish-Job checkt genau diesen Tag aus, validiert und baut die Pakete und veröffentlicht **alle öffentlichen Produktpakete** mit derselben neuen Version bei npmjs und GitHub Packages in unabhängigen Jobs, auch wenn sich nur ein Paket geändert hat. Private Apps und Kunden-Vorlage erhalten dieselbe Version, werden aber nicht auf npm veröffentlicht.
5. Nach erfolgreicher Veröffentlichung bei npmjs ergänzt der npmjs-Publish-Job die GitHub-Release-Notes um Links zu den veröffentlichten npm-Paketversionen. Bei einer Wiederholung über `workflow_dispatch` mit `publish_tag` wird der Paketabschnitt aktualisiert.
6. Parallel zum Publishing spiegelt der Wiki-Job die Dokumentation aus `docs/` des erzeugten Tags in das zugehörige Wiki-Repository. Der automatische `GITHUB_TOKEN` erhält dafür `contents: write`; das Wiki muss initialisiert sein. Ein fehlgeschlagener Wiki-Job kann über den separaten Wiki-Workflow mit `tag` wiederholt werden. [Einrichtung und Ablauf](wiki.md).
7. Kundeninstanzen aktualisieren bewusst Paketversionen und Lockfile; Deployment bleibt unabhängig.

Die gemeinsame Version wird in `.release-please-manifest.json` verwaltet. `release-please-config.json` aktualisiert die Root-Version, alle Workspace-Paketversionen und die SDK-Kompatibilitätsangaben der Plugins zusammen. SDK und Plugins beziehen ihre Laufzeitangaben aus ihren eigenen Paketmanifesten; der Build bettet sie ein. Die CLI-Vorlage verwendet die aktuellen Paketversionen. `pnpm check:versions` erkennt abweichende Versionen und Pakete, die noch nicht in der Release-Konfiguration stehen.

In GitHub unter **Settings → Actions → General** das Erstellen von Pull Requests durch GitHub Actions erlauben. Der Workflow verwendet `GITHUB_TOKEN` für Release-PRs und Releases sowie Trusted Publishing (OIDC, `id-token: write`) für npmjs; dort ist kein Token hinterlegt. GitHub Packages verwendet `GITHUB_TOKEN` mit `packages: write`. Registry-Auswahl, Berechtigungen, Sichtbarkeit und Wiederholungen sind in [Contribute.md](https://github.com/kieksme/csp/blob/main/Contribute.md) beschrieben. Mit `GITHUB_TOKEN` erstellte Release-PRs starten keine weiteren Workflows automatisch; vor dem Publishing führt der Release-Workflow daher selbst `pnpm check` und `pnpm test:packages` aus. Changeset-Dateien sind nicht mehr erforderlich.

CI prüft Typen, Unit-/Integrationstests, alle Builds, gepackte Pakete in einer frischen Instanz, Browserfälle und einen Docker-Healthcheck. Echte Kundenzugänge werden getrennt verifiziert: Team, Schichten, Bilder, Alerts, Kuma-Monitore und eine Chat-Antwort für den gewählten Provider. Ohne diese Zugänge sind ausschließlich Mock-/Demo- und Vertragsprüfungen möglich.

### Verifizierter Veröffentlichungsstand vom 8. Dezember 2026

Der ursprüngliche Telegram-Release aus [Issue #41](https://github.com/kieksme/csp/issues/41) ist veröffentlicht: [Release-PR #40](https://github.com/kieksme/csp/pull/40) wurde am 12. Oktober gemergt; der [Release-Lauf für v0.11.0](https://github.com/kieksme/csp/actions/runs/38223860934) veröffentlichte die elf damaligen Produktpakete erfolgreich bei npmjs und GitHub Packages und spiegelte die Dokumentation einschließlich Telegram-Anleitung ins Wiki. Die erneute Prüfung installierte CLI, Core, SDK und Telegram sowie die übrigen Vorlagenabhängigkeiten exakt als 0.11.0 aus npmjs in einer frischen Kundeninstanz. `pnpm validate` und `pnpm build` waren mit Node 22.15.1 und pnpm 12.8.1 erfolgreich. Das synthetische Telegram-Profil bestätigt die Installation und den Build; eine echte Bot-Abnahme bleibt separat.

Der aktuelle Stand weicht zwischen den Registries ab: Alle 13 heutigen Produktpakete sind bei npmjs zuletzt als **0.15.1**, bei GitHub Packages als **0.19.0** vorhanden. Im [Release-Lauf für v0.19.0](https://github.com/kieksme/csp/actions/runs/46434939718) waren GitHub Packages und Wiki erfolgreich; [npmjs-Publishing](https://github.com/kieksme/csp/actions/runs/46434939718/job/141904478090) scheiterte mit `ERR_PNPM_OTP_NON_INTERACTIVE`, nach einem fehlgeschlagenen OIDC-Austausch mit Status 404. Ein erfolgreicher GitHub-Release oder Wiki-Abgleich belegt deshalb keine vollständige npmjs-Veröffentlichung. Vor einer Wiederholung den npm-Zugang für nichtinteraktives Publishing mit den erforderlichen Rechten und 2FA-Bypass beziehungsweise eine passende Trusted-Publisher-Zuordnung herstellen; danach den bestehenden Tag `v0.19.0` über den dokumentierten Publish-Wiederholungsweg verwenden. Keine Ersatzversion oder manuellen Tags erzeugen.

## Thinkport-Konfiguration

`examples/thinkport.env.example` ist ein Branding-Startpunkt. Es enthält keine realen Teamkontakte, Tickets, Alerts oder API-Schlüssel. Die bestehende Site in `circle-zero/docs` wird von diesem Projekt nicht verändert oder umgeschaltet.

## Weitere Betriebsdokumentation

[Deployment](deployment.md) beschreibt GitHub Pages und den API-Host, [API](api.md) die Antworten und SSE-Ereignisse, [Fehlerbehebung](troubleshooting.md) häufige Störungen.

## Infrastruktur der eingerichteten Instanzen

Die [Infrastrukturübersicht](infrastructure.md) dokumentiert Hosting, Netzgrenzen, Releasewege und den belegten Live-Stand. Details: [Coolify](infrastructure-coolify.md), [Thinkport und Teams](infrastructure-thinkport.md), [Lieferkette und Wiederherstellung](infrastructure-operations.md).
