# Admin-Plugin

`@kieksme/csp-plugin-admin` (Plugin-ID `admin`) stellt eine geschützte JSON-API für Administrations-Module und eine minimale Admin-Oberfläche (Single-Page-App, SPA) unter `/admin` bereit. Die Oberfläche meldet Administratoren per OIDC an und zeigt eine Shell mit Kopfzeile, Konto-Menü und Navigation. Module können optional auf eine eigene PostgreSQL-Datenbank zugreifen (`AdminContext.db`, [Datenbank und Migrationen](#datenbank-und-migrationen)). Module liefern ihre Navigationsabschnitte über den [Browser-Modulvertrag](#browser-modulvertrag) und werden pro Instanz in die SPA gebaut ([Instanz-Build](#instanz-build)). Fachmodule sind [Chats](#modul-chats) (`@kieksme/csp-plugin-admin-chats`, mit Oberfläche) und [Tickets](#modul-tickets) (`@kieksme/csp-plugin-admin-tickets`, mit Oberfläche). Das optionale Plugin `admin-realtime` ergänzt serverseitig einen WebSocket-Hub für Live-Updates unter `/admin/ws` ([Echtzeit-Updates](#echtzeit-updates-adminws)). Die Admin-SPA bietet Modulen über `AdminBrowserContext.subscribe` einen geteilten WebSocket-Client für diese Themen; das Plugin `kuma` nutzt ihn mit einem Statusmonitor ([Admin-Teil von Kuma](#admin-teil-von-kuma)). Eine Statusanzeige der Verbindung in der Shell und ein Hell/Dunkel-Umschalter gibt es in dieser Version nicht.

## Architektur und Pfade

- Das Plugin läuft im bestehenden Fastify-Host der Instanz. Es gibt keinen zusätzlichen Prozess und keinen zusätzlichen Port.
- Alle Routen liegen unter `/admin/api/v1`. Das Plugin selbst liefert `GET /admin/api/v1/me` und `GET /admin/api/v1/modules`; weitere Routen kommen von Admin-Modulen unter `/admin/api/v1/<modul-id>/…`.
- `GET /admin`, `GET /admin/client-config.json` und die statischen Dateien der Oberfläche liegen außerhalb von `/admin/api` (siehe [Oberfläche](#oberfläche)). Ohne das Plugin antwortet jeder `/admin*`-Pfad mit 404 und keine bestehende Route ändert sich.
- Das Plugin ist in `apps/demo` eingetragen (siehe [Demo-Modus](#demo-modus)). In `apps/northstar` und in der Kunden-Vorlage ist es nicht eingetragen; es gehört wie jedes andere Plugin über `csp plugin add @kieksme/csp-plugin-admin` in die Instanz.

## Oberfläche

Die Admin-SPA ist ein eigener Vite-Build (Quellen `packages/plugin-admin/spa/`). Im Paket liegt die Ausgabe in `dist/spa/` (ohne Module), eine Instanz baut sie mit ihren Modulen nach `dist-api/admin/` ([Instanz-Build](#instanz-build)). Der Server des Plugins sucht beim Start in dieser Reihenfolge: `options.assetsDir` von `createAdminPlugin`, wenn gesetzt; sonst `<Arbeitsverzeichnis>/dist-api/admin/`, wenn dort eine `index.html` liegt; sonst das mitgelieferte `dist/spa/`. Es gibt dafür keine Umgebungsvariable. Er liest das gewählte Verzeichnis beim Start einmal in einen In-Memory-Index (relativer Pfad zu Datei und Content-Type) und liefert sie im API-Prozess aus; es gibt keinen zusätzlichen Prozess, keine zusätzliche Server-Abhängigkeit und kein Dateisystem-Lookup pro Anfrage, sodass Pfad-Traversal ausgeschlossen ist. Änderungen an der SPA brauchen deshalb einen Neustart der API (nur in der Entwicklung relevant). Der Content-Type richtet sich nach einer Allowlist der Endungen (`html`, `js`, `css`, `svg`, `png`, `json`, `woff2`, `txt`, sonst `application/octet-stream`). Der öffentliche Browser-Export (`./browser`) des Plugins importiert keinen Code der SPA, sie gelangt also nie in das öffentliche Portal-Bundle ([Bundle-Trennung](#bundle-trennung)).

| Pfad                                                | Antwort                                                                                                         |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `GET`/`HEAD /admin`, `/admin/`, `/admin/index.html` | `index.html` der SPA                                                                                            |
| `/admin/auth/callback`                              | Rückkehrpfad der Anmeldung (`index.html`, die SPA verarbeitet `code` und `state`)                               |
| `/admin/<pfad ohne Punkt im letzten Segment>`       | `index.html` (SPA-Fallback; die SPA zeigt für unbekannte Pfade „Seite nicht gefunden“)                          |
| `/admin/assets/…` und andere Dateien                | statische Datei mit passendem Content-Type; eine fehlende Datei (Punkt im letzten Segment) ergibt 404, nie HTML |
| `/admin/client-config.json`                         | Konfiguration für die SPA, siehe unten                                                                          |
| `/admin/api/…`                                      | nie vom Fallback beantwortet; unbekannte Pfade bleiben 404 hinter dem Wächter                                   |

Andere Methoden als `GET` und `HEAD` auf Nicht-API-Pfaden ergeben 404. Pfad-Traversal (`..`, kodiert, mit Backslash oder NUL) liefert nie Dateien außerhalb des Index, sondern 404 oder `index.html`. Fehlt in allen Verzeichnissen der Suche eine `index.html` (Paket nicht gebaut), startet der Host trotzdem, schreibt beim Start eine `warn`-Meldung mit dem Hinweis, die SPA zu bauen, und `/admin` sowie Pfade darunter außerhalb der API antworten 404; die API und `client-config.json` bleiben unberührt.

Die Oberfläche zeigt im angemeldeten Zustand eine Kopfzeile mit Titel „Administration“ plus Instanzname, im Demo-Modus mit der Kennzeichnung „Demo, synthetische Daten“, und dem Konto-Menü (Menü-Button mit dem Namen aus `/admin/api/v1/me`; das Menü enthält Name, Anbieter und „Abmelden“), die Navigation (unter 768 px Breite hinter einem Menü-Button) mit dem Eintrag „Startseite“ und den Abschnitten der Module und eine Startseite. Ohne Module und ohne Ladefehler zeigt sie den Leerzustand „Noch keine Module installiert“, mit Abschnitten den Satz „Wählen Sie einen Bereich in der Navigation.“. Texte, `lang` und Dokumenttitel folgen der Instanz-Locale (`de-Sie`, `de-Du`, `en`, siehe [Mehrsprachigkeit](i18n.md)); die Texte stehen im Katalog des Plugins unter `admin.ui.*`. Bedienung per Tastatur, Skip-Link, Fokusführung und ein responsives Layout ab 320 px Breite sind Teil der Oberfläche. Die Systemeinstellung `prefers-color-scheme` steuert Hell und Dunkel für die gesamte Shell; es gibt keinen eigenen Umschalter. Die dunklen Werte sind eine eigene Admin-Palette und entsprechen nicht dem dunklen Portal-Theme.

Die SPA hat ein eigenes, schmales Stylesheet mit eigenen hellen und dunklen Farbwerten und folgt nicht `theme.tokens` des Portals: Akzent `--accent` (Blau, `#0b5cad`) und Fehlerfarbe `--danger` (Rot, `#b42318`, im Portal heißt `--danger` ebenfalls so, ist dort aber orange). Der Demo-Hinweis ist eine Information mit Akzentbalken; `--danger` ist Fehlern, dem Hinweis „Sitzung abgelaufen“ und der Demo-Kennzeichnung in der Kopfzeile vorbehalten.

### Konfigurationsendpunkt

`GET /admin/client-config.json` ist unauthentifiziert und gibt der vorgebauten SPA zur Laufzeit ihre Einstellungen. Die Antwort enthält genau diese Felder:

```json
{ "mode": "demo", "locale": "de-Sie", "name": "Service Desk" }
```

```json
{
  "mode": "oidc",
  "locale": "en",
  "name": "Service Desk",
  "issuer": "https://sso.example.invalid/realms/portal",
  "clientId": "csp-admin",
  "scope": "openid profile"
}
```

- `locale` ist die Instanz-Locale (`CSP_LOCALE`), `name` der Instanzname (`CSP_NAME`, für Kopfzeile und Dokumenttitel), `issuer` der konfigurierte oder bei Entra abgeleitete Issuer, `clientId` die Client-ID (`CSP_ADMIN_OIDC_CLIENT_ID`).
- `scope` wird serverseitig berechnet: `openid profile`, nur bei Preset `entra` zusätzlich `offline_access` (Voraussetzung für Refresh-Tokens), und der API-Scope. Bei `entra` ist das `<audience>/<scope>` (Standard: `Admin.Access` und die Client-ID als Audience), bei `keycloak` und `generic` der konfigurierte `CSP_ADMIN_OIDC_SCOPE`, falls gesetzt, sonst keiner. Das Entra-Format ist aus der Entra-Dokumentation abgeleitet und nicht gegen einen echten Mandanten geprüft.
- Die Antwort enthält keine Geheimnisse, keine Rollen oder erlaubten Benutzer, keine Audience, kein Preset und keine Tenant-ID als eigene Felder.
- Der Endpunkt nutzt dieselbe Rate-Limit-Funktion je Client-IP wie der Wächter (derselbe Zähler, `CSP_ADMIN_RATE_LIMIT_PER_MINUTE`); bei Überschreitung antwortet er mit 429 und `Retry-After`. Er trägt die Admin-Header (restriktive CSP, `no-store`, `noindex`). Es gibt keine neuen Umgebungsvariablen. Der Endpunkt hat Vorrang vor dem Fallback; eine Datei `client-config.json` im Asset-Verzeichnis überlagert ihn nie.

## Anmeldung im Browser

Die SPA meldet im OIDC-Modus per Authorization Code Flow mit PKCE (`S256`) an. Sie nutzt dafür die Bibliothek `oidc-client-ts` (Apache-2.0), die im SPA-Build gebündelt ist und keine Laufzeitabhängigkeit des Servers ist. Gegenüber `@azure/msal-browser` ist sie anbieterneutral (Entra, Keycloak, generisches OIDC); Entra-Spezifika wie Broker oder Claims-Challenge entfallen.

- **Ablauf:** Der Klick auf „Anmelden“ leitet mit `redirect_uri = <origin>/admin/auth/callback` zum Identitätsanbieter. Auf `/admin/auth/callback` tauscht die SPA den Code gegen Tokens, entfernt `code` und `state` per `history.replaceState` aus der Adresszeile und öffnet die Startseite. Eine Fehlerantwort des Anbieters oder ein fehlgeschlagener Austausch ergibt „Anmeldung fehlgeschlagen“ mit „Erneut anmelden“.
- **Kein Passwortformular:** Die SPA enthält kein Eingabefeld. Es gibt genau eine Anmelde-Aktion, die Weiterleitung.
- **Token-Speicher:** Benutzer-Token (Access-, ID- und Refresh-Token) und Anmeldezustand (PKCE-Verifier, `state`) liegen in `sessionStorage` (tab-gebunden; die Bibliothek würde den Anmeldezustand standardmäßig in `localStorage` ablegen, das wird ausdrücklich überschrieben), nie in `localStorage`. Vorteil: Ein Neuladen des Tabs behält die Sitzung ohne neue Weiterleitung, das Refresh-Token bleibt nutzbar. Nachteil: Per XSS sind die Tokens lesbar; das mindert die strikte SPA-CSP (`script-src 'self'`, kein Inline-Code, keine fremden Hosts). Ein reiner In-Memory-Speicher wäre sicherer, würde aber nach jedem Neuladen eine Anmeldung beim Anbieter verlangen und das Refresh-Token verlieren; das wurde bewusst nicht gewählt. Das Access-Token (nicht das ID-Token) wird als `Authorization: Bearer` an `/admin/api/v1/*` gesendet und nie protokolliert oder in URLs abgelegt. Das Demo-Token liegt nur im Arbeitsspeicher; nach einem Neuladen ist im Demo-Modus eine neue Demo-Anmeldung nötig.
- **Erneuern:** Die Bibliothek erneuert das Access-Token vor dem Ablauf automatisch (`automaticSilentRenew`) per Refresh-Token-Grant, soweit der Anbieter ein Refresh-Token ausstellt. Es gibt keine iframe-Erneuerung (die CSP erlaubt keine Frames). Fehlt das Refresh-Token, schlägt die Erneuerung fehl oder antwortet die API mit 401, verwirft die SPA die lokale Sitzung und zeigt die Anmeldeseite mit dem Hinweis „Sitzung abgelaufen“.
- **Abmelden:** Die lokale Sitzung wird entfernt und die SPA leitet zum `end_session_endpoint` des Anbieters weiter (mit `id_token_hint` und `post_logout_redirect_uri = <origin>/admin/`). Bietet der Anbieter keinen Logout an oder schlägt der Aufruf fehl, wird nur lokal abgemeldet und die Anmeldeseite gezeigt. Im Demo-Modus gibt es nur das lokale Abmelden.
- **Fehlerzustände** mit eigener Überschrift, Erklärtext und passender Aktion: Konfiguration nicht ladbar (`client-config.json` nicht abrufbar, 5xx, Netzwerkfehler): „Konfiguration nicht ladbar“ mit „Erneut versuchen“. Konfiguration geladen, aber ungültig, unvollständig oder mit unbekanntem `mode` (zum Beispiel `oidc` ohne Issuer oder Client-ID, nicht-`https:`-Issuer): „Anmeldung nicht eingerichtet“, **ohne** Anmelde-Button und ohne Wiederholen. Nach der Anmeldung: 403 von `/me` („Kein Zugriff“, nur Abmelden, keine Shell-Inhalte); 503 oder nicht erreichbare Metadaten beziehungsweise nicht erreichbarer Token-Endpoint („Anmeldung derzeit nicht verfügbar“, „Erneut versuchen“); 429 („Zu viele Anfragen“, „Erneut versuchen“); Netzwerkfehler (allgemeiner Fehler, „Erneut versuchen“); 401 (siehe Erneuern). Fehlertexte enthalten keine Token- oder Claim-Inhalte.
- **Grenzen:** Ein Neuladen in einem neuen Tab oder nach Schließen des Tabs verlangt eine neue Anmeldung (`sessionStorage` ist tab-gebunden). Discovery und Token-Endpoint müssen dieselbe Origin wie der Issuer haben, weil die SPA-CSP `connect-src` auf `'self'` und die Issuer-Origin beschränkt (Entra und Keycloak erfüllen das). Nur wenn die Konfiguration nicht ladbar ist, nutzt die SPA für ihre Texte die Standard-Locale `de-Sie`.

## Anmeldung, Schutz und Header

Die Anmeldung erfolgt ausschließlich über OpenID Connect (OIDC). Es gibt weder lokale Passwörter noch Sitzungs-Cookies. Der Client sendet ein Access-Token im Header `Authorization: Bearer <token>`; Query-Parameter und Cookies werden nicht gelesen.

### Wächter

Ein Hook auf Wurzelebene schützt jede Anfrage, deren Pfad `/admin/api` ist oder mit `/admin/api/` beginnt. Der Vergleich ignoriert Groß-/Kleinschreibung, Query-String und Prozent-Kodierung und gilt auch für unbekannte Pfade. Damit sind auch Routen geschützt, die ein Modul oder Plugin direkt auf der Fastify-Instanz unter diesem Präfix registriert. Reihenfolge je Anfrage:

1. Ratenbegrenzung (429 mit `Retry-After`).
2. `Authorization: Bearer <token>` lesen; fehlt der Header oder ist er fehlerhaft: 401 mit `WWW-Authenticate: Bearer`.
3. Token prüfen: jedes Tokenproblem ergibt dieselbe allgemeine 401-Antwort, ohne Hinweis auf den Grund.
4. Berechtigung prüfen: gültiger, aber nicht berechtigter Benutzer erhält 403.
5. Identität an die Anfrage hängen.

Ist der Identitätsanbieter nicht erreichbar oder liefert er unbrauchbare Daten, antwortet der Wächter mit 503 (nicht mit 401 und nicht berechtigt). Die Ursache wird ohne Token-Inhalt auf Stufe `warn` protokolliert. Tokens und der `Authorization`-Header werden nie protokolliert.

### Token-Prüfung

- Signatur mit `jose`; erlaubte Algorithmen sind `RS256`, `PS256` und `ES256` (nie `none` oder HMAC).
- `iss` entspricht exakt dem konfigurierten (oder bei Entra abgeleiteten) Issuer, `aud` der konfigurierten Audience. `exp`, `iat` und `sub` sind Pflicht, bei Entra zusätzlich `tid` und `oid`. Die Zeitabweichung beträgt höchstens 60 Sekunden.
- Entra: `tid` entspricht der konfigurierten Tenant-ID und `oid` ist eine GUID.
- Ist ein Scope gefordert (Entra: Standard `Admin.Access`), muss `scp` (Entra) beziehungsweise `scope` (andere) als durch Leerzeichen getrennter String den Scope enthalten. Ein fehlender Scope ergibt 401, weil das Token nicht für diese API ausgestellt wurde.
- Schlüssel kommen aus der OIDC-Discovery: `<issuer>/.well-known/openid-configuration` wird beim ersten Zugriff über den `fetch` des Hosts geladen. Das Dokument muss denselben `issuer` und eine `https:`-`jwks_uri` enthalten. Erfolge werden etwa eine Stunde, Fehler etwa 30 Sekunden zwischengespeichert, damit ein Ausfall nicht mit Anfragen überlastet wird. Der Start kontaktiert den Anbieter nicht. Schlüsselwechsel werden über das Verhalten von `jose` bei unbekannter `kid` (mit Abkühlzeit) übernommen.

### Berechtigung

Die Identitäts-ID ist bei Entra die `oid`, sonst `sub`. Zugriff regelt eine Abbildung von Gruppen oder Rollen auf drei Rollen: `CSP_ADMIN_ROLE_MAP` ist ein JSON-Objekt, das einen Wert aus dem Rollen- oder Gruppen-Claim (`CSP_ADMIN_OIDC_ROLES_CLAIM`) einer CSP-Rolle zuordnet, zum Beispiel `{"ops-view":"viewer","ops-config":"configurator","ops-admin":"operator"}`. Ohne Treffer gibt es keinen Zugang (403). Trägt jemand mehrere zugeordnete Werte, zählt die höchste Rolle.

| Rolle          | Darf                                                                                     |
| -------------- | ---------------------------------------------------------------------------------------- |
| `viewer`       | lesen (`GET`, `HEAD`)                                                                    |
| `configurator` | zusätzlich Konfiguration ändern (Module mit `writeRole: 'configurator'`)                 |
| `operator`     | zusätzlich Aktionen ausführen, etwa Chats übernehmen (Standard für schreibende Anfragen) |

Die Rollen sind geordnet (`viewer` < `configurator` < `operator`), eine höhere schließt die niedrigeren ein. Der Server prüft die Rolle bei jeder Anfrage: Lesen verlangt `viewer`, jede andere Methode die `writeRole` des Moduls (Standard `operator`). Module sehen nur die Rolle in `AdminIdentity.role`, nie Gruppennamen. Bei Entra liefert `roles` App-Rollen, `groups` bei sehr vielen Gruppen nur einen Verweis (Overage) statt der Liste; das Plugin liest ausschließlich, was im Token steht, und ruft kein Graph auf. Bei Keycloak kommen Gruppen nur über einen Group-Membership-Mapper ins Token, sonst Realm-Rollen verwenden. Der Rollen-Claim muss ein Array aus Strings sein, jeder andere Typ zählt als „keine Rollen“. Pfadsegmente werden nur gegen eigene Eigenschaften geprüft.

### Ratenbegrenzung

Alle Anfragen unter `/admin/api/` werden vor der Token-Prüfung je Client-IP (`request.ip`) gezählt, auch abgelehnte. Das Fenster beträgt eine Minute, das Limit steht in `CSP_ADMIN_RATE_LIMIT_PER_MINUTE`. Der Zähler liegt im Speicher des API-Prozesses; die Zahl verfolgter Clients ist begrenzt (abgelaufene Fenster werden entfernt, bei Bedarf der älteste Eintrag). Bei mehreren API-Replikas zusätzlich am Gateway limitieren. Ohne `CSP_TRUST_PROXY=true` sehen alle Clients hinter einem Proxy dieselbe IP und teilen sich einen Zähler.

### Antwort-Header

Jede Antwort für `/admin` und `/admin/*` (auch 401, 403, 404, 429, 503) trägt:

| Header                    | Wert                                                                              |
| ------------------------- | --------------------------------------------------------------------------------- |
| `X-Frame-Options`         | `DENY`                                                                            |
| `Content-Security-Policy` | `default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'` |
| `X-Robots-Tag`            | `noindex, nofollow`                                                               |
| `Cache-Control`           | `no-store`                                                                        |
| `Referrer-Policy`         | `no-referrer`                                                                     |

Antworten, die die SPA ausliefern (`index.html`, der Fallback und statische Dateien), tragen stattdessen die SPA-CSP; alle übrigen Header der Tabelle gelten auch für sie:

```text
default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self' <Issuer-Origin>; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
```

Die Issuer-Origin steht nur im OIDC-Modus in `connect-src`. Es gibt kein `unsafe-inline`, kein `unsafe-eval` und keine weiteren externen Hosts. Die restriktive CSP aus der Tabelle behalten API-Antworten, Fehlerantworten, `client-config.json` und der 404 für fehlende Dateien. Der Vergleich arbeitet auf Pfadsegmenten; `/administrator` ist nicht betroffen. Andere Antworten bleiben unverändert.

## `GET /admin/api/v1/me`

Antwort 200 mit genau diesen Feldern:

```json
{ "id": "…", "name": "…", "provider": "entra", "role": "operator", "oid": "…" }
```

`role` ist `viewer`, `configurator` oder `operator` (die höchste zugeordnete Rolle). `provider` ist `entra`, `keycloak`, `oidc` (Preset `generic`) oder `demo`. `oid` erscheint nur bei Entra, `demo: true` nur bei der Demo-Identität. `name` ist der Claim `name`, sonst `preferred_username`, sonst ein lokalisierter Standardname; auf 200 Zeichen gekürzt. Die Antwort enthält weder Token noch Claims, Scopes, Gruppen oder Ablaufzeit.

## Konfiguration

Alle Variablen werden zur Laufzeit am API-Host gelesen und sind rein serverseitig. Sie gehören nie zu `publicConfig` oder zum Browser-Bundle. Leere Strings zählen als nicht gesetzt. Die Werte werden beim Start in `createServer` geprüft, bevor Routen entstehen.

| Variable                          | Zweck                                                                                            | Pflicht                                             | Standard                                                               | Grenzen und Regeln                                                         | Zuordnung       |
| --------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------- | --------------- |
| `CSP_ADMIN_OIDC_PRESET`           | Anbieter-Preset                                                                                  | ja, sobald ein Identitätsanbieter konfiguriert wird | keiner                                                                 | `entra`, `keycloak` oder `generic`                                         | Runtime, Server |
| `CSP_ADMIN_OIDC_TENANT_ID`        | Entra-Tenant; Issuer wird zu `https://login.microsoftonline.com/<tenant>/v2.0`                   | ja bei `entra`                                      | keiner                                                                 | GUID; bei `keycloak` und `generic` verboten                                | Runtime, Server |
| `CSP_ADMIN_OIDC_ISSUER`           | Issuer-URL, zum Beispiel die Keycloak-Realm-URL                                                  | ja bei `keycloak` und `generic`                     | keiner                                                                 | nur `https:`, ohne Zugangsdaten, Query und Fragment; bei `entra` verboten  | Runtime, Server |
| `CSP_ADMIN_OIDC_CLIENT_ID`        | OIDC-Client-ID                                                                                   | ja                                                  | keiner                                                                 | nicht leer                                                                 | Runtime, Server |
| `CSP_ADMIN_OIDC_AUDIENCE`         | erwarteter `aud`-Wert                                                                            | nein                                                | Client-ID                                                              | nicht leer                                                                 | Runtime, Server |
| `CSP_ADMIN_OIDC_SCOPE`            | Scope, den das Token tragen muss                                                                 | nein                                                | `entra`: `Admin.Access`; andere Presets: keiner (keine Scope-Prüfung)  | ein Scope ohne Leerzeichen                                                 | Runtime, Server |
| `CSP_ADMIN_OIDC_ROLES_CLAIM`      | Punkt-getrennter Pfad zum Rollen- oder Gruppen-Claim                                             | nein                                                | `entra`: `roles`; `keycloak`: `realm_access.roles`; `generic`: `roles` | keine leeren Segmente; `__proto__`, `constructor` und `prototype` verboten | Runtime, Server |
| `CSP_ADMIN_ROLE_MAP`              | JSON-Objekt: Rollen- oder Gruppenwert zu `viewer`, `configurator` oder `operator`                | ja (außer Demo)                                     | keiner                                                                 | gültiges JSON, 1 bis 100 Einträge, Schlüssel 1 bis 200 Zeichen             | Runtime, Server |
| `CSP_ADMIN_RATE_LIMIT_PER_MINUTE` | Anfragen je Client und Minute unter `/admin/api/*`                                               | nein                                                | `120`                                                                  | ganze Zahl von 1 bis 10000                                                 | Runtime, Server |
| `CSP_ADMIN_DATABASE_URL`          | PostgreSQL-Verbindung für Admin-Module ([Datenbank und Migrationen](#datenbank-und-migrationen)) | nein                                                | keiner (kein Datenbankzugriff)                                         | URL mit Schema `postgres://` oder `postgresql://`; Runtime-Secret          | Runtime, Server |

### Startregeln

- Der Demo-Modus ist nur aktiv, wenn `CSP_DEMO=true` gilt **und** keine Variable `CSP_ADMIN_OIDC_*` gesetzt ist. Er braucht keine weitere Admin-Variable.
- In jedem anderen Fall ist die vollständige Konfiguration Pflicht: Preset, das passende Tenant oder Issuer, Client-ID und `CSP_ADMIN_ROLE_MAP`. Fehlt der Identitätsanbieter oder die Rollenabbildung, bricht der Start des API-Hosts mit einer Fehlermeldung ab, die die Variable nennt (fail closed).
- Demo plus irgendein Wert in `CSP_ADMIN_OIDC_*` verlangt ebenfalls die vollständige Konfiguration.
- `CSP_ADMIN_DATABASE_URL` ist immer optional. Ein gesetzter Wert wird auch im Demo-Modus geprüft: eine URL ohne Schema `postgres:` oder `postgresql:` (oder ein Wert, der keine URL ist) bricht den Start ab. Die Fehlermeldung nennt nur den Variablennamen und die Regel, nie den Wert.

Beispiel (Keycloak, synthetische Werte):

```sh
CSP_ADMIN_OIDC_PRESET=keycloak
CSP_ADMIN_OIDC_ISSUER=https://sso.example.invalid/realms/portal
CSP_ADMIN_OIDC_CLIENT_ID=csp-admin
CSP_ADMIN_ROLE_MAP='{"portal-admin":"operator","portal-reader":"viewer"}'
# optional
CSP_ADMIN_RATE_LIMIT_PER_MINUTE=120
```

## Datenbank und Migrationen

Admin-Module, die Daten speichern, nutzen eine eigene PostgreSQL-Datenbank. Der Zugriff ist optional und kommt aus `CSP_ADMIN_DATABASE_URL`. Er ist unabhängig vom Support-Speicher (`CSP_CHAT_DATABASE_URL`): eigener Pool, eigener Advisory-Lock, keine gemeinsame Verbindung. Die URL ist ein Runtime-Secret; Benutzer, Schema und Rechte stehen in [Sicherheit und Daten](security.md#admin-api), der Betrieb in [Deployment](deployment.md#admin-datenbank-betreiben).

### Verhalten

| Zustand                                 | `ctx.admin.db` | `ctx.admin.demo` | Verhalten                                                                                                                                 |
| --------------------------------------- | -------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| URL gesetzt, kein Demo-Modus            | Objekt         | `false`          | Pool mit höchstens 5 Verbindungen (Verbindungs-Timeout 10 s, Statement-Timeout 15 s); beim Start prüft `SELECT 1` die Verbindung.         |
| URL nicht gesetzt                       | `undefined`    | je nach Modus    | Kein Pool, kein Verbindungsversuch. Das Portal startet unverändert.                                                                       |
| `CSP_DEMO=true`, auch mit gesetzter URL | `undefined`    | `true`           | Die URL wird ignoriert (Warnung ohne Wert), damit ein Demo-Server nie an eine echte Datenbank gelangt. Module liefern synthetische Daten. |

- **Startfehler:** Eine nicht erreichbare Datenbank oder eine fehlgeschlagene Migration bricht den Start ab. Die Meldung ist generisch („Admin database is not reachable“, „Admin migration `<modul>/<version>` failed“), optional mit Fehlercode (`ECONNREFUSED`, `28P01`). Weder Meldung noch Log noch `cause` enthalten URL, Host oder Passwort; der ursprüngliche Fehler wird nicht durchgereicht.
- **Beenden:** Beim Schließen des Servers (`onClose`) wird der Pool beendet. Scheitert die Prüfung beim Start, wird der Pool vor dem Fehler beendet.

### Zugriff über `AdminDatabase`

- `db.query(text, params?)` führt eine parametrisierte Abfrage aus und liefert `{ rows, rowCount }`. Werte immer als Parameter (`$1`, `$2`) übergeben, nie in den SQL-Text einsetzen.
- `db.transaction(fn)` holt einen Client, führt `BEGIN` aus und ruft `fn(client)` auf. Bei Erfolg folgt `COMMIT`, bei einem Fehler `ROLLBACK`; der ursprüngliche Fehler wird weitergeworfen. Der Client wird immer freigegeben (nach einem fehlgeschlagenen Rollback verworfen).
- `db.health()` führt `SELECT 1` mit einer Frist von 2 Sekunden aus und liefert `{ ok: true }` oder `{ ok: false }`. Der Aufruf wirft nie und enthält weder Fehlertext noch Host noch Zugangsdaten. Es gibt keinen HTTP-Endpunkt dafür.
- `ctx.admin.requireDb(module)` liefert `db` oder wirft `StorageNotConfiguredError` (`code = 'storage_not_configured'`). Der Typwächter `isStorageNotConfigured(err)` prüft den `code` und nicht `instanceof`, weil Pakete eigene SDK-Kopien haben können.

### Kein Speicher: HTTP 503

Wirft eine Route eines Admin-Moduls `StorageNotConfiguredError`, antwortet das Admin-Plugin mit **503** und `{ "error": "…" }`. Der Text ist lokalisiert: „Speicher nicht konfiguriert. …“ (`de-Sie`, `de-Du`) beziehungsweise „Storage not configured. …“ (`en`). Der Fehlerbehandler gilt nur im Scope des Moduls; alle anderen Fehler laufen wie bisher durch den Core-Fehlerbehandler. Wächter, Antwort-Header und `GET /admin/api/v1/me` bleiben unverändert, andere Module sind nicht betroffen.

### Migrationen

Ein Modul übergibt seine Migrationen in `setup` an `db.migrate(module, migrations)`:

```ts
import type { AdminMigration, ServerPlugin } from '@kieksme/csp-sdk';

// Vorwärts-Migrationen: Version positiv und aufsteigend, nie nachträglich ändern.
const migrations: AdminMigration[] = [
  {
    version: 1,
    name: 'create notes',
    sql: 'CREATE TABLE admin_notes (id uuid PRIMARY KEY, body text NOT NULL)',
  },
  {
    version: 2,
    name: 'add author',
    sql: 'ALTER TABLE admin_notes ADD COLUMN author text',
  },
];

export default {
  id: 'admin-notes',
  sdkVersion: cspPlugin.sdkVersion,
  requires: ['admin'],
  configSchema,
  async setup(ctx) {
    // Ohne URL und im Demo-Modus ist db undefined: keine Migration, das Portal startet trotzdem.
    // Die Route ruft requireDb erst bei einer Anfrage auf und antwortet dann mit 503.
    const db = ctx.admin!.db;
    if (db) await db.migrate('notes', migrations);
    await ctx.admin!.registerModule({
      id: 'notes',
      routes(scope) {
        scope.get('/', async () => {
          const { rows } = await ctx
            .admin!.requireDb('notes')
            .query('SELECT id, body FROM admin_notes ORDER BY id');
          return { notes: rows };
        });
      },
    });
  },
} satisfies ServerPlugin;
```

Regeln des Migrationsrunners:

- **Eingabe:** `module` entspricht `^[a-z][a-z0-9-]*$`; `version` ist eine positive ganze Zahl, innerhalb der Liste streng aufsteigend; `name` und `sql` sind nicht leer. Sonst wirft `migrate` vor jedem Datenbankzugriff.
- **Zeitpunkt und Reihenfolge:** Migrationen werden sofort beim Aufruf angewendet. Die Reihenfolge ergibt sich aus der Reihenfolge der `migrate`-Aufrufe (Plugin-Einrichtungsreihenfolge) und innerhalb eines Moduls aus der Version. Ein zweiter Aufruf für denselben Modulnamen im selben Prozess wirft einen Fehler.
- **Versionstabelle:** `csp_admin_migrations` mit `module`, `version`, `name`, `checksum` (SHA-256 hex von `sql`), `applied_at`; Primärschlüssel `(module, version)`. Sie wird per `CREATE TABLE IF NOT EXISTS` angelegt und liegt unqualifiziert im ersten Schema des `search_path` des Datenbankbenutzers. Der Code legt weder Schemas noch Benutzer an.
- **Idempotenz:** Bereits angewendete Versionen werden übersprungen, ein zweiter Start ändert nichts. Ausstehende Versionen werden aufsteigend angewendet, auch wenn sie unter der höchsten angewendeten liegen. In der Datenbank vorhandene, im Code nicht mehr bekannte Versionen werden ignoriert; ein Rollback des Codes wird nicht blockiert.
- **Prüfsumme:** Weicht das `sql` einer bereits angewendeten Version von der gespeicherten Prüfsumme ab, wirft `migrate` einen Fehler mit Modul und Version („changed after it was applied“) und wendet für das Modul nichts weiter an. Angewendete Migrationen nie ändern, sondern eine neue Version anlegen.
- **Atomarität:** Alle ausstehenden Migrationen eines Moduls laufen zusammen mit ihren Einträgen in der Versionstabelle in einer Transaktion. Schlägt eine fehl, bleibt weder eine Tabelle noch ein Eintrag zurück und der Start bricht ab. Das SQL darf deshalb keine eigenen Transaktionsbefehle und keine Anweisungen enthalten, die nicht in einer Transaktion laufen (zum Beispiel `CREATE INDEX CONCURRENTLY`).
- **Advisory-Lock:** Der Runner hält während der Prüfung und Anwendung den transaktionsgebundenen Lock `pg_advisory_xact_lock(724190347, 1)`. Er wartet, statt zu scheitern, und wird mit Commit oder Rollback frei. Nach Erhalt des Locks liest der Runner die Versionstabelle neu; parallele Starts mehrerer Replikas wenden nichts doppelt an. Der Schlüssel unterscheidet sich vom Lock des Support-Speichers.
- **Timeout:** Migrationen laufen mit `statement_timeout` von 120 Sekunden (`SET LOCAL`), der Pool-Standard von 15 Sekunden gilt nicht für sie.

## Identitätsanbieter einrichten

Die Registrierung beim Anbieter erfolgt manuell; das Plugin legt nichts an.

### Microsoft Entra ID

1. App-Registrierung für die Admin-API anlegen (nur der eigene Tenant). Tenant-ID in `CSP_ADMIN_OIDC_TENANT_ID`, Anwendungs-ID in `CSP_ADMIN_OIDC_CLIENT_ID`.
2. Unter „Eine API verfügbar machen“ den Anwendungs-ID-URI vergeben und den Scope `Admin.Access` anlegen. Als Access-Token-Version `2` festlegen (`requestedAccessTokenVersion: 2` im Manifest), damit der Issuer `https://login.microsoftonline.com/<tenant>/v2.0` lautet. Die Audience ist standardmäßig die Client-ID; trägt das Token den Anwendungs-ID-URI als `aud`, `CSP_ADMIN_OIDC_AUDIENCE` entsprechend setzen.
3. Berechtigung: entweder eine App-Rolle (zum Beispiel `portal-admin`) definieren, Benutzern oder Gruppen zuweisen und in `CSP_ADMIN_ROLE_MAP` einer CSP-Rolle zuordnen (App-Rollen kommen im Claim `roles`).
4. Redirect-URIs für die Admin-SPA: Plattform „Single-Page-Anwendung“ hinzufügen (Authorization Code Flow mit PKCE, kein Client-Geheimnis), Redirect-URI `https://<host>/admin/auth/callback` und Abmelde-URL `https://<host>/admin/` eintragen. Unter „API-Berechtigungen“ die delegierte Berechtigung `Admin.Access` für die eigene API erteilen (Admin-Zustimmung nach Bedarf). Refresh-Tokens für SPAs sind bei Entra befristet; läuft die Sitzung ab, verlangt die SPA eine neue Anmeldung.

Die Entra-Werte dieses Plugins sind unabhängig von `CSP_ENTRA_*` des Support-Profils. Sovereign Clouds werden nicht unterstützt.

### Keycloak

1. Realm anlegen oder verwenden; die Realm-URL (`https://<host>/realms/<realm>`) ist `CSP_ADMIN_OIDC_ISSUER`.
2. Client anlegen und die Client-ID in `CSP_ADMIN_OIDC_CLIENT_ID` eintragen.
3. Realm-Rolle (zum Beispiel `portal-admin`) anlegen, Benutzern zuweisen und in `CSP_ADMIN_ROLE_MAP` einer CSP-Rolle zuordnen. Der Standard-Rollenpfad ist `realm_access.roles`.
4. Für die Admin-SPA den Client als öffentlichen Client (kein Client-Geheimnis) mit „Standard flow“ und PKCE-Methode `S256` einrichten. „Valid redirect URIs“: `https://<host>/admin/auth/callback`; „Valid post logout redirect URIs“: `https://<host>/admin/`; „Web origins“: `https://<host>`.
5. Audience-Mapper am Client einrichten, damit `aud` die Client-ID (oder den Wert aus `CSP_ADMIN_OIDC_AUDIENCE`) enthält. Soll ein Scope geprüft werden, diesen als Client-Scope bereitstellen und `CSP_ADMIN_OIDC_SCOPE` setzen.

### Generisches OIDC

`CSP_ADMIN_OIDC_PRESET=generic` mit Issuer-URL und Client-ID genügt für jeden Anbieter mit Discovery-Dokument und signierten JWT-Access-Tokens (`RS256`, `PS256` oder `ES256`). Rollen oder Gruppen werden über `CSP_ADMIN_OIDC_ROLES_CLAIM` (Standard `roles`) gelesen. Claim-Namen, die selbst Punkte oder URLs enthalten, werden nicht unterstützt. Opake Tokens und Introspektion sind nicht Teil des Plugins. Für die Admin-SPA muss der Anbieter einen öffentlichen Client mit Authorization Code Flow und PKCE `S256` anbieten. Als Redirect-URI `https://<host>/admin/auth/callback` und als Abmelde-Weiterleitung `https://<host>/admin/` eintragen; Discovery und Token-Endpoint müssen dieselbe Origin wie der Issuer haben. Ein `end_session_endpoint` ist optional (ohne ihn meldet die SPA nur lokal ab).

## `GET /admin/api/v1/modules`

Antwort 200 mit den IDs der registrierten Server-Module (`AdminContext.registerModule`), in Registrierungsreihenfolge, hinter dem Wächter:

```json
{ "modules": ["example"] }
```

Die SPA fragt die Liste nach `/me` ab und markiert damit Abschnitte, deren Server-Modul fehlt („Modul nicht konfiguriert“). Schlägt die Abfrage fehl, gilt dieselbe Fehlerbehandlung wie bei `/me`. `modules` ist wie `me` eine reservierte Modul-ID.

## Entwicklungsmodus

Die SPA ist ein Build-Artefakt ohne eigenen Dev-Server. Lokal zuerst `pnpm build` ausführen (erzeugt `packages/plugin-admin/dist/spa/` und `apps/demo/dist-api/admin/`), dann `pnpm dev:api` starten und `http://localhost:3001/admin/` öffnen. Die Oberfläche läuft im API-Prozess; der Vite-Dev-Server auf Port 5173 kennt `/admin` nicht. Nach Änderungen an der SPA ist erneut `pnpm build` und ein Neustart der API nötig (der Index wird beim Start gelesen); für `apps/demo` genügt `pnpm --filter csp-demo build` (baut `dist-api/admin/` neu). Die Redirect-URI im Entwicklungsmodus ist `http://localhost:3001/admin/auth/callback`; als Demo-Login braucht es keinen Anbieter.

## Demo-Modus

Die Beispiel-Instanz `apps/demo` enthält das Plugin (Paket `@kieksme/csp-plugin-admin`, `portal.plugins.json`, `portal.server.ts` und `portal.browser.ts`). Die Startwege im Einzelnen: `pnpm dev:api` lädt `.env.development` mit `CSP_DEMO=true` und ohne `CSP_ADMIN_OIDC_*` (Demo-Login unter `http://localhost:3001/admin/` nach `pnpm build`); die Playwright-Server (Ports 3001 und 3017) laufen mit `CSP_DEMO=true` im Demo-Modus; `start:api` und jede Produktions-Demo brauchen entweder `CSP_DEMO=true` oder die vollständige `CSP_ADMIN_OIDC_*`-Konfiguration samt Berechtigungsregel. Mit `CSP_DEMO=false` ohne Identitätsanbieter bricht der Start wegen der Fail-closed-Regel mit einer Fehlermeldung ab, die `CSP_ADMIN_OIDC_PRESET` nennt (das ist gewollt). Der Ausweg ist Demo-Modus, ein Identitätsanbieter oder `csp plugin remove @kieksme/csp-plugin-admin`. `apps/demo/.env.example` enthält einen auskommentierten OIDC-Beispielblock mit synthetischen Werten.

Mit `CSP_DEMO=true` und ohne `CSP_ADMIN_OIDC_*` startet das Plugin ohne Identitätsanbieter. Das einzige akzeptierte Token ist das feste Literal `csp-demo-admin` (Konstante `ADMIN_DEMO_TOKEN` im Server-Export). Es ergibt die gekennzeichnete synthetische Identität `{ id: "demo-admin", name, provider: "demo", role: "operator", demo: true }` (`name` ist lokalisiert, englisch „Demo admin (synthetic)“). Beim Start schreibt das Plugin eine `warn`-Meldung. Echte JWTs und alle anderen Werte ergeben 401. Ist ein `CSP_ADMIN_OIDC_*`-Wert gesetzt, ist das Literal ein ungültiges Token. Die SPA zeigt im Demo-Modus einen dauerhaft sichtbaren Demo-Hinweis und statt der OIDC-Anmeldung einen als „Demo-Anmeldung (synthetisch)“ beschrifteten Button und in der Kopfzeile „Demo, synthetische Daten“; das Literal liegt dafür in der gemeinsamen Datei `src/demo-token.ts` und ist damit im SPA-Bundle enthalten (es ist ohnehin öffentlich bekannt und wird nur im Demo-Modus akzeptiert).

**`CSP_DEMO` niemals in Produktion setzen.** Das Demo-Token ist öffentlich bekannt und gewährt vollen Admin-Zugriff auf die API.

## Modulvertrag

Module sind eigene Pakete (`csp-plugin-admin-*`) oder Admin-Teile bestehender Plugins. Der Vertrag liegt im SDK (`@kieksme/csp-sdk`); dieser Abschnitt beschreibt die Serverseite, der Browser-Teil steht unter [Browser-Modulvertrag](#browser-modulvertrag).

```ts
import type { ServerPlugin } from '@kieksme/csp-sdk';

export default {
  id: 'admin-example',
  sdkVersion: cspPlugin.sdkVersion,
  // Bindend: `requires` bei reinen Admin-Modulen, `optionalRequires` bei Plugins mit optionalem Admin-Teil.
  requires: ['admin'],
  configSchema,
  async setup(ctx) {
    await ctx.admin!.registerModule({
      id: 'example',
      routes(scope) {
        // Pfad: GET /admin/api/v1/example/who
        scope.get('/who', async (request) => ctx.admin!.identity(request));
      },
    });
  },
} satisfies ServerPlugin;
```

- `requires: ['admin']` erzwingt das Admin-Plugin. Mit `optionalRequires: ['admin']` ist es nur eine Ladereihenfolge: ist `admin` in der Plugin-Liste, wird es zuerst eingerichtet; fehlt es, wird die ID ignoriert und `ctx.admin` ist `undefined`. `optionalRequires` muss in Manifest und Exporten übereinstimmen, wie `requires`.
- Plugins mit optionalem Admin-Teil prüfen in `setup` `if (ctx.admin)`; erst dann registrieren sie ein Modul.
- `ctx.admin.registerModule({ id, routes })` ist nur während `setup` möglich. Die ID muss `^[a-z][a-z0-9-]*$` entsprechen, darf nicht `me` oder `modules` sein und muss eindeutig sein, sonst wird ein Fehler geworfen. `routes` erhält eine gekapselte Fastify-Instanz mit dem Präfix `/admin/api/v1/<id>`; ein Modul kann nur Routen unterhalb seines Präfixes anlegen.
- `ctx.admin.modules.has(id)` ist wahr, sobald das Modul registriert ist.
- `ctx.admin.identity(request)` liefert die Identität des Wächters; außerhalb einer geschützten Anfrage wirft der Aufruf einen Fehler.
- `ctx.admin.db` ist der optionale Datenbankzugriff (`AdminDatabase`), `ctx.admin.demo` zeigt den Demo-Modus an und `ctx.admin.requireDb(module)` liefert `db` oder wirft `StorageNotConfiguredError`. Details: [Datenbank und Migrationen](#datenbank-und-migrationen).
- `ctx.admin.publish(topic, payload)` veröffentlicht ein Ereignis auf einem registrierten Thema. Mit installiertem `admin-realtime` verteilt der Hub es an die Abonnenten, ohne Transport ist der Aufruf wirkungslos. Er wirft nie und Fehler des Transports erreichen das aufrufende Modul nicht.
- `ctx.admin.registerTopic(topic, { snapshot?, authorize? })` registriert ein Echtzeit-Thema (Format und Semantik: [Themen registrieren](#themen-registrieren)). Es wirft bei ungültigem Namen oder doppelter Registrierung und funktioniert mit und ohne `admin-realtime`, unabhängig von der Ladereihenfolge. `ctx.admin.topic(topic)` liefert die Optionen eines registrierten Themas (für Transporte).
- `ctx.admin.authenticate(token, { ip? })` prüft ein Bearer-Token mit denselben Regeln wie der Wächter (OIDC-Prüfung, Erlaubnisliste oder Rolle, Demo-Token ohne Identitätsanbieter) und liefert `{ ok: true, identity, expiresAt? }` oder `{ ok: false, reason }` mit `unauthorized`, `forbidden`, `unavailable` (Anbieter nicht erreichbar) oder `rateLimited` (nur mit `ip`, dieselbe Ratenbegrenzung je IP wie die API). `expiresAt` ist das `exp` des Tokens in Millisekunden seit der Epoche, beim Demo-Token fehlt es. Der Aufruf wirft bei Token-Problemen nie und protokolliert nie Token-Inhalt. Der Wächter der REST-API nutzt dieselbe Prüfung.
- `ctx.admin.attachTransport({ publish })` hängt den Transport hinter `publish` ein (`admin-realtime` tut das); ein zweiter Transport wirft einen Fehler.
- `AdminContext` bietet weder die rohe Fastify-Instanz noch eine Möglichkeit, den Wächter zu entfernen oder zu umgehen. Jede Route unter `/admin/api/` ist unabhängig vom Modul geschützt.
- Der Wächter wirkt auf Routen, die nach dem Einrichten des Admin-Plugins entstehen. Module deshalb über `requires` oder `optionalRequires` nach `admin` laden.

Der CORS-Schutz des Cores erlaubt nur `GET` und `POST`; Module sollten sich darauf beschränken. Ein optionales Manifestfeld `cspPlugin.admin` (`"./admin"`, mit Export `./admin` im Paket) kennzeichnet den Admin-Teil eines bestehenden Plugins. Die CLI prüft es; die erzeugten Registrierungen `portal.browser.ts` und `portal.server.ts` importieren `./admin` nie, damit Admin-Code nicht in das öffentliche Portal-Bundle gelangt. Stattdessen baut `csp build-admin` den Admin-Teil in die Admin-SPA ([Instanz-Build](#instanz-build)).

## Browser-Modulvertrag

Der Browser-Teil eines Moduls beschreibt seine Navigationsabschnitte. Die Typen liegen im SDK (`@kieksme/csp-sdk`, nur Typen plus `AdminApiError`):

```ts
import type { AdminBrowserPlugin } from '@kieksme/csp-sdk';

export default {
  id: 'admin-example',
  sdkVersion: cspPlugin.sdkVersion,
  // ID des serverseitigen AdminModule; ohne `module` gilt das Modul als immer konfiguriert.
  module: 'example',
  messages, // optional, Schlüssel `<plugin-id>.<schlüssel>` in de-Sie, de-Du und en
  sections: [
    {
      id: 'example', // ^[a-z][a-z0-9-]*$, Route /admin/example
      label: 'admin-example.nav', // Message-Key oder Klartext
      order: 10,
      component: ExampleSection, // ComponentType<AdminBrowserContext>
    },
  ],
} satisfies AdminBrowserPlugin;
```

| Typ                        | Inhalt                                                                                                                                                      |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AdminBrowserPlugin`       | `PluginMeta` plus `module?: string`, `sections: AdminSection[]`, `messages?: Catalogs`                                                                      |
| `AdminSection`             | `id`, `label` (Message-Key oder Klartext), `order: number`, `component`                                                                                     |
| `AdminBrowserContext`      | Props der Komponente: `locale`, `t` (Katalog der SPA plus `messages` aller Module), `identity` (`name`, `provider`, `demo`; kein Token), `api`, `subscribe` |
| `AdminRealtimeHandlers<T>` | `onState(payload)`, `onEvent(payload)`, `onConnection(state)` mit `AdminRealtimeState = 'connecting' \| 'live' \| 'offline'`                                |
| `AdminApiClient`           | `api<T>(path, { method?: 'GET' \| 'POST', body?, signal? }) => Promise<T>`; wirft `AdminApiError` (Feld `status`) bei einem Fehlerstatus                    |

**Echtzeit mit `subscribe`.** `context.subscribe<T>(topic, { onState, onEvent, onConnection })` abonniert ein Thema ([Echtzeit-Updates](#echtzeit-updates-adminws)) und gibt eine Funktion zurück, die das Abonnement beendet (in `useEffect` aufräumen). Die SPA besitzt Socket und Token; Modulcode erhält das Token nie.

- Ein geteilter WebSocket zu `/admin/ws` (`ws:` oder `wss:` je nach Seitenprotokoll) öffnet mit dem ersten Abonnement und schließt mit dem letzten Abbestellen. Das Token steht nie in der URL oder im Subprotokoll, sondern nur in der ersten Nachricht `auth` (frisch geholt bei jedem Verbindungsaufbau).
- `onState` liefert den Zustand bei jedem (Wieder-)Abonnement (Snapshot, kann `undefined` sein), `onEvent` spätere Ereignisse; Ereignisse mit `seq` kleiner oder gleich der Basis ignoriert die SPA. `onConnection` meldet `connecting`, `live` oder `offline`.
- `offline` bedeutet: kein `admin-realtime` (der Endpunkt fehlt), Verbindung getrennt, Abonnement abgelehnt oder Token verweigert. Die SPA verbindet mit Backoff neu (1 Sekunde, verdoppelnd, höchstens 30 Sekunden) und abonniert erneut; nach 4001 oder 4401 erneuert sie das Token und verbindet einmal sofort neu, danach gilt `offline` ohne Schleife; nach 4403 gibt es keinen neuen Versuch. Das Modul fragt in `offline` die REST-Route im Takt ab (Polling-Rückfall).
- Die CSP `connect-src 'self'` genügt für den WebSocket zum eigenen Origin; die CSP bleibt unverändert.

`AdminApiError` wird wie `StorageNotConfiguredError` über das Feld `code` geprüft (`isAdminApiError(err)`), nicht über `instanceof`, weil Pakete eine eigene SDK-Kopie bündeln können.

**Zwei Wege, ein Modul einzubinden.**

- Eigenes Paket `csp-plugin-admin-<name>` (Plugin-ID `admin-<name>`): Der `./browser`-Export ist der Admin-Teil. Die CLI erkennt das am Paketnamen, lässt das Paket deshalb in `portal.browser.ts` weg und nimmt es nur in `portal.server.ts` auf.
- Bestehendes Plugin mit `cspPlugin.admin: "./admin"`: Der `./admin`-Export ist der Admin-Teil, sein `./browser`-Export bleibt der öffentliche Teil des Portals.

In beiden Fällen ist der Default-Export des Moduls ein `AdminBrowserPlugin`.

**Navigation und Routen.** Die Shell zeigt „Startseite“ zuerst, danach die Abschnitte aller Module nach `order`, bei Gleichstand nach `id`. Jeder Abschnitt ist ein Link auf `/admin/<id>` (`aria-current="page"` auf der aktiven Seite); ein Reload auf dieser URL zeigt dieselbe Seite. Die Shell setzt die Überschrift (`h1`, aus `label`) und rendert darunter die `component`; Modulcode beginnt deshalb mit `h2`. Jeder Abschnitt läuft in einer React-Fehlergrenze: ein werfendes Modul zeigt einen lokalisierten Fehlerhinweis, Navigation und Konto-Menü bleiben nutzbar.

**Prüfung und Zustände.** Die SPA prüft jedes geladene Modul defensiv. Abschnitts-IDs müssen dem Muster entsprechen, dürfen nicht `auth`, `assets`, `api` oder `ws` sein und müssen über alle Module eindeutig sein (der erste Abschnitt in Plugin-Reihenfolge gewinnt); ungültige Abschnitte werden übersprungen. Ein Modul mit ungültiger Form gilt wie ein nicht ladbares.

| Zustand                                                         | Anzeige                                                                                                     |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `module` fehlt in `GET /admin/api/v1/modules`                   | Der Abschnitt bleibt in der Navigation und zeigt statt der Komponente „Modul nicht konfiguriert“            |
| Das Modul lässt sich nicht laden (Import wirft, ungültige Form) | Die Startseite nennt den Paketnamen des Moduls; die übrigen Abschnitte bleiben nutzbar, nie ein Startfehler |
| Keine Abschnitte, keine Ladefehler                              | „Noch keine Module installiert“                                                                             |
| Abschnitte vorhanden                                            | „Wählen Sie einen Bereich in der Navigation.“                                                               |

## Instanz-Build

Admin-Teile werden zur Build-Zeit pro Instanz in die SPA gebaut, nicht zur Laufzeit geladen. Der Befehl

```sh
csp build-admin [--config <datei>]
```

liest die Plugin-Namen wie `csp plugin list` (`plugins` in `portal.config.json` bzw. `portal.plugins.json`), sammelt je Plugin den Admin-Teil (`csp-plugin-admin-*` über `<paket>/browser`, Plugins mit `cspPlugin.admin` über `<paket>/admin`; das Plugin `admin` selbst und Plugins ohne Admin-Teil tragen nichts bei), schreibt `.csp/admin-modules.ts` und baut die SPA mit Vite nach `dist-api/admin/`. Die Datei enthält je Modul einen dynamischen `import()`, damit ein Modul, das beim Laden wirft, die Shell nicht blockiert. Ohne das Plugin `admin` wird nichts gebaut. Es entstehen keine Dateien in `dist/`.

`csp build` ruft den Schritt nach dem Portal-Build mit auf, sobald das Plugin `admin` installiert ist. `apps/demo` hängt ihn an sein `build`-Skript (`pnpm --filter csp-demo build`). `csp start` und `apps/demo` starten mit dem Instanzverzeichnis als Arbeitsverzeichnis, daher findet der Server `dist-api/admin/` ohne Konfiguration ([Suchreihenfolge](#oberfläche)). Eine Instanz ohne Build, oder ein Start aus einem anderen Verzeichnis, liefert die SPA aus dem Paket (`dist/spa/`) ohne Module. Der Build löst React wie `csp build` über `@kieksme/csp-core` auf, es gibt also eine Kopie; `oidc-client-ts` ist eine Abhängigkeit des Plugin-Pakets, die Quellen der SPA (`spa/`, `src/messages.ts`, `src/demo-token.ts`) werden mit dem Paket veröffentlicht. `dist-api/` und `.csp/` sind in Git ignoriert.

## Sicherheit der Browser-Module

- Der API-Client sendet das Token nur an `/admin/api/v1/…` desselben Origins. Er löst `'/admin/api/v1' + path` mit `new URL` auf und lehnt (ohne Netzaufruf) Pfade ab, die nicht mit `/` beginnen, den Origin ändern, `//` enthalten oder nach der Normalisierung (auch `..`, `%2e%2e`) nicht unter `/admin/api/v1/` liegen. Er sendet `credentials: 'omit'` und `cache: 'no-store'`, erlaubt nur `GET` und `POST` und holt das Token bei jedem Aufruf frisch aus dem Auth-Client. Bei 401 wechselt die Shell wie bei `/me` in „Sitzung abgelaufen“.
- Modulcode erhält weder den Token-Speicher noch den OIDC-Client noch das Token selbst, nur `identity` ohne Token, den API-Client und `subscribe`.
- **Modulcode läuft im selben Dokument wie die Shell.** Er ist damit vertrauenswürdiger Code und kommt nur aus installierten Paketen der Instanz; der Vertrag begrenzt Token und Pfade, ist aber keine Sandbox (keine Iframes). Ein Modul könnte etwa selbst `sessionStorage` lesen. Pakete deshalb wie jede andere Abhängigkeit prüfen.
- Die strenge CSP der SPA gilt unverändert (`script-src 'self'`, `style-src 'self'`): kein Inline-Skript und kein Inline-Style. Zusätzliche Chunks der Module kommen von `'self'`.

## Bundle-Trennung

Admin-Code darf nie im öffentlichen Bundle einer Instanz liegen. Dafür sorgen drei Regeln: Der öffentliche Browser-Export des Plugins `admin` ist ein Stub ohne Admin-Code; `./admin` und `csp-plugin-admin-*`-Browser-Exporte stehen nie in `portal.browser.ts`; die Admin-SPA liegt in `dist-api/admin/` statt in `dist/`. `pnpm test:bundle` (Teil von `pnpm check`, läuft nach `pnpm build`) prüft das: Der Node-Test durchsucht alle `.js`, `.css`, `.html` und `.map` in `apps/demo/dist`, `apps/northstar/dist` und `templates/customer/dist` nach Admin-Markern (`/admin/api/v1`, `admin.ui.`, `csp-admin-spa` den Markern der Testmodule und dem Schlüsselpräfix `kuma.admin.` des Admin-Teils von Kuma sowie `admin-chats.heading`) und schlägt fehl, wenn einer vorkommt. Fehlt ein Verzeichnis, verweist der Test auf `pnpm build`. Kontrollen stellen sicher, dass er nicht leer läuft: Dieselbe Suche findet die Marker in `packages/plugin-admin/dist/spa` und in einem Verzeichnis mit eingeschleustem Marker.

Zum Testen des Vertrags liegen Testmodule in `tests/fixtures/admin-modules/` (Form `./browser`, Form `./admin`, nicht konfiguriert, defekt). `tests/browser/admin-modules.spec.ts` prüft sie gegen den Host `tests/helpers/admin-modules-server.ts` (Port 3021).

## Modul Chats

`@kieksme/csp-plugin-admin-chats` (Plugin-ID `admin-chats`) zeichnet jede KI-Anfrage von `POST /api/v1/chat` auf und stellt sie über das schreibgeschützte Admin-Modul `chats` bereit. Plugin-ID und Modul-ID unterscheiden sich bewusst: die Routen liegen unter `/admin/api/v1/chats`. Das Paket hat `requires: ['chat']` und `optionalRequires: ['admin']`, nur `@kieksme/csp-sdk` und `zod` als Abhängigkeiten, einen separaten Admin-Browser-Export für `/admin/chats` und ist in `apps/demo` registriert, nicht in `apps/northstar` und nicht in der Kunden-Vorlage. Das Plugin enthält keinen Zugriff auf Support-Gespräche (Teams, Slack, Telegram): nur KI-Anfragen werden aufgezeichnet, die Quelle (`source`) ist daher immer `ai`.

### Gesprächsansicht

Unter `/admin/chats` erscheinen die Gespräche nach letzter Aktivität absteigend. Die Liste zeigt Quelle KI, Ergebnis (erfolgreich, fehlgeschlagen oder abgebrochen), vorhandene Textvorschau und **KI-Anfragen**: Die Anzahl zählt Anfragen, nicht Nachrichten. Ohne gespeicherten Text erscheint ein neutraler Vorschauhinweis. Ergebnis, inklusive lokale Zeitgrenzen und Textsuche sind kombinierbar; „Filter anwenden“ beginnt bei der ersten Seite. Eine leere Suche filtert nicht, ansonsten sind 2 bis 100 getrimmte Zeichen erlaubt. Metadatengespräche können nicht über ungespeicherte Texte gefunden werden. „Mehr laden“ lädt weitere 25 Einträge mit dem opaken API-Cursor.

Die Zeile des geöffneten Gesprächs ist mit „Geöffnet“ und einem Akzentrahmen markiert. Die Auswahl öffnet lesende Details mit Rollen, lokalisierten Zeiten und Anfrageereignissen (Ergebnis, Dauer, Anbieter, Rollenmerkmal des digitalen Assistenten und Quellen-IDs). Rollenmerkmale bezeichnen keine reale Supportperson; Quellen-IDs werden nicht aufgelöst. Die API begrenzt Details auf jeweils 500 Nachrichten und Ereignisse; der begrenzte Demo-Speicher kann weniger halten. Es gibt keine Supporthistorie. Im Metadatenmodus weist die Ansicht ausdrücklich auf fehlende Nachrichtentexte hin. Alle Inhalte bleiben reiner Text, auch HTML, Markdown und URLs. Antworten, Export und Schreibaktionen sind nicht vorgesehen.

Die Ansicht abonniert das gemeinsame Topic `chats`. Initial, nach jedem Abonnement einschließlich Reconnect ohne Snapshot und nach `finished` lädt sie per authentifiziertem GET nach. `request` ist keine Speicherbestätigung. Ohne Live-Verbindung lädt sie unmittelbar und danach im Takt von `CSP_ADMIN_CHATS_POLL_SECONDS` (Standard **15 Sekunden**, 5 bis 300, ab Abschluss des vorherigen Abrufs) per REST. Die Ansicht liest den Wert einmal erfolgreich über `GET /admin/api/v1/chats/settings` (nach einem Fehler beim nächsten Abruf erneut, nach 404 nicht mehr) und zeigt ihn im Verbindungshinweis; antwortet der Server nicht oder ungültig, gilt 15 Sekunden; Verbindungsaufbau, live und Polling werden unterschieden. Beim Refresh wird der gesamte geladene Bereich über frische Cursor abgeglichen; jeder Abruf (auch das Polling) lädt daher alle bisher geladenen Seiten neu. In der gescrollten Liste bleiben bestehende Zeilen in Lesereihenfolge; neue passende Gespräche werden eindeutig im Banner „N neue Gespräche“ gesammelt und per Tastaturaktion übernommen; danach liegt der Fokus auf der Liste. Am Listenanfang erscheinen sie direkt. Details bleiben geöffnet, Live-Updates verschieben weder Fokus noch die eigene Detail-Leseposition.

Laden, leere Liste, kein Filtertreffer, nicht gefundenes Detail (404), Speicher nicht verfügbar oder nicht eingerichtet (503) und Netzfehler haben eigene Hinweise ohne technische Statuscodes im Text. Vorhandene Daten bleiben bei Fehlern sichtbar und werden als veraltet markiert; „Wiederholen“ lädt erneut. Authentifizierungsfehler behandelt die Shell. Beim Verlassen enden Subscription, Requests und Timer. Die Ansicht folgt der Instanz-Locale (`de-Sie`, `de-Du`, `en`) und dem Systemtheme der Shell. Die einzige Einstellung der Ansicht ist der Polling-Takt ([Konfiguration](configuration.md#admin-chats)); es gelten außerdem die bestehenden Variablen und [Datenschutzregeln](security.md#datenschutz-der-chat-aufzeichnung), insbesondere der Schutz realer Demo-Besuchereingaben.

### Aktivierung

Das Plugin startet in jeder Kombination ohne Startfehler. Ob es aufzeichnet, hängt von der Umgebung ab:

| Zustand                                                | Verhalten                                                                                                                                                                                         |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plugin `admin` nicht installiert                       | Eine `warn`-Zeile, keine Routen (`/admin/*` ist 404), kein Beobachter. Der Chat arbeitet unverändert.                                                                                             |
| Chat-Engine ohne `observe` (ältere oder eigene Engine) | Wie oben: eine `warn`-Zeile, nichts registriert, nichts aufgezeichnet.                                                                                                                            |
| `CSP_DEMO=true`                                        | Speicher im Arbeitsspeicher mit synthetischen Beispieldaten, siehe [Demo-Verhalten](#demo-verhalten).                                                                                             |
| `admin` mit `CSP_ADMIN_DATABASE_URL`, kein Demo-Modus  | Migration `admin-chats` (ein fehlgeschlagener Migrationslauf bricht den Start ab), PostgreSQL-Speicher, Bereinigung.                                                                              |
| `admin` ohne Datenbank, kein Demo-Modus                | Das Modul ist registriert, aber jede Route antwortet mit **503** „Speicher nicht konfiguriert“ ([Kein Speicher](#kein-speicher-http-503)). Es wird nichts beobachtet und nichts heimlich gezählt. |

Fehlt `chat`, bricht der Start wie bei jedem Plugin mit „requires chat“ ab.

### Was aufgezeichnet wird

Der Chat meldet jede Anfrage, die die Prüfungen 409 (Support-Modus aktiv), 400 (ungültiger Body) und 429 (Ratenbegrenzung) bestanden hat und damit die KI-Verarbeitung erreicht, mit genau einem `request`- und genau einem `finished`-Ereignis ([Plugin-SDK](plugin-sdk.md#chat-beobachter)). Abgewiesene Anfragen (400, 409, 429) werden **nicht** aufgezeichnet und nicht gezählt: sie erreichen die KI nicht, ein 429-Flut würde sonst unauthentifiziert in die Datenbank schreiben, und sie tragen keinen verwertbaren Inhalt.

`result` ist `ok`, `error` (Fehler des Anbieters oder Streams, 503 vor dem Streaming, 504 und Zeitüberschreitung) oder `aborted` (der Client hat die Verbindung vor dem Ende getrennt). Gespeichert wird beim `finished`-Ereignis in einer Transaktion: die Unterhaltung, das Ereignis (genau einmal je `requestId`) und, wenn Inhalte gespeichert werden, die Nutzerfrage und bei `ok` die Antwort (höchstens 16000 Zeichen; nie eine Teilantwort). Das `request`-Ereignis löst nur eine Echtzeit-Veröffentlichung aus (siehe unten), keinen Datenbankzugriff.

Schreibvorgänge blockieren den Chat nie und lassen ihn nie fehlschlagen: eine begrenzte Warteschlange im Arbeitsspeicher nimmt höchstens 200 offene Schreibvorgänge auf (weitere Ereignisse werden verworfen und als `warn` ohne Inhalt protokolliert), Fehler werden als `warn` ohne Inhalt, Verbindungsdaten oder SQL-Parameter protokolliert.

### Zuordnung zu Unterhaltungen

Die Chat-API ist zustandslos: der Client sendet den Verlauf bei jeder Anfrage erneut. Eine Unterhaltung wird deshalb über eine **vom Client erzeugte `conversationId`** (UUID, empfohlen v4, jedes UUID-Format ist zulässig) zugeordnet, die optional im Body von `POST /api/v1/chat` steht ([Chat](chat.md#aufzeichnung-durch-admin-chats)). Die Portal-Chat-Oberfläche erzeugt sie im Arbeitsspeicher (nie in `localStorage` oder `sessionStorage`) beim Start eines Chats und erneuert sie bei „Neuen Chat starten“. Fehlt die ID (ältere Clients, direkte API-Nutzung), ist jede Anfrage eine eigene Ein-Anfrage-Unterhaltung.

Begründung: ein serverseitiger Hash des Verlaufs würde unabhängige Nutzer zusammenführen, die mit demselben Satz beginnen („Hallo“), und bräuchte zur Vermeidung ein Geheimnis, die IP oder den User-Agent. Eine nicht erratbare Client-ID braucht weder Identität noch IP, Cookie oder Fingerprint. Die ID ist eine nicht vertrauenswürdige Eingabe: sie dient nur als Gruppierungsschlüssel, ist nur Administratoren sichtbar und erlaubt kein Lesen. Je Anfrage werden nur die neue letzte Nutzernachricht und die Antwort gespeichert; vom Client erneut gesendete Verlaufseinträge werden weder erneut gespeichert noch als gespeicherter Inhalt übernommen.

Da das Frontend die `conversationId` sendet und die API den Body streng prüft, müssen Frontend und API denselben Release-Stand haben: ein neues Frontend gegen eine ältere API (ohne das Feld) erhielte 400.

### Konfiguration

| Variable                         | Zweck                                                                 | Standard | Grenzen                                                             | Zuordnung       |
| -------------------------------- | --------------------------------------------------------------------- | -------- | ------------------------------------------------------------------- | --------------- |
| `CSP_ADMIN_CHATS_RETENTION_DAYS` | Aufbewahrung von Nachrichten, Ereignissen und Unterhaltungen in Tagen | `30`     | ganze Zahl von 1 bis 365; ungültig: Startabbruch; kein „unbegrenzt“ | Runtime, Server |
| `CSP_ADMIN_CHATS_STORE_CONTENT`  | Nachrichtentext speichern                                             | `true`   | `true` oder `false`                                                 | Runtime, Server |
| `CSP_ADMIN_CHATS_POLL_SECONDS`   | Polling-Takt der Chats-Ansicht ohne Live-Verbindung in Sekunden       | `15`     | ganze Zahl von 5 bis 300; ungültig: Startabbruch                    | Runtime, Server |

Alle sind optional, leere Strings zählen als nicht gesetzt, ein ungültiger Wert bricht den Start mit einer Meldung ab, die die Variable nennt. Vollständige Beschreibung: [Konfiguration](configuration.md#admin-chats).

### Tabellen

Die Migration `admin-chats` (Version 1) legt drei Tabellen an. Keine Spalte enthält IP-Adresse, User-Agent, Header oder Identität.

| Tabelle                     | Inhalt                                                                                                                                                                                                   |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `admin_chats_conversations` | `id` (UUID), `source` (`ai`), `status` (Ergebnis der letzten Anfrage), `started_at`, `last_activity_at`                                                                                                  |
| `admin_chats_messages`      | `id`, `conversation_id` (löscht mit der Unterhaltung), `request_id`, `role` (`user`/`assistant`), `content`, `created_at`. Zeilen gibt es nur bei gespeicherten Inhalten.                                |
| `admin_chats_events`        | eine Zeile je KI-Anfrage: `request_id` (Primärschlüssel), `conversation_id`, `at`, `result`, `duration_ms`, `provider`, `responder_role`, `source_ids`. Unabhängig davon, ob Inhalte gespeichert werden. |

Indizes: `(last_activity_at desc, id desc)`, `events(at)`, `events(conversation_id)`, `messages(conversation_id, created_at)`. Die Anzahl der Anfragen und Fehler einer Unterhaltung wird immer aus den vorhandenen Ereignissen berechnet, nicht aus Zählern.

### Routen

Alle Routen liegen hinter dem Admin-Wächter (401 ohne oder mit ungültigem Token, 403 ohne Berechtigung), erlauben nur `GET` (andere Methoden: 404) und haben ausschließlich dokumentierte Parameter. Ungültige Parameter (unbekannt, falscher Typ, außerhalb der Grenzen) ergeben **400** `{ "error": "…" }` mit lokalisiertem Text. Details und Beispiele: [API](api.md#admin-chats-api).

| Route                              | Zweck                                                                                   |
| ---------------------------------- | --------------------------------------------------------------------------------------- |
| `GET /admin/api/v1/chats`          | Unterhaltungen, filterbar, mit Cursor-Paginierung                                       |
| `GET /admin/api/v1/chats/stats`    | Zähler und Stundenreihe für `24h`, `7d` oder `30d`                                      |
| `GET /admin/api/v1/chats/settings` | Polling-Takt der Ansicht (`pollIntervalSeconds`), ohne Gesprächsdaten und ohne Speicher |
| `GET /admin/api/v1/chats/:id`      | eine Unterhaltung mit Nachrichten (höchstens 500) und Ereignissen (höchstens 500)       |

### Echtzeit-Thema `chats`

Sobald das Modul einen Speicher hat (Demo-Modus oder Datenbank), registriert es das Thema `chats` über `ctx.admin.registerTopic('chats')` ohne `authorize` und ohne `snapshot`: jede authentifizierte Admin-Identität darf es abonnieren, neue Abonnenten erhalten keinen Anfangszustand und rufen die Daten über die API ab. Ohne Registrierung würde der Hub die Ereignisse verwerfen. Nach einem `request`- und nach einem aufgezeichneten `finished`-Ereignis ruft das Modul `ctx.admin.publish('chats', payload)` auf. Die Eigenschaft wird bei jedem Aufruf neu gelesen (ein Echtzeit-Plugin kann sie später ersetzen), der Aufruf ist in `try/catch` gekapselt und wird nicht erwartet; ohne Echtzeit ist es ein Platzhalter ohne Wirkung. Die Nutzlast enthält nie Nachrichtentext: `{ type: 'request' | 'finished', conversationId, requestId, at, result?, durationMs?, provider? }`. `finished` wird erst nach dem Schreiben veröffentlicht, damit ein Empfänger die Daten sofort abrufen kann; ein verworfener oder fehlgeschlagener Schreibvorgang veröffentlicht nichts.

### Aufbewahrung und Bereinigung

Nach der Migration und danach stündlich löscht eine Bereinigung Nachrichten und Ereignisse, deren eigener Zeitstempel älter als `jetzt − CSP_ADMIN_CHATS_RETENTION_DAYS` ist, und danach Unterhaltungen, deren `last_activity_at` älter ist. Der Start wartet nicht auf sie; Fehler werden protokolliert und beim nächsten Lauf wiederholt. Mehrere API-Replikate führen jeweils die (idempotente) Bereinigung aus und zeichnen ihre eigenen Anfragen auf. Datenschutz und Löschkonzept: [Sicherheit und Daten](security.md#datenschutz-der-chat-aufzeichnung).

### Demo-Verhalten

Mit `CSP_DEMO=true` zeichnet das Modul in einen begrenzten Speicher im Arbeitsspeicher auf (höchstens 1000 Unterhaltungen und 200 Nachrichten je Unterhaltung, die ältesten werden verdrängt; dieselbe Bereinigung). Beim Start enthält er zehn eindeutig synthetische Unterhaltungen („Beispielanfrage …“, gemischt `ok`, `error` und `aborted`, verteilt über die letzten sieben Tage, mehrere Stunden innerhalb der letzten 24 Stunden). **Der Text von Live-Anfragen wird im Demo-Modus nie gespeichert**: nur die Ereignisdaten werden aufgezeichnet, damit Zähler sich bewegen, aber das öffentlich bekannte Demo-Token nie preisgibt, was andere Besucher eingegeben haben. Neue Live-Unterhaltungen haben `contentStored: false` und keine Nachrichten; der Seed ist der einzige Inhalt. `CSP_ADMIN_CHATS_STORE_CONTENT` und `CSP_ADMIN_DATABASE_URL` werden im Demo-Modus ignoriert.

### Lese-Schnittstelle `chats`

Nach dem Aufbau des Speichers stellt `admin-chats` über `ctx.admin.provideService('chats', reader)` eine schmale Lese-Schnittstelle bereit (Typ `AdminChatsReaderV1` im SDK, [Plugin-SDK](plugin-sdk.md#dienstregister-und-lese-schnittstelle)). Andere Admin-Plugins, derzeit [Modul Topics](#modul-topics), lesen damit Gespräche, ohne die Tabellen `admin_chats_*` abzufragen oder das Paket zu importieren. `contentStored` ist `false` im Demo-Modus und bei `CSP_ADMIN_CHATS_STORE_CONTENT=false`; dann liefert `listForClassification` nie Gespräche. Sonst liefert die Methode nur Nutzernachrichten (höchstens 5 je Gespräch, je höchstens 1000 Zeichen, Assistentenantworten nie), aufsteigend nach `(lastActivityAt, id)` mit Keyset-Position, über den vorhandenen Index auf `last_activity_at`. Ohne Speicher (keine Datenbank, kein Demo-Modus) wird der Dienst nicht bereitgestellt. Sonst ändert die Schnittstelle weder Tabellen noch Aufbewahrung.

## Modul Tickets

`@kieksme/csp-plugin-admin-tickets` (Plugin-ID `admin-tickets`, Modul-ID `tickets`) zählt Tickets aus beliebig vielen optionalen Quellen, speichert sie dedupliziert und stellt sie über das schreibgeschützte Admin-Modul `tickets` bereit. Das Paket hat `requires: ['admin']`, nur `@kieksme/csp-sdk` und `zod` als Abhängigkeiten, `react` als Peer-Abhängigkeit und ist in `apps/demo` registriert, nicht in `apps/northstar` und nicht in der Kunden-Vorlage. Plugin-ID und Modul-ID unterscheiden sich bewusst: die Routen liegen unter `/admin/api/v1/tickets`. Der `./browser`-Export ist der Admin-Teil (`AdminBrowserPlugin`, siehe [Browser-Modulvertrag](#browser-modulvertrag)); deshalb steht das Paket in `portal.server.ts` und `portal.plugins.json`, aber nicht in `portal.browser.ts`, und sein Code gelangt nie in das öffentliche Portal-Bundle.

### Aktivierung

Das Plugin startet in jeder Kombination ohne Startfehler:

| Zustand                                               | Verhalten                                                                                                                                                                                                                                                        |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plugin `admin` nicht installiert                      | Der Start bricht wie bei jedem Plugin mit „requires admin“ ab.                                                                                                                                                                                                   |
| `CSP_DEMO=true`                                       | Speicher im Arbeitsspeicher und der eingebaute Provider `demo-tickets` mit synthetischen Tickets, siehe [Demo-Verhalten](#demo-verhalten-1).                                                                                                                     |
| `admin` mit `CSP_ADMIN_DATABASE_URL`, kein Demo-Modus | Migration `admin-tickets` (ein fehlgeschlagener Migrationslauf bricht den Start ab), PostgreSQL-Speicher, Poller, Bereinigung.                                                                                                                                   |
| `admin` ohne Datenbank, kein Demo-Modus               | Das Modul ist registriert, aber jede Route antwortet mit **503** „Speicher nicht konfiguriert“ ([Kein Speicher](#kein-speicher-http-503)). `ServerContext.tickets` bleibt `undefined`, andere Plugins melden also keine Quelle an, und es wird nichts abgerufen. |

Ist `ctx.admin` aus anderem Grund nicht gesetzt, schreibt das Plugin eine `warn`-Zeile und registriert nichts.

### Was als „Ticket erstellt“ zählt

Gezählt wird ein Ticket zum Zeitpunkt seiner **Entstehung in der Quelle** (`createdAt`), nicht zum Zeitpunkt, an dem das Portal es zum ersten Mal sieht. Ein Ticket, das vor dem Fenster entstand, zählt nicht, auch wenn es soeben erstmals abgerufen wurde.

- **SIGNL4:** ein Alert zählt mit dem `createdAt` des Alerts (`history.created`, sonst `lastModified`). Details unter [SIGNL4 als Quelle](#signl4-als-quelle).
- **Support-Übergabe:** der Wechsel einer Support-Anfrage in `waiting` soll später als Ticket zählen. Das ist **noch nicht umgesetzt** und ein Folgeauftrag (Provider `handover`); die Erweiterungsstelle dafür ist die Provider-Schnittstelle ([Eigenen Ticket-Provider anbinden](#eigenen-ticket-provider-anbinden)).
- **Externe Systeme** (zum Beispiel Jira oder Zammad) binden eigene Plugins über die Provider-Schnittstelle an. Solche Plugins gehören nicht zu diesem Paket.

### Quellen sind optional

Jede Quelle ist ein `TicketProvider`, den ein anderes Plugin während `setup` über `ctx.capabilities.get('ticket-registry')?.registerProvider(…)` anmeldet. Eine Quelle, die nicht installiert oder nicht konfiguriert ist, taucht weder in `sources` noch in Summen, Serie oder Liste auf. Ohne jede Quelle antwortet `summary` mit `configured: false`. Bereits gespeicherte Zeilen einer Quelle, die in dieser Instanz nicht (mehr) angemeldet ist, werden bei allen Lesezugriffen ausgeblendet und mit der Aufbewahrung gelöscht.

### Poller

Nach dem Serverstart (`onReady`, ohne den Start zu blockieren) und danach alle 60 Sekunden ruft das Plugin jeden angemeldeten Provider auf: `fetchSince(since, { signal })`.

- Jeder Aufruf hat ein eigenes Zeitlimit von 15 Sekunden (`AbortSignal`, zusätzlich bricht der Kern das Warten ab, wenn ein Provider das Signal ignoriert). Die Provider laufen unabhängig voneinander (`Promise.allSettled`); ein Lauf überlappt nie mit dem vorigen, ein Tick während eines Laufs entfällt.
- `since` (Epoche in Millisekunden) ist beim ersten Lauf `jetzt − Aufbewahrung`, danach der **Beginn des letzten erfolgreichen Laufs dieses Providers minus 5 Minuten** Überlappung. Nach einem Fehler bleibt `since` unverändert, sodass nichts verloren geht. Provider dürfen mehr liefern als gefragt; die Deduplizierung macht Überlappung und mehrere Replikas ungefährlich.
- Pro Abruf werden höchstens **1000** Ereignisse verarbeitet; der Rest wird verworfen (eine `warn`-Meldung ohne Inhalte).
- Zeit-Intervall, Zeitlimit und Grenzen sind Konstanten, keine Umgebungsvariablen.

### Validierung der Ereignisse

Jedes Ereignis wird vor dem Speichern geprüft; ein ungültiges wird **einzeln verworfen** (nie ein Abbruch des Laufs, die Meldung nennt nur die Anzahl und den Provider, nie Inhalte).

| Feld         | Regel                                                                                                                                                                  |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `source`     | gleich der Provider-ID                                                                                                                                                 |
| `externalId` | 1 bis 200 Zeichen, ohne NUL                                                                                                                                            |
| `createdAt`  | endliche Zahl (Epoche in Millisekunden), nicht älter als die Aufbewahrung, nicht mehr als 5 Minuten in der Zukunft                                                     |
| `title`      | Zeichenkette; Steuerzeichen einschließlich NUL werden samt umgebender Leerzeichen durch ein Leerzeichen ersetzt, getrimmt, auf 200 Zeichen gekürzt; leer ist ungültig  |
| `status`     | höchstens 64 Zeichen, sonst ungültig; Steuerzeichen wie beim Titel; leer wird weggelassen                                                                              |
| `severity`   | ganze Zahl im Bereich von `integer` (±2147483647), sonst ungültig; wird unverändert gespeichert                                                                        |
| `href`       | nur absolutes `http:` oder `https:`, ohne Zugangsdaten, ohne Leer- und Steuerzeichen, höchstens 2048 Zeichen; sonst wird **nur der Link** verworfen, das Ticket bleibt |

Dieselbe Linkregel (`safeTicketHref`, Datei `src/href.ts`) nutzt die Oberfläche vor dem Rendern eines Links.

### Deduplizierung

Ein Ticket zählt je (`source`, `externalId`) höchstens einmal. Wird es erneut geliefert, entsteht keine zweite Zeile; `created_at` und `first_seen_at` bleiben, **Titel, Status, Severity und Link werden mit den neuen Werten überschrieben** (Upsert, auch ein fehlender Link wird gelöscht). Mehrere Replikas dürfen gleichzeitig dasselbe Ticket liefern: die Eindeutigkeit sichert PostgreSQL (`UNIQUE (source, external_id)`).

### Zustände und Teilausfall

Je Provider führt der Kern im Arbeitsspeicher einen Zustand:

| Zustand   | Bedeutung                                                                                                                                                 |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pending` | noch kein Lauf seit dem Start                                                                                                                             |
| `ok`      | der letzte Lauf war erfolgreich (`lastSuccessAt`)                                                                                                         |
| `failed`  | der letzte Lauf warf, lief ins Zeitlimit, lieferte kein Array oder konnte nicht gespeichert werden (`lastSuccessAt` zeigt den letzten Erfolg oder `null`) |

Ein Ausfall betrifft nur diese Quelle, die übrigen laufen weiter. Die Zahl einer Quelle, die nicht `ok` ist, ist der **bisher gespeicherte Stand** und gilt als unvollständig; `summary` setzt dann `partial: true`. Sie erscheint nie ohne `state` als gewöhnliche 0. Der Zustand liegt nur im Arbeitsspeicher: nach einem Neustart sind alle Quellen wieder `pending`, mehrere Replikas haben je ihren eigenen Zustand.

### SIGNL4 als Quelle

`@kieksme/csp-plugin-signl4` meldet einen Provider `signl4` (Anzeigename „SIGNL4“) an, **nur wenn** die Fähigkeit `ticket-registry` vorhanden ist. Dafür steht `optionalRequires: ['admin-tickets']` in Manifest und Plugin-Objekt (nur Ladereihenfolge, keine Pflicht); es gibt keinen `./admin`-Export und keinen Browser-Code. Der Provider liest ausschließlich über die vorhandene `alerts()`-Funktion (gleicher Cache von 30 Sekunden, gleicher Zugang, nur lesend, keine Bestätigung von Alerts) und bildet jeden Alert ab: `externalId` = Alert-ID, `createdAt` = `createdAt` des Alerts, dazu Titel, Severity und (bereits lokalisierter) Status; kein Link, keine Beschreibung. Alerts mit nicht lesbarem `createdAt` oder `createdAt < since` werden nicht geliefert. Liefert `alerts()` keine oder nur veraltete Daten, wirft der Provider: die Quelle ist `failed`, nie eine stille 0. Ohne `admin-tickets` ändert sich im SIGNL4-Plugin nichts.

### Konfiguration

| Variable                           | Zweck                                       | Standard | Grenzen                                                             | Zuordnung       |
| ---------------------------------- | ------------------------------------------- | -------- | ------------------------------------------------------------------- | --------------- |
| `CSP_ADMIN_TICKETS_RETENTION_DAYS` | Aufbewahrung gespeicherter Tickets in Tagen | `30`     | ganze Zahl von 1 bis 365; ungültig: Startabbruch; kein „unbegrenzt“ | Runtime, Server |

Optional, ein leerer String zählt als nicht gesetzt, ein ungültiger Wert bricht den Start mit einer Meldung ab, die die Variable nennt (nur wenn das Plugin installiert ist). Vollständige Beschreibung: [Konfiguration](configuration.md#admin-tickets).

### Tabelle

Die Migration `admin-tickets` (Version 1) legt eine Tabelle an. Es gibt keine Spalte für Beschreibungstext, IP-Adresse, User-Agent oder Identität.

| Spalte                                | Inhalt                                                                                   |
| ------------------------------------- | ---------------------------------------------------------------------------------------- |
| `id`                                  | `bigserial`, Primärschlüssel; dient als Tie-Breaker der Sortierung                       |
| `source`, `external_id`               | Provider-ID und stabile ID in der Quelle; zusammen eindeutig (`UNIQUE`)                  |
| `created_at`                          | Zeitpunkt der Entstehung in der Quelle (`timestamptz`); Grundlage der Zählung            |
| `first_seen_at`                       | Zeitpunkt der ersten Sicht durch das Portal (`timestamptz`), nur zur Nachvollziehbarkeit |
| `title`, `severity`, `status`, `href` | Titel, Severity (`integer`, optional), Statustext und Link (optional)                    |

Index für die Sortierung: `(created_at DESC, id DESC)`. Tabellenname: `admin_tickets_events`.

### Routen

Alle Routen liegen hinter dem Admin-Wächter (401 ohne oder mit ungültigem Token, 403 ohne Berechtigung), erlauben nur `GET` (andere Methoden: 404) und haben ausschließlich dokumentierte Parameter. Ungültige Parameter ergeben **400** `{ "error": "…" }` mit lokalisiertem Text; ohne Speicher antworten sie mit 503, und diese Prüfung kommt vor der Validierung. Details und Beispiele: [API](api.md#admin-tickets-api).

| Route                               | Zweck                                                                      |
| ----------------------------------- | -------------------------------------------------------------------------- |
| `GET /admin/api/v1/tickets/summary` | Summen je Fenster (`24h`, `7d`, `30d`) mit Vorfenster und Zahlen je Quelle |
| `GET /admin/api/v1/tickets/series`  | lückenlose Zeitreihe in UTC-Eimern (`1h`, `1d`)                            |
| `GET /admin/api/v1/tickets`         | letzte Tickets, absteigend, mit Cursor-Paginierung                         |

Das Vorfenster ist das unmittelbar vorangehende Fenster gleicher Länge. Ein Vergleich ist nur belastbar, wenn die Aufbewahrung mindestens das Doppelte des Fensters beträgt: mit dem Standard von 30 Tagen gilt das für `24h` und `7d`, für `30d` ist die Aufbewahrung auf mindestens 60 Tage zu setzen.

### Oberfläche

Der Abschnitt „Tickets“ (Route `/admin/tickets`, direkt nach der Startseite) zeigt für die letzten 24 Stunden die Gesamtzahl mit dem Wert des Vorfensters, die Zahlen je Quelle und darunter die letzten 25 Tickets (Quelle, lokalisierte Zeit, Titel, Link). Zustände: Laden (`role="status"`), Fehler (`role="alert"`), „Keine Ticketquelle konfiguriert“ statt der Zahlen, „Keine Tickets im Zeitraum“ für leere Quellen und Listen. Ist eine Quelle nicht `ok`, nennt ein Hinweis die betroffenen Quellen und dass die Zahl unvollständig sein kann; die Quelle erscheint mit ihrem Zustand („Abruf fehlgeschlagen“ oder „Noch kein Abruf erfolgt“) und dem bisher gespeicherten Stand statt mit einer nackten Zahl. Titel und alle Quellenfelder werden ausschließlich als Text gerendert, ein Link erscheint nur, wenn `safeTicketHref` die URL akzeptiert, und trägt `target="_blank"` und `rel="noopener noreferrer"`. Die Oberfläche aktualisiert sich per Polling alle 30 Sekunden und bricht Abrufe beim Verlassen des Abschnitts ab. Sie nutzt nur `ctx.api`, `ctx.t` und `ctx.locale`; ein Fenster-Umschalter, eine Diagrammdarstellung der Serie, Filter und „Mehr laden“ gibt es nicht (die Serie steht nur in der API). Texte stehen in `de-Sie`, `de-Du` und `en` (Schlüssel `admin-tickets.*`).

### Echtzeit-Thema `tickets`

Sobald das Modul einen Speicher hat, registriert es das Thema `tickets` über `ctx.admin.registerTopic('tickets')` ohne `authorize` und ohne `snapshot`. Nach einem Lauf, der mindestens ein **neues** Ticket gespeichert hat, ruft es `ctx.admin.publish('tickets', { type: 'ingested', count, at })` auf (`count` ist die Zahl der neuen Tickets des Laufs, `at` die Zeit in Millisekunden). Die Nutzlast enthält keine Titel oder Links. Die Eigenschaft `publish` wird bei jedem Aufruf neu gelesen, der Aufruf ist gekapselt und wird nicht erwartet: ein Fehler wirkt sich nie auf die Erfassung aus. Die Oberfläche nutzt das Thema in dieser Version nicht, weil es den Browser-Hook (`useAdminTopic`) noch nicht gibt; sie fragt per Polling ab.

### Aufbewahrung und Bereinigung

Beim Start (ohne ihn zu blockieren) und danach stündlich löscht eine Bereinigung alle Zeilen mit `created_at` älter als `jetzt − CSP_ADMIN_TICKETS_RETENTION_DAYS`, unabhängig von der Quelle. Fehler werden protokolliert und beim nächsten Lauf wiederholt. Mehrere Replikas führen jeweils die (idempotente) Bereinigung aus. Ein Ereignis, das älter ist als die Aufbewahrung, wird gar nicht erst gespeichert. Datenschutz: [Sicherheit und Daten](security.md#datenschutz-der-ticket-erfassung).

### Demo-Verhalten

Mit `CSP_DEMO=true` nutzt das Modul einen begrenzten Speicher im Arbeitsspeicher (höchstens 10000 Tickets, die ältesten nach `createdAt` werden verdrängt; dieselbe Bereinigung) und meldet den eingebauten Provider `demo-tickets` an (Anzeigename „Demo-Tickets (synthetisch)“). Er liefert acht feste, eindeutig synthetische Tickets („Beispiel: …“, nur `example.invalid`-Domänen), verteilt über die letzten 48 Stunden; drei davon haben einen `https://tickets.example.invalid/…`-Link, die übrigen keinen. Die Erstellzeiten werden einmal beim Start relativ zu „jetzt“ berechnet, die `externalId` ist stabil. Zusammen mit dem Demo-Alert von SIGNL4 (`demo-alert`) erscheinen so zwei Quellen. Außerhalb des Demo-Modus wird dieser Provider nie angemeldet. `CSP_ADMIN_DATABASE_URL` wird im Demo-Modus ignoriert.

### Grenzen

- **SIGNL4 sieht nur offene und bestätigte Alerts** (die bestehende Abfrage nutzt `signlStatusCodes: 3`). Ein Alert, der zwischen zwei Läufen entsteht und schon geschlossen ist, wird nicht gezählt. Das ist ein bewusster Kompromiss gegen eine zweite oder geänderte SIGNL4-Abfrage.
- Der Status ist ein vom Provider **lokalisierter Anzeigetext** und wird so gespeichert: schaltet die Instanz die Locale um, bleiben ältere Zeilen in der alten Sprache.
- Zustand und Teilausfall gelten je Prozess (nur Arbeitsspeicher). Läuft das Portal in mehreren Replikas, pollt jede für sich; die Deduplizierung hält die Zählung korrekt, die Last auf die Quelle verdoppelt sich aber mit jeder Replika.
- Ein Provider, der nach `onReady` registriert wird, wird abgelehnt; die Anmeldung geht nur während `setup`.
- Support-Übergaben (Provider `handover`) und der Browser-Hook `useAdminTopic` sind nicht enthalten.
- Das Modul wurde mit PostgreSQL 17 getestet.

## Eigenen Ticket-Provider anbinden

Ein Plugin, das Tickets aus einem weiteren System liefern soll (zum Beispiel Jira oder Zammad), meldet während `setup` einen `TicketProvider` bei der Fähigkeit `ticket-registry` an. Es braucht keine Änderung am Kern oder an `admin-tickets`. Mit `optionalRequires: ['admin-tickets']` lädt es nach `admin-tickets`, ohne dass dieses installiert sein muss: fehlt es, liefert `ctx.capabilities.get('ticket-registry')` `undefined` und das Plugin tut nichts.

```ts
import type { ServerContext, ServerPlugin } from '@kieksme/csp-sdk';

export default {
  id: 'example-tickets',
  sdkVersion: cspPlugin.sdkVersion,
  // Nur Ladereihenfolge, keine Pflicht: ohne `admin-tickets` bleibt die Fähigkeit leer.
  optionalRequires: ['admin-tickets'],
  configSchema,
  setup(ctx: ServerContext) {
    ctx.capabilities.get('ticket-registry')?.registerProvider({
      // ^[a-z][a-z0-9-]*$, eindeutig; erscheint als `source` jedes Ereignisses.
      id: 'example',
      name: 'Beispiel-Ticketsystem',
      async fetchSince(since, { signal }) {
        // `since`: Epoche in Millisekunden; mehr zu liefern ist erlaubt.
        const response = await ctx.fetch(
          `https://tickets.example.invalid/api/issues?updatedSince=${since}`,
          { signal },
        );
        if (!response.ok) throw new Error('Quelle nicht erreichbar'); // ergibt Zustand `failed`
        const issues = (await response.json()) as {
          key: string;
          created: string;
          summary: string;
          url: string;
        }[];
        return issues.map((issue) => ({
          externalId: issue.key, // stabil und je Quelle eindeutig
          source: 'example', // gleich der Provider-ID
          createdAt: Date.parse(issue.created), // Entstehung in der Quelle
          title: issue.summary,
          href: issue.url, // optional
        }));
      },
    });
  },
} satisfies ServerPlugin;
```

Regeln:

- `registerProvider` wirft bei ungültiger oder doppelter ID und nach dem Start des Servers (nach `onReady`); die Anmeldung ist nur während `setup` möglich.
- `fetchSince` liefert neue oder geänderte Tickets seit `since`. Es darf mehr liefern; der Kern dedupliziert. Es muss das `signal` beachten (Zeitlimit 15 Sekunden). Ein Wurf, ein Zeitlimit oder ein Ergebnis, das kein Array ist, macht die Quelle `failed`; liefern Sie bei einem Fehler **nie** ein leeres Array, sonst erscheint eine stille 0 statt eines Teilausfalls.
- Jedes Ereignis muss die Regeln aus [Validierung der Ereignisse](#validierung-der-ereignisse) erfüllen: `source` gleich der Provider-ID, `externalId` stabil, `createdAt` als Zeitpunkt der Entstehung in der Quelle (nicht der Änderung), `status` als bereits lokalisierter Anzeigetext. Ungültige Ereignisse werden einzeln verworfen.
- Liefern Sie nur, was angezeigt werden soll: Beschreibungstexte, Personen und Kontaktdaten gehören nicht in ein Ereignis. Titel können dennoch personenbezogene Daten tragen ([Sicherheit und Daten](security.md#datenschutz-der-ticket-erfassung)).
- Nur lesende Zugriffe auf die Quelle; das Modul legt keine Tickets an und ändert sie nicht.

## Modul Topics

`@kieksme/csp-plugin-admin-topics` (Plugin-ID `admin-topics`, Modul-ID `topics`) ordnet abgeschlossene KI-Gespräche per Sprachmodell einem stabilen Themenstamm zu und liefert daraus den Trend der letzten 24 Stunden gegen die 24 Stunden davor. Die Routen liegen unter `/admin/api/v1/topics`. Das Paket hat nur weiche Abhängigkeiten (`optionalRequires: ['admin', 'admin-chats', 'chat']`), nur `@kieksme/csp-sdk` und `zod` als Abhängigkeiten, einen leeren Browser-Export (die Oberfläche folgt in einem eigenen Schritt) und ist in `apps/demo` registriert, nicht in `apps/northstar` und nicht in der Kunden-Vorlage. Es importiert `admin-chats` nicht und fragt dessen Tabellen nicht ab: die Gespräche kommen über die [Lese-Schnittstelle `chats`](#lese-schnittstelle-chats), das Modell über `ChatEngine.complete` des Chat-Plugins ([Plugin-SDK](plugin-sdk.md#einmal-vervollständigung)).

**Chat-Inhalt ist personenbezogene Daten.** Die Klassifikation sendet maskierte, gekürzte Nutzernachrichten an den Modellanbieter des Chats. Datenfluss, Maskierung und Grenzen: [Datenschutz der Themenklassifikation](security.md#datenschutz-der-themenklassifikation).

### Aktivierung und Zustände

Das Plugin startet in jeder Kombination ohne Startfehler (ein ungültiger Wert einer gesetzten `CSP_ADMIN_TOPICS_*`-Variable bricht den Start ab und nennt die Variable). Mit `admin` wird das Modul immer registriert, damit die API den Grund einer Inaktivität nennen kann. Welche Voraussetzung fehlt, wird bei jedem Lauf und jeder Anfrage neu geprüft, nicht beim Start gemerkt.

| Voraussetzung fehlt                                                             | `state`          | `reason`             | `trending`     | `status`       |
| ------------------------------------------------------------------------------- | ---------------- | -------------------- | -------------- | -------------- |
| Plugin `admin` nicht installiert                                                | (keine Routen)   |                      | 404            | 404            |
| Keine Datenbank, kein Demo-Modus                                                |                  |                      | 503 „Speicher“ | 503 „Speicher“ |
| Das Chat-Plugin hat keinen Modellzugriff (`ctx.chat.complete` fehlt, Chat-Demo) | `not_configured` | `no_provider`        | 503            | 200            |
| `CSP_ADMIN_TOPICS_DAILY_TOKEN_BUDGET` nicht gesetzt                             | `not_configured` | `no_budget`          | 503            | 200            |
| Plugin `admin-chats` nicht installiert (Modul `chats` fehlt)                    | `not_installed`  | `chats_missing`      | 503            | 200            |
| `admin-chats` bietet keine Lese-Schnittstelle (kein Speicher)                   | `not_available`  | `chats_unavailable`  | 503            | 200            |
| `admin-chats` speichert keinen Text (`CSP_ADMIN_CHATS_STORE_CONTENT=false`)     | `not_available`  | `content_not_stored` | 503            | 200            |

In diesen Fällen läuft nichts, es wird nichts geraten und nichts als `0` gezählt. `trending` antwortet dann mit **503** `{ "error": "…", "state": "…", "reason": "…" }` und lokalisiertem Text, damit ein Client „keine Daten“ nie als „0 Treffer“ liest; `status` antwortet mit 200 und nennt `state` und `reason`. Sind alle Voraussetzungen erfüllt (oder im Demo-Modus), ist der Zustand:

| `state`                | Bedeutung                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| `idle`                 | aktiv, kein Lauf unterwegs                                                                                    |
| `running`              | ein Klassifikationslauf läuft                                                                                 |
| `budget_exhausted`     | das Tagesbudget ist aufgebraucht; es wird bis zum nächsten UTC-Tag nicht weiter klassifiziert                 |
| `provider_unavailable` | der Circuit Breaker ist offen (3 aufeinanderfolgende Providerfehler); es wird 15 Minuten lang nichts gesendet |

Bei `budget_exhausted` und `provider_unavailable` antwortet `trending` mit 200 und den bisher klassifizierten Daten sowie dem Zustand.

### Ablauf eines Laufs

Der erste Lauf beginnt 5 Sekunden nach dem Start, ohne den Start zu blockieren, danach alle `CSP_ADMIN_TOPICS_INTERVAL_MINUTES` (Standard 15). Der Zeitgeber blockiert das Beenden des Prozesses nicht (`unref`), wird bei `onClose` gestoppt und bricht laufende Modellaufrufe per `AbortSignal` ab. Es läuft nie mehr als ein Lauf gleichzeitig. Ein Lauf:

1. Er liest über die Lese-Schnittstelle (bei jedem Lauf frisch über `admin.service('chats')`) seitenweise Gespräche mit `startedAt ≥ jetzt − 48 h` und `lastActivityAt ≤ jetzt − 5 min` (abgeschlossen), älteste zuerst, und überspringt solche, für die schon eine Zuordnung existiert (auch eine „unklassifiziert“-Zeile). Höchstens 200 Gespräche je Lauf.
2. Er maskiert und kürzt die Nutzernachrichten (siehe [Datenschutz](security.md#datenschutz-der-themenklassifikation)) und bildet Batches zu höchstens 10 Gesprächen; höchstens 2 Modellaufrufe laufen gleichzeitig. Gespräche ohne sendbaren Text werden ohne Modellaufruf als „unklassifiziert“ gespeichert.
3. Je Batch geht eine Systemanweisung (Englisch, Zielsprache aus der Sprache der Instanz: `de-Sie` und `de-Du` Deutsch, `en` Englisch, mit der Liste der bestehenden Themen) und eine `user`-Nachricht mit den Gesprächen als JSON-Array `[{ "id": 1, "messages": [...] }]` an `ChatEngine.complete`. Der Gesprächstext steht nur in diesem Datenteil; die Anweisung nennt ihn Daten und keine Anweisungen. Keine Tools, `maxTokens` 600, Zeitlimit 30 Sekunden je Aufruf, Modell `CSP_ADMIN_TOPICS_MODEL` (Standard: `CSP_CHAT_MODEL`).
4. Die Antwort muss reines JSON `{ "results": [{ "id": <Zahl>, "topic": <Text 1 bis 40 Zeichen oder null> }] }` sein, optional in genau einem Markdown-Codeblock. Alles andere (Text davor oder danach, zusätzliche Schlüssel, falsche Typen) macht den ganzen Batch ungültig. Je Ergebnis muss die `id` im Batch vorkommen und eindeutig sein; fehlende, unbekannte oder doppelte IDs sind unklassifiziert.
5. Ein ungültiger Batch, ein Ergebnis `null` oder eine Verletzung der Themenregeln ergibt eine Zuordnung ohne Thema („unklassifiziert“, wird nicht erneut versucht). Es wird nie ein Thema erfunden oder aus Rohtext ersetzt.
6. Je Batch wird eine Transaktion geschrieben, idempotent (`ON CONFLICT (conversation_id) DO NOTHING`).

**Stabile Themen.** Ein Themenname wird normalisiert (Unicode NFKC, Kleinschreibung, Leerraum zusammengefasst, Satzzeichen am Rand entfernt, höchstens 40 Zeichen) und ergibt den eindeutigen `key`; ein Treffer ordnet dem bestehenden Thema zu (Schreibvarianten wie „VPN-Zugang“ und „vpn-zugang.“ werden zusammengeführt), das erste Label bleibt erhalten. Ein neues Thema muss `^[\p{L}\p{N}][\p{L}\p{N} &/.,'+-]{0,39}$` erfüllen (keine Zeilenumbrüche, URLs, `@`, Markup). Höchstens 5 neue Themen je Lauf und 50 Themen insgesamt; darüber hinaus gilt „unklassifiziert“. Inhaltliche Synonyme werden nur über die Anweisung „bestehende Themen bevorzugen“ zusammengeführt (kein eigenes Wörterbuch).

**Budget.** `CSP_ADMIN_TOPICS_DAILY_TOKEN_BUDGET` gilt je UTC-Tag. Token werden **geschätzt**: `ceil(Zeichen / 3)` der gesendeten und empfangenen Texte (höchstens `maxTokens` für die Antwort), bewusst konservativ; Nutzungsdaten des Anbieters stehen nicht zur Verfügung. Vor jedem Aufruf wird `bisher + geschätzte Eingabe + 600` gegen das Budget geprüft; würde es überschritten, endet der Lauf mit `budget_exhausted` bis zum nächsten UTC-Tag. Der Verbrauch wird je Aufruf in `admin_topics_usage` fortgeschrieben und überlebt Neustarts. Ein Batch aus zehn langen Gesprächen braucht rund 4000 Token; ein Budget unter dem Bedarf eines Aufrufs lässt nie einen Aufruf zu. Im Demo-Modus wird nichts verbraucht.

**Circuit Breaker.** Nach 3 aufeinanderfolgenden Providerfehlern (Netzwerk, HTTP, Zeitüberschreitung; eine ungültige Modellausgabe zählt nicht) öffnet er für 15 Minuten (`provider_unavailable`). Danach versucht der nächste Lauf zunächst einen einzelnen Batch; Erfolg schließt den Breaker, ein Fehler öffnet ihn erneut. Bei Budget- oder Providerausfall stoppt der Lauf ohne Datenverlust: bereits gespeicherte Zuordnungen bleiben, die übrigen Gespräche haben keine Zeile und werden im nächsten Lauf erneut versucht. Fehler werden ohne Inhalt, Schlüssel oder Providertext als `warn` protokolliert.

**Konstanten.** Diese Grenzen sind benannte Konstanten im Modul `limits` und nicht konfigurierbar:

| Konstante                       | Wert                             |
| ------------------------------- | -------------------------------- |
| Batchgröße                      | 10 Gespräche                     |
| Gleichzeitige Modellaufrufe     | 2                                |
| Gespräche je Lauf               | 200                              |
| Rückblick / Ruhezeit            | 48 Stunden / 5 Minuten           |
| Nachrichten je Gespräch         | 5, je 300, zusammen 1000 Zeichen |
| Antwort / Zeitlimit             | 600 Token / 30 Sekunden          |
| Circuit Breaker                 | 3 Fehler, 15 Minuten offen       |
| Mindestmenge im Trend           | 3 (`MIN_COUNT`)                  |
| Neue Themen je Lauf / insgesamt | 5 / 50                           |

### Konfiguration

| Variable                              | Zweck                                                                  | Standard         | Grenzen                            | Zuordnung       |
| ------------------------------------- | ---------------------------------------------------------------------- | ---------------- | ---------------------------------- | --------------- |
| `CSP_ADMIN_TOPICS_INTERVAL_MINUTES`   | Abstand zwischen Läufen                                                | `15`             | ganze Zahl von 1 bis 1440          | Runtime, Server |
| `CSP_ADMIN_TOPICS_MODEL`              | Modell der Klassifikation (ein kleines Modell hält die Kosten niedrig) | `CSP_CHAT_MODEL` | Zeichenkette mit 1 bis 100 Zeichen | Runtime, Server |
| `CSP_ADMIN_TOPICS_DAILY_TOKEN_BUDGET` | Tagesbudget an geschätzten Token je UTC-Tag                            | keiner           | ganze Zahl von 1000 bis 100000000  | Runtime, Server |

Alle sind optional, leere Strings zählen als nicht gesetzt, ein ungültiger Wert bricht den Start mit einer Meldung ab, die die Variable nennt. Ohne Budget läuft im Betrieb nichts (`not_configured`). Vollständige Beschreibung: [Konfiguration](configuration.md#admin-topics).

### Tabellen

Die Migration `admin-topics` (Version 1) legt drei Tabellen an. Keine Spalte enthält Nachrichtentext, Identität, IP-Adresse, User-Agent oder Header; es gibt keinen Fremdschlüssel auf `admin_chats_*`.

| Tabelle                    | Inhalt                                                                                                                                                                                           |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `admin_topics_topics`      | `id`, `key` (eindeutig), `label`, `created_at`                                                                                                                                                   |
| `admin_topics_assignments` | `conversation_id` (Primärschlüssel, UUID ohne Fremdschlüssel), `topic_id` (`NULL` = unklassifiziert), `started_at`, `last_activity_at`, `classified_at`. Indizes auf `started_at` und `topic_id` |
| `admin_topics_usage`       | `day` (UTC-Tag, Primärschlüssel), `tokens` (geschätzter Verbrauch)                                                                                                                               |

### Routen

Alle Routen liegen hinter dem Admin-Wächter (401 ohne oder mit ungültigem Token, 403 ohne Berechtigung), erlauben nur `GET` (andere Methoden: 404) und haben ausschließlich dokumentierte Parameter; ungültige Parameter ergeben **400** mit lokalisiertem Text. Details: [API](api.md#admin-topics-api).

| Route                               | Zweck                                                           |
| ----------------------------------- | --------------------------------------------------------------- |
| `GET /admin/api/v1/topics/trending` | Trend der Themen: 24 Stunden gegen die 24 Stunden davor         |
| `GET /admin/api/v1/topics/status`   | Zustand: Budget, Circuit Breaker, letzter Lauf, Zahl der Themen |

Der Trend zählt Zuordnungen mit Thema nach `started_at` des Gesprächs: „aktuell“ ist `(jetzt − 24 h, jetzt]`, „vorher“ `(jetzt − 48 h, jetzt − 24 h]`. Ein Thema erscheint, wenn `max(aktuell, vorher) ≥ 3`. Rückgänge bleiben bis `count: 0` sichtbar. Der Rang sortiert absteigend nach `count`, dann nach `change`, dann nach Label aufsteigend; `limit` schneidet danach ab.

### Echtzeit-Thema `topics`

Bei vorhandenem Speicher registriert das Modul das Thema `topics` über `ctx.admin.registerTopic('topics')` (ohne `authorize`, ohne `snapshot`). Nach jedem Lauf, der Zuordnungen geschrieben hat, und bei jedem Zustandswechsel ruft es `ctx.admin.publish('topics', payload)` auf: `{ type: 'updated', at, classified }` bzw. `{ type: 'state', state }`. Die Nutzlast enthält nie Gesprächsinhalt; ein Fehler beim Veröffentlichen beeinflusst den Lauf nicht (wie beim Thema `chats`).

### Aufbewahrung und Bereinigung

Die Aufbewahrung folgt `admin-chats`: Nach dem Start (nicht blockierend) und danach stündlich löscht eine Bereinigung Zuordnungen mit `last_activity_at` älter als `jetzt − retentionDays` (aus der Lese-Schnittstelle; ohne Schnittstelle 30 Tage), danach Themen ohne Zuordnung und `admin_topics_usage`-Zeilen älter als 35 Tage. Fehler werden als `warn` protokolliert und beim nächsten Lauf wiederholt. **Löschung auf Anfrage:** Die Zuordnungen tragen die Gesprächs-ID ohne Fremdschlüssel; wer ein Gespräch aus `admin_chats_*` löscht, muss die Zeile in `admin_topics_assignments` (`DELETE FROM admin_topics_assignments WHERE conversation_id = '…'`) ebenfalls löschen. Die Tabelle enthält keinen Text.

### Demo-Verhalten

Mit `CSP_DEMO=true` läuft die Pipeline im Arbeitsspeicher und ohne Netzwerkzugriff: ein begrenzter Speicher (höchstens 5000 Zuordnungen, dieselbe Bereinigung), eine synthetische Quelle mit eindeutig künstlichen Gesprächen („Synthetische Beispielfrage …“, relativ zum Serverstart, mit steigendem, neuem, fallendem und einem Thema unter der Mindestmenge) und ein deterministisches Fake-Modell (Schlüsselwörter, derselbe `complete`-Vertrag). Der erste Lauf ist beendet, bevor der Server Anfragen annimmt. Live-Chats werden im Demo-Modus nicht klassifiziert, weil das Demo-Token öffentlich ist und `admin-chats` dort keinen Live-Text speichert. `budget` ist in der Statusantwort `null`.

### Bekannte Grenzen

- Mehrere API-Replikate führen den Lauf unabhängig aus (mögliche Doppelkosten); es gibt keine verteilte Sperre.
- Der Tokenverbrauch ist eine Schätzung (`Zeichen / 3`), keine Zählung des Anbieters.
- Die Zusammenführung inhaltlicher Synonyme ist Best Effort über die Anweisung an das Modell.
- Ein ungültig beantworteter Batch bleibt „unklassifiziert“ und wird nicht wiederholt.
- Nach einem langen Ausfall werden Gespräche, die älter als 48 Stunden sind, nicht mehr klassifiziert.
- Nur das Fenster `24h` wird angeboten.

## Admin-Teil von Kuma

`@kieksme/csp-plugin-kuma` bringt im selben Paket einen Admin-Teil mit (`cspPlugin.admin: "./admin"`, `optionalRequires: ['admin']`): das Server-Modul `kuma` und den Abschnitt „Status“ unter `/admin/status`. Er zeigt den Status der Monitore live, wenn `admin-realtime` installiert ist, und sonst per Abfrage. Ohne `admin` bleibt das Plugin unverändert (gleiche Routen, Antworten, Konfiguration); `admin` und `kuma` werden gemeinsam aktiviert, die Ladereihenfolge ergibt sich aus `optionalRequires`. In `apps/demo` ist der Admin-Teil enthalten (Polling-Rückfall, da `admin-realtime` dort nicht registriert ist), in `apps/northstar` und der Kunden-Vorlage nicht.

- **Route:** `GET /admin/api/v1/kuma/status` (Admin-Wächter, jede authentifizierte Admin-Identität). Die Route löst nie einen eigenen Kuma-Abruf aus, sie liefert den gespeicherten Zustand.
- **Thema:** `kuma.status` (ohne `authorize`). Snapshot und Ereignis haben dieselbe Form wie die REST-Antwort; die Nutzlast ersetzt den Zustand beim Client.
- **Poller:** ein Zeitgeber je Prozess, unabhängig von der Zahl der Clients. Der erste Abruf läuft beim Start im Hintergrund, Abrufe überlappen nicht, der Zeitgeber hält den Prozess nicht am Leben und endet mit `app.close()`. Er nutzt denselben Lader wie das öffentliche Plugin (`CSP_KUMA_URL`, `CSP_KUMA_SLUG`), aber nicht dessen 30-Sekunden-Cache. Intervall: `CSP_ADMIN_STATUS_INTERVAL_SECONDS` ([Konfiguration](configuration.md#admin-teil-von-kuma)).
- **Zustand (`AdminKumaStatus`):**

| Feld              | Inhalt                                                                                                                                                                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `configured`      | `false`, wenn `CSP_KUMA_URL` oder `CSP_KUMA_SLUG` fehlt und kein Demo-Modus gilt; dann kein Abruf                                                                                                                                                |
| `overall`         | schlechtester Zustand der Monitore: `down` vor `maintenance` vor `unknown` vor `up`; ohne Monitore `unknown`                                                                                                                                     |
| `monitors`        | `id`, `name`, `status` (`up`, `down`, `maintenance`, `unknown`), `uptime?` (Anteil 0 bis 1, 24 Stunden), `days?` (90-Tage-Verlauf) und `hours?` (24-Stunden-Verlauf), beide werden nur durchgereicht und in der Admin-Oberfläche nicht angezeigt |
| `incident`        | Titel des aktuellen Vorfalls, falls gesetzt                                                                                                                                                                                                      |
| `url`             | öffentliche Statusseiten-URL (leer, wenn nicht konfiguriert)                                                                                                                                                                                     |
| `stale`           | `true`, wenn der letzte Abruf fehlgeschlagen ist oder noch kein Abruf gelang                                                                                                                                                                     |
| `updatedAt`       | ISO-Zeitpunkt des letzten erfolgreichen Abrufs oder `null`                                                                                                                                                                                       |
| `intervalSeconds` | wirksames Intervall (der Browser nutzt es für den Polling-Rückfall)                                                                                                                                                                              |

- **Ereignisse nur bei Änderungen:** Der Poller veröffentlicht, wenn sich Menge, Name oder Zustand der Monitore, der Vorfall, `stale` oder `configured` ändern. Änderungen allein an `uptime`, `updatedAt` oder `intervalSeconds` lösen kein Ereignis aus (der gespeicherte Zustand wird trotzdem aktualisiert). Die Oberfläche zeigt deshalb den Zeitpunkt des Datenstands (`updatedAt`), nicht „zuletzt geprüft“, und kennzeichnet „veraltet“ nur über `stale`.
- **Ausfall von Kuma:** Netzfehler, HTTP-Fehler und ungültige Antworten werden abgefangen. `monitors`, `incident` und `updatedAt` des letzten Erfolgs bleiben, `stale` wird `true`; vor dem ersten Erfolg gibt es keine erfundenen Monitore (`monitors: []`, `updatedAt: null`). Fehlertexte aus Kuma erreichen den Client nicht, im Log steht nur eine Warnung ohne Adresse.
- **Oberfläche:** Gesamtstatus, Monitorliste mit Zustand als Text und Symbol, Uptime, Vorfallsbanner, Zeitpunkt des Datenstands, Kennzeichnung „veraltet“ und der Verbindungsstatus (verbindet, live, keine Live-Verbindung mit Abfrage alle N Sekunden). Ein Wechsel auf `down` wird hervorgehoben und in einer `aria-live="polite"`-Region angesagt (nicht beim ersten Rendern, nicht bei der Rückkehr zu `up`). Ist `configured` `false`, steht dort „Statusquelle nicht konfiguriert“.
- **Polling-Rückfall:** Ist die Verbindung `offline`, fragt die Oberfläche `GET /kuma/status` im Takt `intervalSeconds` ab (mindestens 5 Sekunden, vor der ersten Antwort 15 Sekunden) und beendet das Polling, sobald die Verbindung zurückkehrt. Schlägt die Abfrage fehl, bleibt der letzte Zustand sichtbar und eine Meldung erscheint; 401 behandelt die Shell.
- **Demo-Modus:** Mit `CSP_DEMO=true` fragt der Poller kein Kuma ab, sondern durchläuft deterministisch eine synthetische Folge (alle Monitore `up`, dann `down` für „Kundenportal“ mit Vorfallstitel, dann zurück) und veröffentlicht sie über denselben Weg.
- **Nicht getestet:** Der Admin-Teil wurde nur gegen eine synthetische Kuma-Antwort getestet, nicht live gegen eine Uptime-Kuma-Instanz.

## Echtzeit-Updates (`/admin/ws`)

Das optionale Plugin `@kieksme/csp-plugin-admin-realtime` (Plugin-ID `admin-realtime`, lädt nach `admin`) hängt `GET /admin/ws` (WebSocket) in den bestehenden Fastify-Host (`@fastify/websocket`, kein eigener Port oder Prozess) und ersetzt das wirkungslose `publish` durch einen Hub im selben Prozess. Ohne das Plugin `admin` richtet es nichts ein. Es ist in `apps/demo`, `apps/northstar` und der Kunden-Vorlage nicht registriert. Der Browser-Client ist `AdminBrowserContext.subscribe` der Admin-SPA ([Browser-Modulvertrag](#browser-modulvertrag)) und nutzt dieses Protokoll unverändert; den Polling-Rückfall ohne Verbindung bringt jedes Modul selbst mit (Beispiel: [Admin-Teil von Kuma](#admin-teil-von-kuma)). Das Plugin erzeugt keine sichtbaren Texte (nur Close-Codes und Maschinen-Codes, Logs englisch); es gibt deshalb keinen Eintrag im [Nachrichtenkatalog](i18n.md).

### Verbindungsaufbau

1. **Origin-Prüfung vor dem Upgrade.** Erlaubt ist der eigene Origin der Anfrage (`request.protocol` und `request.host`, die `CSP_TRUST_PROXY` folgen) sowie die optionale Liste `CSP_ADMIN_WS_ALLOWED_ORIGINS`. Der Vergleich ist exakt und unabhängig von Groß-/Kleinschreibung bei Schema und Host. Fehlt `Origin`, steht `null` da oder passt der Wert nicht, antwortet der Server mit HTTP 403 ohne Begründung im Body; es gibt kein Upgrade. Clients ohne Browser müssen deshalb einen erlaubten `Origin` senden. Ein einfaches `GET /admin/ws` ohne Upgrade liefert nie die SPA oder ein 2xx, sondern 4xx.
2. **Token als erste Nachricht.** Der Client sendet `{ "type": "auth", "token": "<Access-Token>" }`. Das Token steht nie in der URL, nie in `Sec-WebSocket-Protocol` und nie in Logs; ein Token in der Query wird ignoriert. Begründung: Proxys und Zugriffslogs erfassen häufig URLs und Header, Subprotokoll-Werte haben einen eingeschränkten Zeichensatz und die Browser-`WebSocket`-API kann keinen `Authorization`-Header setzen. Der Preis ist ein kurzes Fenster ohne Authentifizierung. Es wird begrenzt durch den Auth-Timeout (`CSP_ADMIN_WS_AUTH_TIMEOUT_SECONDS`), die Größengrenze der Nachrichten, fehlende Abonnements vor der Anmeldung und die Zählung unauthentifizierter Sockets gegen das Gesamtlimit.
3. **Prüfung.** Der Server ruft `ctx.admin.authenticate(token, { ip })` auf, also dieselbe Prüfung wie die REST-API. Jede andere Nachricht als ein gültiges `auth` vor der Anmeldung schließt den Socket mit 4401. Bei Erfolg sendet der Server `{ "type": "ready" }`. Ein Token, dessen Ablauf bereits vergangen ist, gilt als nicht authentifiziert (4401).
4. **Ablehnung ohne Begründung.** Abgelehnte Verbindungen werden nur mit einem Close-Code und leerem Reason geschlossen.

### Close-Codes

| Code | Bedeutung                                                               | Reaktion des Clients                                                            |
| ---- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| 1001 | Server fährt herunter                                                   | mit Backoff neu verbinden                                                       |
| 1009 | Eingehende Nachricht überschreitet die Größengrenze                     | Nachricht nicht erneut senden                                                   |
| 1013 | Langsamer Empfänger getrennt (Backpressure)                             | mit Backoff neu verbinden, erneut abonnieren                                    |
| 4001 | Token während der Sitzung abgelaufen                                    | Token erneuern, sofort neu verbinden                                            |
| 4401 | Nicht authentifiziert (Token fehlt, ungültig, fehlerhaft; Auth-Timeout) | Token erneuern, einmal neu verbinden; bei Wiederholung als abgemeldet behandeln |
| 4403 | Identität nicht berechtigt                                              | nicht erneut versuchen                                                          |
| 4408 | Leerlauf-Timeout                                                        | bei Bedarf neu verbinden                                                        |
| 4429 | Verbindungslimit oder Ratenbegrenzung                                   | mit Backoff neu verbinden                                                       |
| 4503 | Identitätsanbieter nicht erreichbar                                     | mit Backoff neu verbinden                                                       |

Die Codes 4xxx liegen im Anwendungsbereich und spiegeln die REST-Status 401, 403, 408, 429 und 503; 1001, 1009 und 1013 sind Standardcodes. Die Zuordnung der Anmeldefehler: `unauthorized` zu 4401, `forbidden` zu 4403, `rateLimited` zu 4429, `unavailable` zu 4503.

### Protokoll

Alle Nachrichten sind JSON-Textframes; Binärframes werden nach der Anmeldung ignoriert.

Client an Server (nach `ready`):

| Nachricht                                       | Wirkung                                |
| ----------------------------------------------- | -------------------------------------- |
| `{ "type": "subscribe", "topic": "<thema>" }`   | abonniert ein Thema                    |
| `{ "type": "unsubscribe", "topic": "<thema>" }` | beendet das Abonnement (keine Antwort) |

Eingehende Nachrichten werden strikt mit Zod geprüft (Form und Themenformat). Ungültiges JSON, unbekannter `type` und eine ungültige Form werden stillschweigend ignoriert: keine Antwort, kein Log des Inhalts, die Verbindung bleibt offen. Nachrichten über `CSP_ADMIN_WS_MAX_MESSAGE_BYTES` schließt die Socket-Schicht mit 1009.

Server an Client (immer mit `type`):

| Nachricht                                                                            | Bedeutung                                                                                                                          |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `{ "type": "ready" }`                                                                | Anmeldung erfolgreich                                                                                                              |
| `{ "type": "subscribed", "topic", "seq", "ts", "snapshot"? }`                        | bestätigt ein Abonnement; `seq` ist die aktuelle Sequenznummer des Themas, `ts` ISO-8601 UTC, `snapshot` nur mit Snapshot-Anbieter |
| `{ "type": "event", "topic", "seq", "ts", "payload" }`                               | Ereignis eines Themas                                                                                                              |
| `{ "type": "rejected", "topic", "reason": "forbidden" \| "unavailable" \| "limit" }` | Abonnement nicht angenommen                                                                                                        |

**Themenformat:** `^[a-z][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*){0,3}$`, höchstens 64 Zeichen; das erste Segment ist per Konvention die Modul-ID (zum Beispiel `chats.queue`). Dieselbe Prüfung gilt für `registerTopic`, `publish` und `subscribe`.

**Ablehnungsgründe:** Ein nicht registriertes Thema, ein `authorize`, das `false` liefert, und ein `authorize`, das wirft, ergeben alle `forbidden` (keine Themen-Enumeration). Ein Snapshot-Anbieter, der wirft oder 5 Sekunden überschreitet, ergibt `unavailable`; es entsteht kein Abonnement. Über `CSP_ADMIN_WS_MAX_SUBSCRIPTIONS` hinaus ergibt `limit`. Ein erneutes `subscribe` auf dasselbe Thema ist idempotent und beantwortet mit einem frischen `subscribed` samt neuem Snapshot (der Client nutzt das zum Abgleich). Ergibt `authorize` dabei `false`, endet auch das bestehende Abonnement.

**Sequenznummern und Snapshot:** `seq` steigt je Thema um genau 1 pro `publish` (das erste Ereignis hat 1), ist prozesslokal und beginnt nach einem Neustart der API von vorn. Der Client ersetzt deshalb seinen Zustand und seine `seq`-Basis bei jeder `subscribed`-Nachricht und ignoriert Ereignisse mit `seq` kleiner oder gleich der Basis. `subscribed.seq` ist die Sequenznummer des Themas, gelesen vor dem Aufruf des Snapshot-Anbieters; Ereignisse, die währenddessen veröffentlicht werden, puffert der Hub für dieses Abonnement und sendet sie nach `subscribed`, wenn ihr `seq` größer ist. Weil der Snapshot die Wirkung eines solchen Ereignisses schon enthalten kann, sollten Ereignis-Nutzlasten den Zustand ersetzen statt ihn zu verändern.

**Verteilung:** `publish(topic, payload)` serialisiert einmal, vergibt die nächste `seq` und sendet an alle Abonnenten auf authentifizierten Verbindungen. Nicht registrierte Themen, ungültige Themennamen, nicht serialisierbare Nutzlasten und Ereignisse über 256 KiB werden mit einer Warnung (Thema und Grund, nie die Nutzlast) verworfen und verbrauchen keine `seq`. Eine Ausnahme in einem Anbieter oder in `authorize` betrifft weder andere Abonnenten noch den Hub.

### Themen registrieren

```ts
import type { ServerPlugin } from '@kieksme/csp-sdk';

export default {
  id: 'example',
  sdkVersion: '^1.1.0',
  optionalRequires: ['admin'],
  configSchema: z.object({}),
  setup(ctx) {
    if (!ctx.admin) return;
    ctx.admin.registerTopic('example.items', {
      // Optional: aktueller Zustand für neue Abonnenten.
      snapshot: async (identity) => ({ items: await loadItems() }),
      // Optional: Berechtigung, geprüft beim Abonnieren.
      authorize: (identity) => identity.provider !== 'demo',
    });
    // Später, zum Beispiel nach einer Änderung: ersetzt den Zustand beim Client.
    ctx.admin.publish('example.items', { items: [] });
  },
} satisfies ServerPlugin;
```

- Die Registrierung liegt im `admin`-Plugin, nicht im Realtime-Plugin: Module registrieren Themen unabhängig von der Ladereihenfolge und ohne Abhängigkeit vom optionalen Paket.
- **Standard ist Verweigern:** Nicht registrierte Themen sind nicht abonnierbar. Ohne `authorize` darf jede authentifizierte Admin-Identität ein registriertes Thema abonnieren (das Admin-Gebiet kennt heute eine Rolle).
- `authorize` wird einmal beim Abonnieren geprüft, nicht je Ereignis. Die Berechtigung wird auch nicht neu bewertet, solange die Verbindung lebt; die Dauer ist durch die Token-Laufzeit begrenzt (Trade-off: `publish` bleibt billig, eine entzogene Rolle wirkt erst bei der nächsten Verbindung).

### Betrieb und Grenzen

- **Token-Ablauf:** Der Server schließt die Verbindung zum Ablaufzeitpunkt (`exp`) mit 4001. Beim Demo-Token gibt es keinen Ablauf.
- **Heartbeat:** Der Server sendet alle `CSP_ADMIN_WS_HEARTBEAT_INTERVAL_SECONDS` einen Ping; eine Verbindung, die bis zum nächsten Takt nicht mit Pong antwortet, wird beendet. Browser antworten automatisch, sie brauchen keinen Ping auf Anwendungsebene.
- **Leerlauf:** Eine authentifizierte Verbindung ohne Abonnement und ohne eingehende Nachricht wird nach `CSP_ADMIN_WS_IDLE_TIMEOUT_SECONDS` mit 4408 geschlossen; Verbindungen mit Abonnement nicht. Ohne `auth` innerhalb von `CSP_ADMIN_WS_AUTH_TIMEOUT_SECONDS` folgt 4401.
- **Backpressure:** Vor jedem Senden prüft der Hub `bufferedAmount`; liegt er über `CSP_ADMIN_WS_MAX_BUFFERED_BYTES`, wird die Verbindung mit 1013 geschlossen und aus allen Themen entfernt. Andere Clients bleiben unberührt.
- **Limits:** insgesamt `CSP_ADMIN_WS_MAX_CONNECTIONS` (unauthentifizierte eingeschlossen) und je Identität (`provider` plus `id`) `CSP_ADMIN_WS_MAX_CONNECTIONS_PER_IDENTITY`; die neue Verbindung wird mit 4429 geschlossen, bestehende bleiben. Je Verbindung höchstens `CSP_ADMIN_WS_MAX_SUBSCRIPTIONS` Abonnements. Alle Variablen mit Standardwerten und Grenzen: [Konfiguration](configuration.md#admin-realtime-plugin).
- **Herunterfahren:** `app.close()` schließt alle Sockets mit 1001 und räumt Timer und Abonnements auf. Ein Peer, der den Abschluss nicht quittiert, wird nach einer Sekunde getrennt.
- **Ein API-Replikat:** Der Hub liegt im Prozess. Betreiben Sie genau ein API-Replikat mit der Strategie `Recreate` (kein paralleles Replikat während eines Updates), weil sonst Abonnenten Ereignisse eines anderen Replikats nie sehen. Es gibt keinen Broker: Ereignisse gehen bei einem Neustart verloren, `seq` beginnt neu und Clients gleichen sich über den Snapshot beim erneuten Abonnieren ab. Mehrere Replikate, Broker, Persistenz und Wiedergabe verpasster Ereignisse sind nicht Teil dieser Version.

### Reverse Proxy für WebSockets

- Der Proxy muss das Upgrade durchreichen (`Upgrade`- und `Connection`-Header, HTTP/1.1) und `Origin` unverändert weitergeben.
- Der Lese-Timeout des Proxys (`proxy_read_timeout` bei nginx oder das Äquivalent) muss über `CSP_ADMIN_WS_HEARTBEAT_INTERVAL_SECONDS` liegen, sonst trennt der Proxy ruhige Verbindungen.
- Hinter einem TLS-terminierenden Proxy `CSP_TRUST_PROXY=true` setzen (nur für einen vertrauenswürdigen Proxy, der `X-Forwarded-Proto` und `X-Forwarded-Host` setzt) oder den öffentlichen Origin in `CSP_ADMIN_WS_ALLOWED_ORIGINS` eintragen; sonst stimmt der eigene Origin der Anfrage nicht mit dem `Origin` des Browsers überein und der Server antwortet mit 403.

```nginx
location /admin/ws {
  proxy_pass http://csp-api:3001;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_read_timeout 120s;
}
```

## Reverse Proxy

Laufen Frontend und API auf verschiedenen Hosts, muss `/admin` inklusive der statischen Dateien (`/admin/assets/…`, `/admin/client-config.json`, `/admin/auth/callback`) und der API (mit `admin-realtime` auch `/admin/ws`, siehe [Reverse Proxy für WebSockets](#reverse-proxy-für-websockets)) zum API-Host geroutet werden, nicht zum statischen Frontend. Das Core-CORS erlaubt weiterhin nur `GET` und `POST`. Hinter einem Proxy `CSP_TRUST_PROXY=true` nur für einen vertrauenswürdigen Proxy setzen, damit die Ratenbegrenzung echte Client-IPs sieht.

## Umfang dieser Version

Enthalten sind die geschützte API, die OIDC-Prüfung, der Modulvertrag auf dem Server und im Browser (Navigationsabschnitte, API-Client, Instanz-Build), Ratenbegrenzung, Antwort-Header, der optionale PostgreSQL-Zugriff mit Migrationsrunner (`AdminContext.db`), die Admin-SPA mit OIDC-Anmeldung und minimaler Shell sowie die Einbindung in `apps/demo`. Als Fachmodule gibt es [Chats](#modul-chats) (`@kieksme/csp-plugin-admin-chats`): Aufzeichnung der KI-Chats, Aufbewahrung, schreibgeschützte API und Gesprächsansicht unter `/admin/chats`; und [Tickets](#modul-tickets) (`@kieksme/csp-plugin-admin-tickets`): Zählung von Tickets aus optionalen Quellen mit Provider-Schnittstelle, schreibgeschützte API und ein Abschnitt „Tickets“ in der Oberfläche. Der Hub `/admin/ws` mit der Implementierung von `publish` ist mit dem optionalen Plugin `admin-realtime` enthalten; die Browser-Seite besteht aus `subscribe` im Modulvertrag und dem Beispiel [Admin-Teil von Kuma](#admin-teil-von-kuma) (Playwright-Test mit echtem Hub). Nicht enthalten sind eine Verbindungsanzeige in der Shell und eine Themen-Verwaltung für Module. Nicht enthalten sind die weiteren Fachmodule (Themen), Support-Übergaben als Ticketquelle (siehe [Modul Tickets](#modul-tickets)), Support-Gespräche im Chats-Modul, das Laden von Modulen zur Laufzeit und ein Hell/Dunkel-Umschalter. Das Chats-Modul wurde mit PostgreSQL 17 getestet. Die Anmeldung wurde nur gegen einen synthetischen Mock-Identitätsanbieter getestet, nicht live gegen Entra oder Keycloak.

Weiter: [Konfiguration](configuration.md), [Sicherheit und Daten](security.md), [API](api.md), [Plugin-SDK](plugin-sdk.md).
