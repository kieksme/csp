# Projektregeln für CSP

## Projektüberblick

CSP ist eine gemeinsame Produktbasis für viele eigenständige Kundeninstanzen: neutrales React/PWA-Frontend, Fastify-API und versionierte npm-Plugins. Die veröffentlichten Pakete liegen unter `packages/` und tragen das Präfix `@kieksme/csp-`. `apps/demo` und `apps/northstar` sind Beispielinstanzen, `templates/customer` ist die Kunden-Vorlage. Einstiegspunkte für den Kontext: [Architektur](docs/architecture.md), [Plugin-SDK](docs/plugin-sdk.md), [Konfiguration](docs/configuration.md), [Sicherheit und Daten](docs/security.md), [Entwicklung](docs/development.md).

## Frischer Checkout

Voraussetzungen: Node **22.12+**, pnpm **12.8.1**.

```sh
pnpm install --frozen-lockfile
pnpm build
```

Die Unit-/Integrationstests laufen ohne Datenbank. Die PostgreSQL-Tests werden nur mit gesetzter `CSP_TEST_DATABASE_URL` ausgeführt und sonst übersprungen.

## Entwicklung

```sh
pnpm dev:api   # Terminal 1: synthetische Service-Desk-API auf :3001
pnpm dev       # Terminal 2: Frontend auf http://localhost:5173 (strictPort)
```

Die Ports 3001 (API) und 5173 (Frontend) sind belegt. Factory-Jobs starten ihre Dev-Server auf den in `factory/config.json` vergebenen Ports ab 5100.

## Prüfungen

```sh
pnpm check          # check:versions, Prettier, TypeScript, Vitest, Doku-Abgleich, alle Builds
pnpm test:docs      # Abgleich der Doku mit den verwalteten Wiki-Seiten
pnpm test:packages  # npm-Tarballs in frischer Instanz (CI, nicht im Factory-Gate)
pnpm test:browser   # Playwright; vorher `pnpm exec playwright install chromium`
```

`factory/checks.sh` führt `pnpm install --frozen-lockfile` und `pnpm check` aus. Es ist das Gate jedes Factory-Jobs und muss auf jedem Job-Branch grün sein.

## Commits und Pull Requests

Conventional Commits wie `feat(bereich): …`, `fix(bereich): …`, `docs: …`. Release Please erzeugt daraus Release und Changelog. Weil der Merge squasht, wird der PR-Titel zum Commit: auch er folgt Conventional Commits.

## Dokumentation ist Teil jeder Feature-Änderung

Bei jeder Ergänzung, Änderung oder Entfernung eines Features muss die betroffene Dokumentation im selben Änderungssatz und PR aktualisiert werden. Das gilt auch für Fehlerkorrekturen, die dokumentiertes Verhalten ändern. Die Arbeit ist erst abgeschlossen, wenn Code und Dokumentation übereinstimmen; Dokumentation nicht auf später verschieben.

- Die passende Seite unter `docs/` sowie betroffene README-Dateien aktualisieren.
- Bei Konfigurationsänderungen `docs/configuration.md` um Zweck, Pflichtstatus, Standardwerte, zulässige Werte/Grenzen und Build-/Runtime-Zuordnung ergänzen; betroffene Beispiele, Env-Vorlagen und Editor-Schemas mitführen.
- Bei Änderungen an Plugins, CLI, API oder Deployment deren Anleitung anpassen; entfernte Optionen und veraltete Beispiele entfernen.
- `docs/` ist die Quelle des GitHub-Wikis. Keine direkten Änderungen an verwalteten Wiki-Seiten vornehmen; Veröffentlichung erfolgt über den bestehenden Release-Abgleich.
- Dokumentationsdateien und ausgeführte Prüfungen im PR nennen. `pnpm test:docs` und die Formatierungsprüfung ausführen; zusätzlich die zur Implementierungsänderung erforderlichen Prüfungen gemäß `Contribute.md`.

Reine interne Änderungen ohne Auswirkung auf dokumentiertes Verhalten benötigen keine erfundene fachliche Doku-Änderung; die fehlende Auswirkung im PR begründen. Diese Ausnahme gilt nicht für neue, geänderte oder entfernte Features.

## Software factory

`/factory run` builds every open GitHub issue labeled `factory` through intake → spec → build → gate → review → approve, one PR per issue. State is in `factory/jobs/` (gitignored); `factory/bin/job` is its only writer. Checks: `factory/checks.sh`. Dashboard: `pnpm factory:dashboard`, then open http://localhost:8000/dashboard.html.

Each job works in its own git worktree, a full checkout of the repo at `.worktrees/<job-id>` (gitignored). A tool run from the repo root that doesn't read `.gitignore` sees those copies too; exclude `.worktrees/` in its config.
