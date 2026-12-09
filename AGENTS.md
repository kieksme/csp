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

`/csp-factory:factory run` builds every open GitHub issue labeled `factory` through intake → spec → build → gate → review → approve, one PR per issue. The mechanics (orchestrator skill, agents, `job`/`gate`/`route`, dashboard) live **centrally** in the plugin [`kieksme/csp-factory`](https://github.com/kieksme/csp-factory), pinned to a version in `.claude/settings.json`. Change the factory there, not here; bumping the pin is a human-reviewed PR. What stays in this repo: `factory/checks.sh` (the gate), `factory/config.json` (overrides over the plugin defaults, currently `concurrency: 3`) and the role rules below. State is in `factory/jobs/` (gitignored). Dashboard: `/csp-factory:dashboard` in a Claude Code session in this repo.

The plugin's baseline protected paths (`factory/checks.sh`, `factory/config.json`, `.claude/*`, `.github/workflows/*`) always apply; this repo may only add to them.

Each job works in its own git worktree, a full checkout of the repo at `.worktrees/<job-id>` (gitignored). A tool run from the repo root that doesn't read `.gitignore` sees those copies too; exclude `.worktrees/` in its config.

### Factory: Rolle intake

This project is the shared product base for many customer portals: a React/PWA frontend, a Fastify API and the published `@kieksme/csp-*` packages under `packages/`, with `apps/demo` and `apps/northstar` as example instances. Work on shared packages, plugins, the API, the customer template or the docs belongs here. Requests that only concern one customer's content, branding or hosting do not.

### Factory: Rolle reviewer-security

- **This repo's hot spots**: login and identity in `packages/core/src/support/auth.ts` and `packages/plugin-teams/src/auth.ts` (Entra JWT via `jose`, tenant/scope/Graph group checks), the bearer token and `Origin` allowlist in `packages/core/src/mcp.ts`, webhook signature checks in `packages/plugin-slack/src/slack.ts` and `packages/plugin-telegram/src/telegram.ts`, conversation ownership and tenant isolation in `packages/core/src/support/store.ts` (`PostgresStore` and `MemoryStore`), the public/secret split between `publicConfig` and provider keys in API runtime secrets, and the deliberately public data described in `docs/security.md`.

### Factory: Rolle reviewer-ui

The design system lives in `packages/core/src/style.css` (Tailwind layers plus CSS custom properties such as `--accent`, `--paper`, `--ink`, `--line`) and `packages/core/src/theme.ts` (`themeTokenKeys`, `resolveThemeTokens`, dark tokens). Per-instance colours come from `theme.tokens` / `theme.darkTokens` in `portal.config.json`. Shared components are the `.tsx` files in `packages/core/src` and `packages/sdk/src`; the example apps under `apps/` only compose them.

### Factory: Rolle reviewer-ux

The portal serves employees and customers who look for emergency contacts, on-call staff, alerts, system status, FAQ and support chat, often on a phone during an incident. Copy is German and follows the existing pages. Admins set a customer instance up through `portal.config.json` and `content.json`, so missing or partial content must degrade sensibly.

### Factory: Rolle approver

In this repo a human must always see: changes to login or identity (`packages/core/src/support/auth.ts`, `packages/plugin-teams/src/auth.ts`), webhook signature verification (Slack, Teams, Telegram), the public/secret configuration boundary in `packages/core/src/config.ts` and the provider keys or env schema, PostgreSQL schema or retention code in `packages/core/src/support/store.ts`, `.github/workflows/*`, the `Dockerfile` and deployment docs, release files (`package.json`, `release-please-config.json`, `.release-please-manifest.json`), the public data surface described in `docs/security.md` (employee contacts, alerts, vCards, the `noindex` policy), and new dependencies.
