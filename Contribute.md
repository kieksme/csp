# Mitwirken und GitHub Actions einrichten

Für die lokale Entwicklung und Prüfung gelten die Schritte in der [README](README.md). Vor einem PR `pnpm check` und `pnpm test:packages` ausführen; für Browserprüfungen zusätzlich Chromium installieren und `pnpm test:browser` ausführen. Änderungen als Conventional Commits liefern; Release Please erstellt daraus automatisch den Release-PR und Changelog. Weitere Details: [Betrieb und Releases](docs/operations.md).

## Dokumentation bei Feature-Änderungen

Jede Ergänzung, Änderung oder Entfernung eines Features muss im selben PR die betroffene Dokumentation aktualisieren. Die Dokumentationsänderung ist Teil der Fertigstellung und muss vor dem Merge vorhanden sein; sie darf nicht auf einen späteren PR verschoben werden.

Für neue oder geänderte Konfigurationsoptionen in `docs/configuration.md` Name, Zweck, Pflichtstatus, Standardwert, zulässige Werte und Grenzen sowie Build-/Runtime-Zuordnung dokumentieren. Beispiele, Env-Vorlagen und das Editor-Schema bei Änderungen ihres Vertrags ebenfalls aktualisieren. Bei Änderungen an Verhalten, Plugins, CLI, API oder Deployment die jeweiligen Seiten unter `docs/` und betroffene README-Dateien anpassen; entfernte Funktionen auch aus Beispielen entfernen.

`docs/` ist die Quelle für das GitHub-Wiki. Verwaltete Wiki-Seiten nicht direkt bearbeiten; sie werden aus dem Release-Tag veröffentlicht. Im PR die geänderten Dokumentationsdateien nennen und die Dokumentationsprüfung bestätigen. `pnpm test:docs` sowie die Formatierungsprüfung müssen erfolgreich sein. Die Linkprüfung ersetzt nicht den inhaltlichen Abgleich mit dem implementierten Verhalten.

## Secrets im Produktrepo

