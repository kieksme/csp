# Admin-Plugin

`@kieksme/csp-plugin-admin` (Plugin-ID `admin`) stellt eine geschützte JSON-API für Administrations-Module und eine minimale Admin-Oberfläche (Single-Page-App, SPA) unter `/admin` bereit. Die Oberfläche meldet Administratoren per OIDC an und zeigt eine Shell mit Kopfzeile, Konto-Menü und Navigation. Module können optional auf eine eigene PostgreSQL-Datenbank zugreifen (`AdminContext.db`, [Datenbank und Migrationen](#datenbank-und-migrationen)). Das erste Fachmodul ist [Chats](#modul-chats) (`@kieksme/csp-plugin-admin-chats`). Das optionale Plugin `admin-realtime` ergänzt serverseitig einen WebSocket-Hub für Live-Updates unter `/admin/ws` ([Echtzeit-Updates](#echtzeit-updates-adminws)). Den Modulvertrag im Browser, die Browser-Anbindung an `/admin/ws` (Hook, Statusanzeige, Polling-Rückfall) und einen Hell/Dunkel-Umschalter gibt es in dieser Version noch nicht.

## Architektur und Pfade

- Das Plugin läuft im bestehenden Fastify-Host der Instanz. Es gibt keinen zusätzlichen Prozess und keinen zusätzlichen Port.
- Alle Routen liegen unter `/admin/api/v1`. Das Plugin selbst liefert `GET /admin/api/v1/me`; weitere Routen kommen von Admin-Modulen unter `/admin/api/v1/<modul-id>/…`.
- `GET /admin`, `GET /admin/client-config.json` und die statischen Dateien der Oberfläche liegen außerhalb von `/admin/api` (siehe [Oberfläche](#oberfläche)). Ohne das Plugin antwortet jeder `/admin*`-Pfad mit 404 und keine bestehende Route ändert sich.
- Das Plugin ist in `apps/demo` eingetragen (siehe [Demo-Modus](#demo-modus)). In `apps/northstar` und in der Kunden-Vorlage ist es nicht enthalten; es gehört wie jedes andere Plugin über `csp plugin add @kieksme/csp-plugin-admin` in die Instanz.

## Oberfläche

Die Admin-SPA ist ein eigener Vite-Build im Paket (Quellen `packages/plugin-admin/spa/`, Ausgabe `dist/spa/`), der mit dem Paket veröffentlicht wird. Der Server des Plugins liest `dist/spa` beim Start einmal in einen In-Memory-Index (relativer Pfad zu Datei und Content-Type) und liefert sie im API-Prozess aus; es gibt keinen zusätzlichen Prozess, keine zusätzliche Server-Abhängigkeit und kein Dateisystem-Lookup pro Anfrage, sodass Pfad-Traversal ausgeschlossen ist. Änderungen an der SPA brauchen deshalb einen Neustart der API (nur in der Entwicklung relevant). Der Content-Type richtet sich nach einer Allowlist der Endungen (`html`, `js`, `css`, `svg`, `png`, `json`, `woff2`, `txt`, sonst `application/octet-stream`). Der Browser-Export (`./browser`) importiert keinen Code der SPA, sie gelangt also nie in das öffentliche Portal-Bundle. Der Browser-Export (`./browser`) importiert keinen Code der SPA, sie gelangt also nie in das öffentliche Portal-Bundle.

| Pfad                                                | Antwort                                                                                                         |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `GET`/`HEAD /admin`, `/admin/`, `/admin/index.html` | `index.html` der SPA                                                                                            |
| `/admin/auth/callback`                              | Rückkehrpfad der Anmeldung (`index.html`, die SPA verarbeitet `code` und `state`)                               |
| `/admin/<pfad ohne Punkt im letzten Segment>`       | `index.html` (SPA-Fallback; die SPA zeigt für unbekannte Pfade „Seite nicht gefunden“)                          |
| `/admin/assets/…` und andere Dateien                | statische Datei mit passendem Content-Type; eine fehlende Datei (Punkt im letzten Segment) ergibt 404, nie HTML |
| `/admin/client-config.json`                         | Konfiguration für die SPA, siehe unten                                                                          |
| `/admin/api/…`                                      | nie vom Fallback beantwortet; unbekannte Pfade bleiben 404 hinter dem Wächter                                   |

Andere Methoden als `GET` und `HEAD` auf Nicht-API-Pfaden ergeben 404. Pfad-Traversal (`..`, kodiert, mit Backslash oder NUL) liefert nie Dateien außerhalb des Index, sondern 404 oder `index.html`. Ist das Paket nicht gebaut und fehlt `dist/spa/index.html`, startet der Host trotzdem, schreibt beim Start eine `warn`-Meldung mit dem Hinweis, die SPA zu bauen, und `/admin` sowie Pfade darunter außerhalb der API antworten 404; die API und `client-config.json` bleiben unberührt.

Die Oberfläche zeigt im angemeldeten Zustand eine Kopfzeile mit Titel „Administration“ plus Instanzname, im Demo-Modus mit der Kennzeichnung „Demo, synthetische Daten“, und dem Konto-Menü (Menü-Button mit dem Namen aus `/admin/api/v1/me`; das Menü enthält Name, Anbieter und „Abmelden“), die Navigation (unter 768 px Breite hinter einem Menü-Button) mit dem Eintrag „Startseite“ und eine Startseite mit dem Leerzustand „Noch keine Module installiert“. Texte, `lang` und Dokumenttitel folgen der Instanz-Locale (`de-Sie`, `de-Du`, `en`, siehe [Mehrsprachigkeit](i18n.md)); die Texte stehen im Katalog des Plugins unter `admin.ui.*`. Bedienung per Tastatur, Skip-Link, Fokusführung und ein responsives Layout ab 320 px Breite sind Teil der Oberfläche. Es gibt nur ein helles Theme.

Die SPA hat ein eigenes, schmales Stylesheet mit festen Farben und folgt nicht `theme.tokens` des Portals: Akzent `--accent` (Blau, `#0b5cad`) und Fehlerfarbe `--danger` (Rot, `#b42318`, im Portal heißt `--danger` ebenfalls so, ist dort aber orange). Der Demo-Hinweis ist eine Information mit Akzentbalken; `--danger` ist Fehlern, dem Hinweis „Sitzung abgelaufen“ und der Demo-Kennzeichnung in der Kopfzeile vorbehalten.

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

Die Identitäts-ID ist bei Entra die `oid`, sonst `sub`. Zugriff erhält, wer in `CSP_ADMIN_ALLOWED_SUBJECTS` steht **oder** die in `CSP_ADMIN_REQUIRED_ROLE` genannte Rolle im Rollen-Claim trägt; sind beide Regeln gesetzt, genügt eine. Der Rollen-Claim muss ein Array aus Strings sein, jeder andere Typ zählt als „keine Rollen“. Pfadsegmente werden nur gegen eigene Eigenschaften geprüft.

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
{ "id": "…", "name": "…", "provider": "entra", "oid": "…" }
```

`provider` ist `entra`, `keycloak`, `oidc` (Preset `generic`) oder `demo`. `oid` erscheint nur bei Entra, `demo: true` nur bei der Demo-Identität. `name` ist der Claim `name`, sonst `preferred_username`, sonst ein lokalisierter Standardname; auf 200 Zeichen gekürzt. Die Antwort enthält weder Token noch Claims, Scopes, Rollen oder Ablaufzeit.

## Konfiguration

Alle Variablen werden zur Laufzeit am API-Host gelesen und sind rein serverseitig. Sie gehören nie zu `publicConfig` oder zum Browser-Bundle. Leere Strings zählen als nicht gesetzt. Die Werte werden beim Start in `createServer` geprüft, bevor Routen entstehen.

| Variable                          | Zweck                                                                                            | Pflicht                                               | Standard                                                               | Grenzen und Regeln                                                         | Zuordnung       |
| --------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------- | --------------- |
| `CSP_ADMIN_OIDC_PRESET`           | Anbieter-Preset                                                                                  | ja, sobald ein Identitätsanbieter konfiguriert wird   | keiner                                                                 | `entra`, `keycloak` oder `generic`                                         | Runtime, Server |
| `CSP_ADMIN_OIDC_TENANT_ID`        | Entra-Tenant; Issuer wird zu `https://login.microsoftonline.com/<tenant>/v2.0`                   | ja bei `entra`                                        | keiner                                                                 | GUID; bei `keycloak` und `generic` verboten                                | Runtime, Server |
| `CSP_ADMIN_OIDC_ISSUER`           | Issuer-URL, zum Beispiel die Keycloak-Realm-URL                                                  | ja bei `keycloak` und `generic`                       | keiner                                                                 | nur `https:`, ohne Zugangsdaten, Query und Fragment; bei `entra` verboten  | Runtime, Server |
| `CSP_ADMIN_OIDC_CLIENT_ID`        | OIDC-Client-ID                                                                                   | ja                                                    | keiner                                                                 | nicht leer                                                                 | Runtime, Server |
| `CSP_ADMIN_OIDC_AUDIENCE`         | erwarteter `aud`-Wert                                                                            | nein                                                  | Client-ID                                                              | nicht leer                                                                 | Runtime, Server |
| `CSP_ADMIN_OIDC_SCOPE`            | Scope, den das Token tragen muss                                                                 | nein                                                  | `entra`: `Admin.Access`; andere Presets: keiner (keine Scope-Prüfung)  | ein Scope ohne Leerzeichen                                                 | Runtime, Server |
| `CSP_ADMIN_OIDC_ROLES_CLAIM`      | Punkt-getrennter Pfad zum Rollen- oder Gruppen-Claim                                             | nein                                                  | `entra`: `roles`; `keycloak`: `realm_access.roles`; `generic`: `roles` | keine leeren Segmente; `__proto__`, `constructor` und `prototype` verboten | Runtime, Server |
| `CSP_ADMIN_REQUIRED_ROLE`         | Rollen- oder Gruppenwert, den der Benutzer tragen muss                                           | Regel: mindestens eine von beiden Berechtigungsregeln | keiner                                                                 | nicht leer                                                                 | Runtime, Server |
| `CSP_ADMIN_ALLOWED_SUBJECTS`      | Kommagetrennte Liste stabiler Benutzer-IDs (Entra: `oid`, sonst `sub`)                           | Regel: mindestens eine von beiden Berechtigungsregeln | keiner                                                                 | Einträge nicht leer; bei Entra GUIDs                                       | Runtime, Server |
| `CSP_ADMIN_RATE_LIMIT_PER_MINUTE` | Anfragen je Client und Minute unter `/admin/api/*`                                               | nein                                                  | `120`                                                                  | ganze Zahl von 1 bis 10000                                                 | Runtime, Server |
| `CSP_ADMIN_DATABASE_URL`          | PostgreSQL-Verbindung für Admin-Module ([Datenbank und Migrationen](#datenbank-und-migrationen)) | nein                                                  | keiner (kein Datenbankzugriff)                                         | URL mit Schema `postgres://` oder `postgresql://`; Runtime-Secret          | Runtime, Server |

### Startregeln

- Der Demo-Modus ist nur aktiv, wenn `CSP_DEMO=true` gilt **und** keine Variable `CSP_ADMIN_OIDC_*` gesetzt ist. Er braucht keine weitere Admin-Variable.
- In jedem anderen Fall ist die vollständige Konfiguration Pflicht: Preset, das passende Tenant oder Issuer, Client-ID und mindestens eine der Variablen `CSP_ADMIN_REQUIRED_ROLE` und `CSP_ADMIN_ALLOWED_SUBJECTS`. Fehlt der Identitätsanbieter oder die Berechtigungsregel, bricht der Start des API-Hosts mit einer Fehlermeldung ab, die die Variable nennt (fail closed).
- Demo plus irgendein Wert in `CSP_ADMIN_OIDC_*` verlangt ebenfalls die vollständige Konfiguration.
- `CSP_ADMIN_DATABASE_URL` ist immer optional. Ein gesetzter Wert wird auch im Demo-Modus geprüft: eine URL ohne Schema `postgres:` oder `postgresql:` (oder ein Wert, der keine URL ist) bricht den Start ab. Die Fehlermeldung nennt nur den Variablennamen und die Regel, nie den Wert.

Beispiel (Keycloak, synthetische Werte):

```sh
CSP_ADMIN_OIDC_PRESET=keycloak
CSP_ADMIN_OIDC_ISSUER=https://sso.example.invalid/realms/portal
CSP_ADMIN_OIDC_CLIENT_ID=csp-admin
CSP_ADMIN_REQUIRED_ROLE=portal-admin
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
3. Berechtigung: entweder eine App-Rolle (zum Beispiel `portal-admin`) definieren, Benutzern oder Gruppen zuweisen und in `CSP_ADMIN_REQUIRED_ROLE` eintragen, oder die `oid`s der erlaubten Benutzer in `CSP_ADMIN_ALLOWED_SUBJECTS` auflisten.
4. Redirect-URIs für die Admin-SPA: Plattform „Single-Page-Anwendung“ hinzufügen (Authorization Code Flow mit PKCE, kein Client-Geheimnis), Redirect-URI `https://<host>/admin/auth/callback` und Abmelde-URL `https://<host>/admin/` eintragen. Unter „API-Berechtigungen“ die delegierte Berechtigung `Admin.Access` für die eigene API erteilen (Admin-Zustimmung nach Bedarf). Refresh-Tokens für SPAs sind bei Entra befristet; läuft die Sitzung ab, verlangt die SPA eine neue Anmeldung.

Die Entra-Werte dieses Plugins sind unabhängig von `CSP_ENTRA_*` des Support-Profils. Sovereign Clouds werden nicht unterstützt.

### Keycloak

1. Realm anlegen oder verwenden; die Realm-URL (`https://<host>/realms/<realm>`) ist `CSP_ADMIN_OIDC_ISSUER`.
2. Client anlegen und die Client-ID in `CSP_ADMIN_OIDC_CLIENT_ID` eintragen.
3. Realm-Rolle (zum Beispiel `portal-admin`) anlegen, Benutzern zuweisen und in `CSP_ADMIN_REQUIRED_ROLE` eintragen. Der Standard-Rollenpfad ist `realm_access.roles`.
4. Für die Admin-SPA den Client als öffentlichen Client (kein Client-Geheimnis) mit „Standard flow“ und PKCE-Methode `S256` einrichten. „Valid redirect URIs“: `https://<host>/admin/auth/callback`; „Valid post logout redirect URIs“: `https://<host>/admin/`; „Web origins“: `https://<host>`.
5. Audience-Mapper am Client einrichten, damit `aud` die Client-ID (oder den Wert aus `CSP_ADMIN_OIDC_AUDIENCE`) enthält. Soll ein Scope geprüft werden, diesen als Client-Scope bereitstellen und `CSP_ADMIN_OIDC_SCOPE` setzen.

### Generisches OIDC

`CSP_ADMIN_OIDC_PRESET=generic` mit Issuer-URL und Client-ID genügt für jeden Anbieter mit Discovery-Dokument und signierten JWT-Access-Tokens (`RS256`, `PS256` oder `ES256`). Rollen oder Gruppen werden über `CSP_ADMIN_OIDC_ROLES_CLAIM` (Standard `roles`) gelesen. Claim-Namen, die selbst Punkte oder URLs enthalten, werden nicht unterstützt. Opake Tokens und Introspektion sind nicht Teil des Plugins. Für die Admin-SPA muss der Anbieter einen öffentlichen Client mit Authorization Code Flow und PKCE `S256` anbieten. Als Redirect-URI `https://<host>/admin/auth/callback` und als Abmelde-Weiterleitung `https://<host>/admin/` eintragen; Discovery und Token-Endpoint müssen dieselbe Origin wie der Issuer haben. Ein `end_session_endpoint` ist optional (ohne ihn meldet die SPA nur lokal ab).

## Entwicklungsmodus

Die SPA ist ein Build-Artefakt ohne eigenen Dev-Server. Lokal zuerst `pnpm build` ausführen (erzeugt `packages/plugin-admin/dist/spa/`), dann `pnpm dev:api` starten und `http://localhost:3001/admin/` öffnen. Die Oberfläche läuft im API-Prozess; der Vite-Dev-Server auf Port 5173 kennt `/admin` nicht. Nach Änderungen an der SPA ist erneut `pnpm build` und ein Neustart der API nötig (der Index wird beim Start gelesen). Die Redirect-URI im Entwicklungsmodus ist `http://localhost:3001/admin/auth/callback`; als Demo-Login braucht es keinen Anbieter.

## Demo-Modus

Die Beispiel-Instanz `apps/demo` enthält das Plugin (Paket `@kieksme/csp-plugin-admin`, `portal.plugins.json`, `portal.server.ts` und `portal.browser.ts`). Die Startwege im Einzelnen: `pnpm dev:api` lädt `.env.development` mit `CSP_DEMO=true` und ohne `CSP_ADMIN_OIDC_*` (Demo-Login unter `http://localhost:3001/admin/` nach `pnpm build`); die Playwright-Server (Ports 3001 und 3017) laufen mit `CSP_DEMO=true` im Demo-Modus; `start:api` und jede Produktions-Demo brauchen entweder `CSP_DEMO=true` oder die vollständige `CSP_ADMIN_OIDC_*`-Konfiguration samt Berechtigungsregel. Mit `CSP_DEMO=false` ohne Identitätsanbieter bricht der Start wegen der Fail-closed-Regel mit einer Fehlermeldung ab, die `CSP_ADMIN_OIDC_PRESET` nennt (das ist gewollt). Der Ausweg ist Demo-Modus, ein Identitätsanbieter oder `csp plugin remove @kieksme/csp-plugin-admin`. `apps/demo/.env.example` enthält einen auskommentierten OIDC-Beispielblock mit synthetischen Werten.

Mit `CSP_DEMO=true` und ohne `CSP_ADMIN_OIDC_*` startet das Plugin ohne Identitätsanbieter. Das einzige akzeptierte Token ist das feste Literal `csp-demo-admin` (Konstante `ADMIN_DEMO_TOKEN` im Server-Export). Es ergibt die gekennzeichnete synthetische Identität `{ id: "demo-admin", name, provider: "demo", demo: true }` (`name` ist lokalisiert, englisch „Demo admin (synthetic)“). Beim Start schreibt das Plugin eine `warn`-Meldung. Echte JWTs und alle anderen Werte ergeben 401. Ist ein `CSP_ADMIN_OIDC_*`-Wert gesetzt, ist das Literal ein ungültiges Token. Die SPA zeigt im Demo-Modus einen dauerhaft sichtbaren Demo-Hinweis und statt der OIDC-Anmeldung einen als „Demo-Anmeldung (synthetisch)“ beschrifteten Button und in der Kopfzeile „Demo, synthetische Daten“; das Literal liegt dafür in der gemeinsamen Datei `src/demo-token.ts` und ist damit im SPA-Bundle enthalten (es ist ohnehin öffentlich bekannt und wird nur im Demo-Modus akzeptiert).

**`CSP_DEMO` niemals in Produktion setzen.** Das Demo-Token ist öffentlich bekannt und gewährt vollen Admin-Zugriff auf die API.

## Modulvertrag

Module sind eigene Pakete (`csp-plugin-admin-*`) oder Admin-Teile bestehender Plugins. Der Vertrag liegt im SDK (`@kieksme/csp-sdk`) und ist rein serverseitig.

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
- `ctx.admin.registerModule({ id, routes })` ist nur während `setup` möglich. Die ID muss `^[a-z][a-z0-9-]*$` entsprechen, darf nicht `me` sein und muss eindeutig sein, sonst wird ein Fehler geworfen. `routes` erhält eine gekapselte Fastify-Instanz mit dem Präfix `/admin/api/v1/<id>`; ein Modul kann nur Routen unterhalb seines Präfixes anlegen.
- `ctx.admin.modules.has(id)` ist wahr, sobald das Modul registriert ist.
- `ctx.admin.identity(request)` liefert die Identität des Wächters; außerhalb einer geschützten Anfrage wirft der Aufruf einen Fehler.
- `ctx.admin.db` ist der optionale Datenbankzugriff (`AdminDatabase`), `ctx.admin.demo` zeigt den Demo-Modus an und `ctx.admin.requireDb(module)` liefert `db` oder wirft `StorageNotConfiguredError`. Details: [Datenbank und Migrationen](#datenbank-und-migrationen).
- `ctx.admin.publish(topic, payload)` veröffentlicht ein Ereignis auf einem registrierten Thema. Mit installiertem `admin-realtime` verteilt der Hub es an die Abonnenten, ohne Transport ist der Aufruf wirkungslos. Er wirft nie und Fehler des Transports erreichen das aufrufende Modul nicht.
- `ctx.admin.registerTopic(topic, { snapshot?, authorize? })` registriert ein Echtzeit-Thema (Format und Semantik: [Themen registrieren](#themen-registrieren)). Es wirft bei ungültigem Namen oder doppelter Registrierung und funktioniert mit und ohne `admin-realtime`, unabhängig von der Ladereihenfolge. `ctx.admin.topic(topic)` liefert die Optionen eines registrierten Themas (für Transporte).
- `ctx.admin.authenticate(token, { ip? })` prüft ein Bearer-Token mit denselben Regeln wie der Wächter (OIDC-Prüfung, Erlaubnisliste oder Rolle, Demo-Token ohne Identitätsanbieter) und liefert `{ ok: true, identity, expiresAt? }` oder `{ ok: false, reason }` mit `unauthorized`, `forbidden`, `unavailable` (Anbieter nicht erreichbar) oder `rateLimited` (nur mit `ip`, dieselbe Ratenbegrenzung je IP wie die API). `expiresAt` ist das `exp` des Tokens in Millisekunden seit der Epoche, beim Demo-Token fehlt es. Der Aufruf wirft bei Token-Problemen nie und protokolliert nie Token-Inhalt. Der Wächter der REST-API nutzt dieselbe Prüfung.
- `ctx.admin.attachTransport({ publish })` hängt den Transport hinter `publish` ein (`admin-realtime` tut das); ein zweiter Transport wirft einen Fehler.
- `AdminContext` bietet weder die rohe Fastify-Instanz noch eine Möglichkeit, den Wächter zu entfernen oder zu umgehen. Jede Route unter `/admin/api/` ist unabhängig vom Modul geschützt.
- Der Wächter wirkt auf Routen, die nach dem Einrichten des Admin-Plugins entstehen. Module deshalb über `requires` oder `optionalRequires` nach `admin` laden.

Der CORS-Schutz des Cores erlaubt nur `GET` und `POST`; Module sollten sich darauf beschränken. Ein optionales Manifestfeld `cspPlugin.admin` (`"./admin"`, mit Export `./admin` im Paket) ist für künftige Admin-Oberflächen vorgesehen. Die CLI prüft es, die erzeugten Registrierungen importieren es nicht, damit Admin-Code nicht in das öffentliche Portal-Bundle gelangt.

## Modul Chats

`@kieksme/csp-plugin-admin-chats` (Plugin-ID `admin-chats`) zeichnet jede KI-Anfrage von `POST /api/v1/chat` auf und stellt sie über das schreibgeschützte Admin-Modul `chats` bereit. Plugin-ID und Modul-ID unterscheiden sich bewusst: die Routen liegen unter `/admin/api/v1/chats`. Das Paket hat `requires: ['chat']` und `optionalRequires: ['admin']`, nur `@kieksme/csp-sdk` und `zod` als Abhängigkeiten, einen leeren Browser-Export (die Oberfläche folgt später) und ist in `apps/demo` registriert, nicht in `apps/northstar` und nicht in der Kunden-Vorlage. Das Plugin enthält keinen Zugriff auf Support-Gespräche (Teams, Slack, Telegram): nur KI-Anfragen werden aufgezeichnet, die Quelle (`source`) ist daher immer `ai`.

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

Beide sind optional, leere Strings zählen als nicht gesetzt, ein ungültiger Wert bricht den Start mit einer Meldung ab, die die Variable nennt. Vollständige Beschreibung: [Konfiguration](configuration.md#admin-chats).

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

| Route                           | Zweck                                                                             |
| ------------------------------- | --------------------------------------------------------------------------------- |
| `GET /admin/api/v1/chats`       | Unterhaltungen, filterbar, mit Cursor-Paginierung                                 |
| `GET /admin/api/v1/chats/stats` | Zähler und Stundenreihe für `24h`, `7d` oder `30d`                                |
| `GET /admin/api/v1/chats/:id`   | eine Unterhaltung mit Nachrichten (höchstens 500) und Ereignissen (höchstens 500) |

### Echtzeit-Thema `chats`

Sobald das Modul einen Speicher hat (Demo-Modus oder Datenbank), registriert es das Thema `chats` über `ctx.admin.registerTopic('chats')` ohne `authorize` und ohne `snapshot`: jede authentifizierte Admin-Identität darf es abonnieren, neue Abonnenten erhalten keinen Anfangszustand und rufen die Daten über die API ab. Ohne Registrierung würde der Hub die Ereignisse verwerfen. Nach einem `request`- und nach einem aufgezeichneten `finished`-Ereignis ruft das Modul `ctx.admin.publish('chats', payload)` auf. Die Eigenschaft wird bei jedem Aufruf neu gelesen (ein Echtzeit-Plugin kann sie später ersetzen), der Aufruf ist in `try/catch` gekapselt und wird nicht erwartet; ohne Echtzeit ist es ein Platzhalter ohne Wirkung. Die Nutzlast enthält nie Nachrichtentext: `{ type: 'request' | 'finished', conversationId, requestId, at, result?, durationMs?, provider? }`. `finished` wird erst nach dem Schreiben veröffentlicht, damit ein Empfänger die Daten sofort abrufen kann; ein verworfener oder fehlgeschlagener Schreibvorgang veröffentlicht nichts.

### Aufbewahrung und Bereinigung

Nach der Migration und danach stündlich löscht eine Bereinigung Nachrichten und Ereignisse, deren eigener Zeitstempel älter als `jetzt − CSP_ADMIN_CHATS_RETENTION_DAYS` ist, und danach Unterhaltungen, deren `last_activity_at` älter ist. Der Start wartet nicht auf sie; Fehler werden protokolliert und beim nächsten Lauf wiederholt. Mehrere API-Replikate führen jeweils die (idempotente) Bereinigung aus und zeichnen ihre eigenen Anfragen auf. Datenschutz und Löschkonzept: [Sicherheit und Daten](security.md#datenschutz-der-chat-aufzeichnung).

### Demo-Verhalten

Mit `CSP_DEMO=true` zeichnet das Modul in einen begrenzten Speicher im Arbeitsspeicher auf (höchstens 1000 Unterhaltungen und 200 Nachrichten je Unterhaltung, die ältesten werden verdrängt; dieselbe Bereinigung). Beim Start enthält er zehn eindeutig synthetische Unterhaltungen („Beispielanfrage …“, gemischt `ok`, `error` und `aborted`, verteilt über die letzten sieben Tage, mehrere Stunden innerhalb der letzten 24 Stunden). **Der Text von Live-Anfragen wird im Demo-Modus nie gespeichert**: nur die Ereignisdaten werden aufgezeichnet, damit Zähler sich bewegen, aber das öffentlich bekannte Demo-Token nie preisgibt, was andere Besucher eingegeben haben. Neue Live-Unterhaltungen haben `contentStored: false` und keine Nachrichten; der Seed ist der einzige Inhalt. `CSP_ADMIN_CHATS_STORE_CONTENT` und `CSP_ADMIN_DATABASE_URL` werden im Demo-Modus ignoriert.

## Echtzeit-Updates (`/admin/ws`)

Das optionale Plugin `@kieksme/csp-plugin-admin-realtime` (Plugin-ID `admin-realtime`, lädt nach `admin`) hängt `GET /admin/ws` (WebSocket) in den bestehenden Fastify-Host (`@fastify/websocket`, kein eigener Port oder Prozess) und ersetzt das wirkungslose `publish` durch einen Hub im selben Prozess. Ohne das Plugin `admin` richtet es nichts ein. Es ist in `apps/demo`, `apps/northstar` und der Kunden-Vorlage nicht registriert. Nur der Server ist enthalten; der Browser-Client (Hook, Statusanzeige, Polling-Rückfall) folgt später und nutzt dieses Protokoll unverändert. Das Plugin erzeugt keine sichtbaren Texte (nur Close-Codes und Maschinen-Codes, Logs englisch); es gibt deshalb keinen Eintrag im [Nachrichtenkatalog](i18n.md).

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

Enthalten sind die geschützte API, die OIDC-Prüfung, der Modulvertrag auf dem Server, Ratenbegrenzung, Antwort-Header, der optionale PostgreSQL-Zugriff mit Migrationsrunner (`AdminContext.db`), die Admin-SPA mit OIDC-Anmeldung und minimaler Shell sowie die Einbindung in `apps/demo`. Als erstes Fachmodul gibt es [Chats](#modul-chats) (`@kieksme/csp-plugin-admin-chats`): Aufzeichnung der KI-Chats, Aufbewahrung, schreibgeschützte API; die Oberfläche dazu folgt. Der Hub `/admin/ws` mit der Implementierung von `publish` ist mit dem optionalen Plugin `admin-realtime` enthalten; die Browser-Seite (Hook für Themen, Verbindungsstatus in der Shell, Polling-Rückfall, Playwright-Test) folgt in einer eigenen Änderung und ist noch nicht enthalten. Nicht enthalten sind die weiteren Fachmodule (Tickets, Themen), Support-Gespräche im Chats-Modul, der Modulvertrag im Browser (Navigationsabschnitte aus Modulen, Browser-API-Client) und ein Hell/Dunkel-Umschalter. Das Chats-Modul wurde mit PostgreSQL 17 getestet. Die Anmeldung wurde nur gegen einen synthetischen Mock-Identitätsanbieter getestet, nicht live gegen Entra oder Keycloak.

Weiter: [Konfiguration](configuration.md), [Sicherheit und Daten](security.md), [API](api.md), [Plugin-SDK](plugin-sdk.md).
