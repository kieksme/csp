# Mitwirken und GitHub Actions einrichten

Für die lokale Entwicklung und Prüfung gelten die Schritte in der [README](README.md). Vor einem PR `pnpm check` und `pnpm test:packages` ausführen; für Browserprüfungen zusätzlich Chromium installieren und `pnpm test:browser` ausführen. Änderungen als Conventional Commits liefern; Release Please erstellt daraus automatisch den Release-PR und Changelog. Weitere Details: [Betrieb und Releases](docs/operations.md).

## Dokumentation bei Feature-Änderungen

Jede Ergänzung, Änderung oder Entfernung eines Features muss im selben PR die betroffene Dokumentation aktualisieren. Die Dokumentationsänderung ist Teil der Fertigstellung und muss vor dem Merge vorhanden sein; sie darf nicht auf einen späteren PR verschoben werden.

Für neue oder geänderte Konfigurationsoptionen in `docs/configuration.md` Name, Zweck, Pflichtstatus, Standardwert, zulässige Werte und Grenzen sowie Build-/Runtime-Zuordnung dokumentieren. Beispiele, Env-Vorlagen und das Editor-Schema bei Änderungen ihres Vertrags ebenfalls aktualisieren. Bei Änderungen an Verhalten, Plugins, CLI, API oder Deployment die jeweiligen Seiten unter `docs/` und betroffene README-Dateien anpassen; entfernte Funktionen auch aus Beispielen entfernen.

`docs/` ist die Quelle für das GitHub-Wiki. Verwaltete Wiki-Seiten nicht direkt bearbeiten; sie werden aus dem Release-Tag veröffentlicht. Im PR die geänderten Dokumentationsdateien nennen und die Dokumentationsprüfung bestätigen. `pnpm test:docs` sowie die Formatierungsprüfung müssen erfolgreich sein. Die Linkprüfung ersetzt nicht den inhaltlichen Abgleich mit dem implementierten Verhalten.

## Secrets im Produktrepo

Der Release-Workflow braucht **kein manuell angelegtes Secret**. npmjs-Releases laufen über **Trusted Publishing (OIDC)**: Der Publish-Job fordert mit `id-token: write` ein kurzlebiges OIDC-Token von GitHub an, die npm-CLI tauscht es gegen ein einmaliges Publish-Token. Es gibt keinen langlebigen npm-Token im Repository, der rotiert werden müsste oder leaken könnte. Provenance wird für öffentliche Pakete automatisch erzeugt.