Der npmjs-Release benötigt kein manuell angelegtes Secret mehr: Pakete werden über npm Trusted Publishing (OIDC) veröffentlicht, [Einrichtung unten](#npm-trusted-publishing-einrichten). Die vorhandenen Workflows benötigen:

| Secret           | Manuell anlegen?                                                          | Verwendung                                                                                                                                                                                                                                                                                                                                    |
| ---------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NPM_AUTH_TOKEN` | Nein. Seit der Umstellung auf Trusted Publishing nicht mehr erforderlich. | Wird vom Workflow nicht mehr gelesen. Ein vorhandenes Secret nach dem ersten erfolgreichen OIDC-Publish löschen und den Token bei npm widerrufen.                                                                                                                                                                                             |
| `GITHUB_TOKEN`   | Nein. GitHub stellt es pro Workflow-Lauf automatisch bereit.              | Release Please erstellt damit den Release-PR, Tag und GitHub-Release. Es veröffentlicht außerdem bei GitHub Packages; dafür fordert der Publish-Job `packages: write` an. Der Release-Job fordert `contents: write` und `pull-requests: write` an. Der Wiki-Job verwendet denselben automatisch bereitgestellten Token mit `contents: write`. |

### npm Trusted Publishing einrichten

Der Publish-Job fordert `id-token: write` an. pnpm tauscht das GitHub-OIDC-Token gegen ein kurzlebiges npm-Publish-Token und signiert die Provenance; es wird kein langlebiger npm-Token gespeichert. Die Einrichtung erfolgt **für jedes Paket einzeln** unter **npmjs.com → Paket → Settings → Trusted Publisher**:

| Feld                 | Wert                                                                                                                                                                                |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Publisher            | GitHub Actions                                                                                                                                                                      |
| Organization or user | `kieksme`                                                                                                                                                                           |
| Repository           | `csp`                                                                                                                                                                               |
| Workflow filename    | `release.yml` (mit Endung `.yml`; ein falscher Name wie `release.yaml` lässt den Publish scheitern)                                                                                 |
| Environment name     | leer lassen; der Publish-Job verwendet kein GitHub-Environment, ein eingetragener Name würde ablehnen                                                                               |
| Allowed actions      | **Allow `npm publish` anhaken** (der Release veröffentlicht direkt; ohne den Haken ist nur `npm stage publish` erlaubt und der Publish wird abgelehnt). `npm dist-tag` nicht nötig. |

Hinweise:

- Eine neue Konfiguration steht auf **Pending validation**. npm bestätigt sie erst beim ersten erfolgreichen Publish per OIDC; innerhalb der angezeigten Frist muss ein Publish stattfinden, sonst läuft sie ab.
- Die Einstellung liegt in den Paket-Settings und ist deshalb erst erreichbar, wenn das Paket auf npmjs existiert. Ein neues Paket (zum Beispiel ein neues Plugin) muss daher einmalig mit derselben Version des Release-Tags manuell veröffentlicht werden (`pnpm publish --access public --no-git-checks` aus einem Checkout des Tags nach `pnpm -r build`, mit eigener Anmeldung und 2FA; **nicht** `npm publish`, das lässt `workspace:`-Abhängigkeiten unaufgelöst und das Paket ist dann nicht installierbar). Danach den Trusted Publisher eintragen; `pnpm -r publish` überspringt bereits veröffentlichte Versionen.
- Der Workflow-Dateiname gehört zur Vertrauensbeziehung. Wird `release.yml` umbenannt oder das Repository verschoben, jeden Trusted Publisher anpassen.
- Der Zugriff über Token lässt sich in den Paket-Settings zusätzlich auf Trusted Publishing beschränken; das nach einem erfolgreichen OIDC-Lauf empfehlen.

Bei einem OIDC-Austauschfehler mit Status 404 oder bei `ERR_PNPM_OTP_NON_INTERACTIVE` kam kein gültiger Trusted-Publisher-Austausch zustande, und npm fordert einen Einmalcode. Für das betroffene Paket prüfen: Trusted Publisher vorhanden, Repository `kieksme/csp`, Workflow `release.yml`, Environment leer, Paket existiert auf npmjs. `npm whoami` hilft hier nicht, weil der Workflow keine Anmeldung per Token verwendet. Eine neue Pipeline allein repariert die npm-Einstellungen nicht.

Unter **Settings → Actions → General → Workflow permissions** muss **Allow GitHub Actions to create and approve pull requests** für den Release-PR erlaubt sein; Organisationsrichtlinien können diese Einstellung einschränken. Die Schreibrechte sind im Release-Job bereits deklariert. Der Publish-Job deklariert zusätzlich `id-token: write` für den OIDC-Austausch mit npm.

| Workflow                                                        | Auslöser                         | Benötigte manuell gesetzte Secrets                                                                                                                                                                    |
| --------------------------------------------------------------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [ci.yml](.github/workflows/ci.yml) — Validate product           | Pull Request und Push auf `main` | Keine. Tests und Docker-Healthcheck verwenden Mock-/Demo-Daten.                                                                                                                                       |
| [release.yml](.github/workflows/release.yml) — Release packages | Push auf `main`                  | Keine für npmjs (Trusted Publishing per OIDC); der Wiki-Job verwendet den automatischen `GITHUB_TOKEN`. Nach Merge des Release-PRs werden Pakete veröffentlicht und Release-Dokumentation gespiegelt. |

Der Wiki-Abgleich läuft über [sync-wiki.yml](.github/workflows/sync-wiki.yml), direkt nach Release-Erstellung und bei manuell veröffentlichten Releases. Er kann separat mit `tag` erneut gestartet werden. Änderungen an Dokumentation unter `docs/` pflegen; `pnpm test:docs` prüft den Abgleich. [Einrichtung und Ablauf](docs/wiki.md).

## Paketnamen und fehlgeschlagene Veröffentlichungen

Alle Produktpakete werden mit derselben Version bei **npmjs** (`https://registry.npmjs.org`) und **GitHub Packages** (`https://npm.pkg.github.com`) veröffentlicht. Die beiden Publish-Jobs laufen unabhängig voneinander: Eine fehlende oder fehlerhafte npm-Trusted-Publisher-Zuordnung blockiert GitHub Packages nicht. Für GitHub Packages wird das automatische `GITHUB_TOKEN` verwendet; ein zusätzliches manuelles Secret ist nicht erforderlich.

Alle öffentlichen Pakete müssen mit `@kieksme/csp-` beginnen. Der Scope `@kieksme` ordnet sie der npm-Organisation `kieksme` zu; `publishConfig` legt die öffentliche npm-Registry und `access: public` fest. Für GitHub Packages setzt der Publish-Job die Registry im Paketmanifest vorübergehend auf `https://npm.pkg.github.com` und verknüpft das Paket über seine Repository-Metadaten mit `kieksme/csp`. Diese Anpassung erfolgt erst nach den Prüfungen; die Manifeste im Repository behalten npmjs als Standard. Die Pakete werden je Registry bei der ersten erfolgreichen Veröffentlichung automatisch angelegt. `pnpm check:versions` prüft auch diese Vorgaben für neue Pakete.

Bereits veröffentlichte Versionen werden von `pnpm -r publish` in der jeweiligen Registry übersprungen. Der npmjs-Job veröffentlicht die Pakete **einzeln**: Schlägt eines fehl (zum Beispiel, weil für ein neues Paket noch kein Trusted Publisher existiert), werden die übrigen trotzdem veröffentlicht, und der Job endet am Schluss mit einer Fehlermeldung `npm publish failed for: <Pakete>`. pnpm 12 kennt für `publish` kein `--no-bail`, deshalb die Schleife im Workflow. Bei einem Teilerfolg kann unter **Re-run failed jobs** nur das fehlgeschlagene Registry-Deployment wiederholt werden; bereits veröffentlichte Pakete werden dabei übersprungen.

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