| Secret / Berechtigung | Manuell anlegen?                                             | Verwendung                                                                                                                                                                                                                                                                                                                                    |
| --------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id-token: write`     | Nein. Im Publish-Job deklariert.                             | Erlaubt dem Job, das OIDC-Token für npmjs Trusted Publishing anzufordern.                                                                                                                                                                                                                                                                     |
| `GITHUB_TOKEN`        | Nein. GitHub stellt es pro Workflow-Lauf automatisch bereit. | Release Please erstellt damit den Release-PR, Tag und GitHub-Release. Es veröffentlicht außerdem bei GitHub Packages; dafür fordert der Publish-Job `packages: write` an. Der Release-Job fordert `contents: write` und `pull-requests: write` an. Der Wiki-Job verwendet denselben automatisch bereitgestellten Token mit `contents: write`. |

### npmjs: Trusted Publisher einrichten

Einmalig **pro Paket** (jedes `@kieksme/csp-*`-Paket braucht einen eigenen Eintrag) unter **npmjs.com → Paket → Settings → Trusted Publisher → GitHub Actions**:

| Feld                | Wert                                                                 |
| ------------------- | -------------------------------------------------------------------- |
| Organization / User | `kieksme`                                                            |
| Repository          | `csp`                                                                |
| Workflow filename   | `release.yml` (nur der Dateiname; muss exakt zum Workflow passen)    |
| Environment         | leer lassen, oder den Namen eines GitHub-Environments (siehe unten). |

Voraussetzungen und Grenzen:

- **npm ≥ 11.5.1:** Der Publish-Job installiert dafür `npm@^11.5.1`, weil Node 22 npm 10 mitbringt. Veröffentlicht wird mit `npm publish` auf den von `pnpm pack` erzeugten Tarballs (`scripts/publish-npm.ts`), weil die Pakete `workspace:`-Abhängigkeiten haben, die nur `pnpm pack` auflöst. Bereits veröffentlichte Versionen werden übersprungen.
- **Nur GitHub-gehostete Runner**; self-hosted Runner unterstützt npm Trusted Publishing nicht.
- **Erstveröffentlichung neuer Pakete:** Ein Trusted Publisher lässt sich nur für ein bereits existierendes Paket eintragen. Ein neues `@kieksme/csp-*`-Paket muss deshalb einmalig manuell angelegt werden (lokal mit `npm publish --access public` und einem Account mit Schreibrechten im Scope `@kieksme`, danach Trusted Publisher eintragen). Bis dahin schlägt nur der Publish dieses einen Pakets fehl; die übrigen werden veröffentlicht und der Lauf ist rot. Nach dem Eintrag den Job mit **Re-run failed jobs** oder `publish_tag` wiederholen.
- **`repository.url`:** Der Publish-Job setzt sie zur Laufzeit auf `$GITHUB_REPOSITORY`; Provenance und Trusted Publisher verlangen, dass sie zum Repository passt.
- **Optionale Härtung:** Ein GitHub-Environment (z. B. `npm-publish`) mit Required Reviewers anlegen, im Publish-Job `environment:` setzen und denselben Namen im Trusted Publisher eintragen. Zusätzlich lässt sich in den Paket-Settings auf npmjs die Option „Require two-factor authentication and disallow tokens“ aktivieren, damit Token-Publishes komplett blockiert sind.
- **Fehlerbild `EOTP` / 404 beim Publish:** npm hat sich nicht per OIDC angemeldet und fordert ein Einmalpasswort (der Job gibt dazu eine `::error::`-Meldung aus), oder der Trusted-Publisher-Eintrag fehlt bzw. passt nicht. Eintrag des betroffenen Pakets prüfen (Repository, Workflow-Dateiname, Environment). Ein 2FA-Bypass-Token ist nicht mehr der vorgesehene Weg.
- **Kein `NODE_AUTH_TOKEN` für npmjs setzen:** Der Publish-Schritt für npmjs übergibt bewusst keinen Token, damit ausschließlich OIDC verwendet wird. Das alte Secret `NPM_AUTH_TOKEN` wird nicht mehr verwendet und kann nach dem ersten erfolgreichen OIDC-Release gelöscht und der zugehörige npm-Token widerrufen werden.

Unter **Settings → Actions → General → Workflow permissions** muss **Allow GitHub Actions to create and approve pull requests** für den Release-PR erlaubt sein; Organisationsrichtlinien können diese Einstellung einschränken. Die Schreibrechte sind im Release-Job bereits deklariert. Die Schreibrechte für npmjs kommen nicht aus einem Secret, sondern aus dem Trusted Publisher (siehe oben).

| Workflow                                                        | Auslöser                         | Benötigte manuell gesetzte Secrets                                                                                                                                                         |
| --------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [ci.yml](.github/workflows/ci.yml) — Validate product           | Pull Request und Push auf `main` | Keine. Tests und Docker-Healthcheck verwenden Mock-/Demo-Daten.                                                                                                                            |
| [release.yml](.github/workflows/release.yml) — Release packages | Push auf `main`                  | Keine. npmjs nutzt Trusted Publishing (OIDC), der Wiki-Job den automatischen `GITHUB_TOKEN`. Nach Merge des Release-PRs werden Pakete veröffentlicht und Release-Dokumentation gespiegelt. |

Der Wiki-Abgleich läuft über [sync-wiki.yml](.github/workflows/sync-wiki.yml), direkt nach Release-Erstellung und bei manuell veröffentlichten Releases. Er kann separat mit `tag` erneut gestartet werden. Änderungen an Dokumentation unter `docs/` pflegen; `pnpm test:docs` prüft den Abgleich. [Einrichtung und Ablauf](docs/wiki.md).

## Paketnamen und fehlgeschlagene Veröffentlichungen

Alle Produktpakete werden mit derselben Version bei **npmjs** (`https://registry.npmjs.org`) und **GitHub Packages** (`https://npm.pkg.github.com`) veröffentlicht. Die beiden Publish-Jobs laufen unabhängig voneinander: Ein fehlender oder falsch konfigurierter npmjs-Trusted-Publisher blockiert GitHub Packages nicht. Für GitHub Packages wird das automatische `GITHUB_TOKEN` verwendet; ein zusätzliches manuelles Secret ist nicht erforderlich.

Alle öffentlichen Pakete müssen mit `@kieksme/csp-` beginnen. Der Scope `@kieksme` ordnet sie der npm-Organisation `kieksme` zu; `publishConfig` legt die öffentliche npm-Registry und `access: public` fest. Für GitHub Packages setzt der Publish-Job die Registry im Paketmanifest vorübergehend auf `https://npm.pkg.github.com` und verknüpft das Paket über seine Repository-Metadaten mit `kieksme/csp`. Diese Anpassung erfolgt erst nach den Prüfungen; die Manifeste im Repository behalten npmjs als Standard. Die Pakete werden je Registry bei der ersten erfolgreichen Veröffentlichung automatisch angelegt. `pnpm check:versions` prüft auch diese Vorgaben für neue Pakete.

Bereits veröffentlichte Versionen werden in der jeweiligen Registry übersprungen (bei npmjs von `scripts/publish-npm.ts`, bei GitHub Packages von `pnpm -r publish`). Bei einem Teilerfolg kann unter **Re-run failed jobs** nur das fehlgeschlagene Registry-Deployment wiederholt werden.

Ein fehlgeschlagener Publish-Job kann unter **Actions → Release packages → Run workflow** mit `publish_tag=v0.2.0` (oder dem betroffenen bestehenden Release-Tag) erneut ausgeführt werden. Den Workflow aus `main` mit der korrigierten Pipeline starten. Er checkt den angegebenen Tag aus und prüft die Pakete vor der Veröffentlichung. Ein leerer Wert startet nur den normalen Release-Please-Ablauf. Ein erneuter Push allein veröffentlicht einen bereits erstellten Release nicht erneut.

`CHANGELOG.md` wird von Release Please erzeugt und von der allgemeinen Formatierungsprüfung ausgenommen. Für ältere Release-Tags normalisiert der Publish-Job die Datei vor der Prüfung, damit deren Formatierung die Veröffentlichung nicht blockiert.

## GitHub Packages: Zugriff und Installation

Unter **kieksme → Settings → Packages** muss die Erstellung von Paketen für die gewünschte Sichtbarkeit erlaubt sein. Bereits vorhandene Pakete müssen dem Repository `kieksme/csp` unter **Package settings → Manage Actions access** Schreibzugriff gewähren, sofern dieser nicht über die Repository-Verknüpfung geerbt wird. `packages: write` ist im Workflow gesetzt.

Neue GitHub-Packages-Pakete sind zunächst privat. Falls sie wie bei npmjs öffentlich installierbar sein sollen, die Sichtbarkeit je Paket unter **Package settings → Change visibility → Public** setzen. `--access public` allein ändert die GitHub-Paketsichtbarkeit nicht.

Für die Installation aus GitHub Packages im Kundenrepo eine `.npmrc` mit dieser Scope-Zuordnung anlegen:

```ini
@kieksme:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

Der lesende Token wird als Umgebungsvariable übergeben und gehört nicht in die Datei. Für lokale Installation verwendet GitHub Packages einen klassischen PAT mit `read:packages` sowie Zugriff auf die privaten Pakete. Auch öffentliche npm-Pakete auf GitHub Packages benötigen eine Authentifizierung. In GitHub Actions kann `GITHUB_TOKEN` mit `packages: read` verwendet werden, wenn das jeweilige Paket dem Kundenrepo Leserechte gewährt. Ohne diese `.npmrc`-Zuordnung werden die Pakete standardmäßig von npmjs installiert.

## GitHub Action im Kundenrepo

Der mitgelieferte [deploy.yml](templates/customer/.github/workflows/deploy.yml) benötigt **keine manuell angelegten Secrets**. GitHub Pages verwendet die von GitHub bereitgestellte Workflow-Authentifizierung mit `pages: write` und `id-token: write`. Unter **Settings → Pages** als Quelle `GitHub Actions` wählen und im Environment `github-pages` gegebenenfalls die Deployment-Regeln für `main` konfigurieren.

Die Personalisierung erfolgt über `portal.config.json` und ausdrücklich gesetzte öffentliche Overrides im gemeinsamen Workflow; Details stehen in der [README](README.md#deklaratives-kundenprofil-und-deployment). Der Workflow lädt das API-Image als Artefakt `api-image` hoch; er deployt es nicht und benötigt daher keine API-Hosting- oder Container-Registry-Zugangsdaten.

## Provider-Secrets für den API-Betrieb

Diese Schlüssel werden von den vorhandenen GitHub Actions nicht benötigt. Sie sind abhängig von den installierten Plugins und dem gewählten Chat-Provider direkt als Secrets beziehungsweise Runtime-Umgebungsvariablen beim **API-Host** zu hinterlegen:

| Runtime-Secret            | Wann erforderlich?                                      | Zusätzlich benötigte Runtime-Konfiguration                                                     |
| ------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `CSP_SIGNL4_API_KEY`      | SIGNL4-Plugin außerhalb der Demo.                       | `CSP_SIGNL4_TEAM_ID`; Schlüssel mit Leserechten für Teamprofile, Schichten, Bilder und Alerts. |
| `CSP_CHAT_OPENAI_API_KEY` | Chat mit `CSP_CHAT_PROVIDER=openai` außerhalb der Demo. | `CSP_CHAT_MODEL`.                                                                              |
| `CSP_CHAT_AZURE_API_KEY`  | Chat mit `CSP_CHAT_PROVIDER=azure` außerhalb der Demo.  | `CSP_CHAT_MODEL` als Deployment-Name und `CSP_CHAT_AZURE_ENDPOINT` als Ressourcen-Origin.      |

Ollama und die öffentlichen Uptime-Kuma-Statusendpunkte benötigen in der vorhandenen Implementierung keine API-Schlüssel. Für Ollama Modell und erreichbare URL konfigurieren; für Kuma `CSP_KUMA_URL` und `CSP_KUMA_SLUG` setzen. Vollständige Provider- und Runtime-Optionen stehen unter [Konfiguration](docs/configuration.md) und [Betrieb](docs/operations.md).

Falls später ein API-Deployment-Schritt ergänzt wird, müssen benötigte Zugangsdaten ausdrücklich über `secrets.*` an diesen Schritt beziehungsweise an den API-Host weitergegeben werden. Das bloße Anlegen eines GitHub-Secrets stellt es dem API-Service nicht bereit. Schlüssel weder committen noch in Frontend-Builds, öffentliche Variablen, `VITE_*`-Werte oder das Docker-Image aufnehmen.
