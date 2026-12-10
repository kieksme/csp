# Admin-Plugin

`@kieksme/csp-plugin-admin` (Plugin-ID `admin`) stellt eine geschützte JSON-API für Administrations-Module und eine minimale Admin-Oberfläche (Single-Page-App, SPA) unter `/admin` bereit. Die Oberfläche meldet Administratoren per OIDC an und zeigt eine Shell mit Kopfzeile, Konto-Menü und Navigation. Den Modulvertrag im Browser, `/admin/ws`, Datenbankzugriff und einen Hell/Dunkel-Umschalter gibt es in dieser Version noch nicht.

## Architektur und Pfade

- Das Plugin läuft im bestehenden Fastify-Host der Instanz. Es gibt keinen zusätzlichen Prozess und keinen zusätzlichen Port.
- Alle Routen liegen unter `/admin/api/v1`. Das Plugin selbst liefert `GET /admin/api/v1/me`; weitere Routen kommen von Admin-Modulen unter `/admin/api/v1/<modul-id>/…`.
- `GET /admin`, `GET /admin/config.json` und die statischen Dateien der Oberfläche liegen außerhalb von `/admin/api` (siehe [Oberfläche](#oberfläche)). Ohne das Plugin antwortet jeder `/admin*`-Pfad mit 404 und keine bestehende Route ändert sich.
- Das Plugin ist in `apps/demo` eingetragen (siehe [Demo-Modus](#demo-modus)). In `apps/northstar` und in der Kunden-Vorlage ist es nicht enthalten; es gehört wie jedes andere Plugin über `csp plugin add @kieksme/csp-plugin-admin` in die Instanz.

## Oberfläche

Die Admin-SPA ist ein eigener Vite-Build im Paket (Quellen `packages/plugin-admin/spa/`, Ausgabe `dist/spa/`), der mit dem Paket veröffentlicht wird. Der Server des Plugins liefert sie im API-Prozess aus; es gibt keinen zusätzlichen Prozess. Der Browser-Export (`./browser`) importiert keinen Code der SPA, sie gelangt also nie in das öffentliche Portal-Bundle.

| Pfad                                          | Antwort                                                                                                         |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `GET`/`HEAD /admin`, `/admin/`                | `index.html` der SPA                                                                                            |
| `/admin/callback`                             | Rückkehrpfad der Anmeldung (`index.html`, die SPA verarbeitet `code` und `state`)                               |
| `/admin/<pfad ohne Punkt im letzten Segment>` | `index.html` (SPA-Fallback; die SPA zeigt für unbekannte Pfade „Seite nicht gefunden“)                          |
| `/admin/assets/…` und andere Dateien          | statische Datei mit passendem Content-Type; eine fehlende Datei (Punkt im letzten Segment) ergibt 404, nie HTML |
| `/admin/config.json`                          | Konfiguration für die SPA, siehe unten                                                                          |
| `/admin/api/…`                                | nie vom Fallback beantwortet; unbekannte Pfade bleiben 404 hinter dem Wächter                                   |

Andere Methoden als `GET` und `HEAD` auf Nicht-API-Pfaden ergeben 404. Pfad-Traversal (`..`, kodiert oder mit Backslash) liefert nie Dateien außerhalb von `dist/spa/`. Ist das Paket nicht gebaut und fehlt `dist/spa`, startet der Host trotzdem, schreibt beim Start eine `warn`-Meldung, und `/admin` sowie Pfade darunter außerhalb der API antworten 404; die API und `config.json` bleiben unberührt.

Die Oberfläche zeigt im angemeldeten Zustand eine Kopfzeile mit Titel und Konto-Menü (Name aus `/admin/api/v1/me`, bei der Demo-Identität mit Kennzeichnung, Aktion „Abmelden“), die Navigation mit dem Eintrag „Start“ und eine Startseite mit dem Leerzustand „Noch keine Module installiert“. Texte, `lang` und Dokumenttitel folgen der Instanz-Locale (`de-Sie`, `de-Du`, `en`, siehe [Mehrsprachigkeit](i18n.md)); die Texte stehen im Katalog des Plugins unter `admin.ui.*`. Bedienung per Tastatur, Skip-Link, Fokusführung und ein responsives Layout ab 320 px Breite sind Teil der Oberfläche. Es gibt nur ein helles Theme.

### Konfigurationsendpunkt

`GET /admin/config.json` ist unauthentifiziert und gibt der vorgebauten SPA zur Laufzeit ihre Einstellungen. Die Antwort enthält genau diese Felder:

```json
{ "mode": "demo", "locale": "de-Sie" }
```

```json
{
  "mode": "oidc",
  "locale": "en",
  "issuer": "https://sso.example.invalid/realms/portal",
  "clientId": "csp-admin",
  "scope": "openid profile"
}
```

- `locale` ist die Instanz-Locale (`CSP_LOCALE`), `issuer` der konfigurierte oder bei Entra abgeleitete Issuer, `clientId` die Client-ID (`CSP_ADMIN_OIDC_CLIENT_ID`).
- `scope` wird serverseitig berechnet: `openid profile`, nur bei Preset `entra` zusätzlich `offline_access` (Voraussetzung für Refresh-Tokens), und der API-Scope. Bei `entra` ist das `<audience>/<scope>` (Standard: `Admin.Access` und die Client-ID als Audience), bei `keycloak` und `generic` der konfigurierte `CSP_ADMIN_OIDC_SCOPE`, falls gesetzt, sonst keiner. Das Entra-Format ist aus der Entra-Dokumentation abgeleitet und nicht gegen einen echten Mandanten geprüft.
- Die Antwort enthält keine Geheimnisse, keine Rollen oder erlaubten Benutzer, keine Audience, kein Preset und keine Tenant-ID als eigene Felder.
- Der Endpunkt hat ein eigenes Rate-Limit mit demselben Grenzwert (`CSP_ADMIN_RATE_LIMIT_PER_MINUTE`), aber getrenntem Zähler: Abrufe von `config.json` verdrängen den API-Zugang derselben IP nicht. Bei Überschreitung antwortet er mit 429 und `Retry-After`. Es gibt keine neuen Umgebungsvariablen.

## Anmeldung im Browser

Die SPA meldet im OIDC-Modus per Authorization Code Flow mit PKCE (`S256`) an. Sie nutzt dafür die Bibliothek `oidc-client-ts` (Apache-2.0), die im SPA-Build gebündelt ist und keine Laufzeitabhängigkeit des Servers ist. Gegenüber `@azure/msal-browser` ist sie anbieterneutral (Entra, Keycloak, generisches OIDC); Entra-Spezifika wie Broker oder Claims-Challenge entfallen.

- **Ablauf:** Der Klick auf „Anmelden“ leitet mit `redirect_uri = <origin>/admin/callback` zum Identitätsanbieter. Auf `/admin/callback` tauscht die SPA den Code gegen Tokens, entfernt `code` und `state` per `history.replaceState` aus der Adresszeile und öffnet die Startseite. Eine Fehlerantwort des Anbieters oder ein fehlgeschlagener Austausch ergibt „Anmeldung fehlgeschlagen“ mit „Erneut anmelden“.
- **Kein Passwortformular:** Die SPA enthält kein Eingabefeld. Es gibt genau eine Anmelde-Aktion, die Weiterleitung.
- **Tokens nur im Speicher:** Das Benutzer-Token (Access-, ID- und Refresh-Token) liegt nur im Arbeitsspeicher der Seite, nie in `localStorage` oder `sessionStorage`. Nur der kurzlebige Anmeldezustand (PKCE-Verifier, `state`) liegt für die Dauer der Weiterleitung in `sessionStorage`. Das Access-Token wird als `Authorization: Bearer` an `/admin/api/v1/*` gesendet und nie protokolliert oder in URLs abgelegt.
- **Erneuern:** Läuft das Access-Token ab und liegt ein Refresh-Token vor, erneuert die SPA es per Refresh-Token-Grant (kein iframe, kein `prompt=none`). Fehlt das Refresh-Token, schlägt die Erneuerung fehl oder antwortet die API mit 401, zeigt die SPA „Sitzung abgelaufen“ mit Anmelde-Button.
- **Abmelden:** Die lokale Sitzung wird verworfen. Enthalten die Metadaten des Anbieters einen `end_session_endpoint`, leitet die SPA dorthin weiter (mit `id_token_hint` und `post_logout_redirect_uri = <origin>/admin/`); sonst wird nur lokal abgemeldet. Im Demo-Modus gibt es nur das lokale Abmelden.
- **Fehlerzustände** mit eigener Überschrift, Erklärtext und passender Aktion: ungültige oder fehlende Konfiguration (`config.json` nicht abrufbar, unbekannter `mode`, fehlender oder nicht-`https:`-Issuer, fehlende Client-ID oder fehlender Scope): „Anmeldung nicht verfügbar“ mit „Erneut versuchen“ und **ohne** Anmelde-Button. Nach der Anmeldung: 403 von `/me` („Kein Zugriff“, nur Abmelden, keine Shell-Inhalte); 503 oder nicht erreichbare Metadaten beziehungsweise nicht erreichbarer Token-Endpoint („Anmeldedienst nicht erreichbar“, „Erneut versuchen“); 429 und Netzwerkfehler (allgemeiner Fehler, „Erneut versuchen“); 401 (siehe Erneuern). Fehlertexte enthalten keine Token- oder Claim-Inhalte.
- **Grenzen:** Nach einem Neuladen ist die Sitzung weg, ein Klick auf „Anmelden“ ist nötig (beim Anbieter meist ohne erneute Eingabe). Automatisches stilles Neuanmelden gibt es nicht. Discovery und Token-Endpoint müssen dieselbe Origin wie der Issuer haben, weil die SPA-CSP `connect-src` auf `'self'` und die Issuer-Origin beschränkt (Entra und Keycloak erfüllen das). Nur wenn die Konfiguration nicht ladbar ist, nutzt die SPA für ihre Texte die Standard-Locale `de-Sie`.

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
default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self' <Issuer-Origin>; frame-ancestors 'none'; base-uri 'none'; form-action 'none'
```

Die Issuer-Origin steht nur im OIDC-Modus in `connect-src`. Es gibt kein `unsafe-inline`, kein `unsafe-eval` und keine weiteren externen Hosts. Die restriktive CSP aus der Tabelle behalten API-Antworten, Fehlerantworten, `config.json` und der 404 für fehlende Dateien. Der Vergleich arbeitet auf Pfadsegmenten; `/administrator` ist nicht betroffen. Andere Antworten bleiben unverändert.

## `GET /admin/api/v1/me`

Antwort 200 mit genau diesen Feldern:

```json
{ "id": "…", "name": "…", "provider": "entra", "oid": "…" }
```

`provider` ist `entra`, `keycloak`, `oidc` (Preset `generic`) oder `demo`. `oid` erscheint nur bei Entra, `demo: true` nur bei der Demo-Identität. `name` ist der Claim `name`, sonst `preferred_username`, sonst ein lokalisierter Standardname; auf 200 Zeichen gekürzt. Die Antwort enthält weder Token noch Claims, Scopes, Rollen oder Ablaufzeit.

## Konfiguration

Alle Variablen werden zur Laufzeit am API-Host gelesen und sind rein serverseitig. Sie gehören nie zu `publicConfig` oder zum Browser-Bundle. Leere Strings zählen als nicht gesetzt. Die Werte werden beim Start in `createServer` geprüft, bevor Routen entstehen.

| Variable                          | Zweck                                                                          | Pflicht                                               | Standard                                                               | Grenzen und Regeln                                                         | Zuordnung       |
| --------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------- | --------------- |
| `CSP_ADMIN_OIDC_PRESET`           | Anbieter-Preset                                                                | ja, sobald ein Identitätsanbieter konfiguriert wird   | keiner                                                                 | `entra`, `keycloak` oder `generic`                                         | Runtime, Server |
| `CSP_ADMIN_OIDC_TENANT_ID`        | Entra-Tenant; Issuer wird zu `https://login.microsoftonline.com/<tenant>/v2.0` | ja bei `entra`                                        | keiner                                                                 | GUID; bei `keycloak` und `generic` verboten                                | Runtime, Server |
| `CSP_ADMIN_OIDC_ISSUER`           | Issuer-URL, zum Beispiel die Keycloak-Realm-URL                                | ja bei `keycloak` und `generic`                       | keiner                                                                 | nur `https:`, ohne Zugangsdaten, Query und Fragment; bei `entra` verboten  | Runtime, Server |
| `CSP_ADMIN_OIDC_CLIENT_ID`        | OIDC-Client-ID                                                                 | ja                                                    | keiner                                                                 | nicht leer                                                                 | Runtime, Server |
| `CSP_ADMIN_OIDC_AUDIENCE`         | erwarteter `aud`-Wert                                                          | nein                                                  | Client-ID                                                              | nicht leer                                                                 | Runtime, Server |
| `CSP_ADMIN_OIDC_SCOPE`            | Scope, den das Token tragen muss                                               | nein                                                  | `entra`: `Admin.Access`; andere Presets: keiner (keine Scope-Prüfung)  | ein Scope ohne Leerzeichen                                                 | Runtime, Server |
| `CSP_ADMIN_OIDC_ROLES_CLAIM`      | Punkt-getrennter Pfad zum Rollen- oder Gruppen-Claim                           | nein                                                  | `entra`: `roles`; `keycloak`: `realm_access.roles`; `generic`: `roles` | keine leeren Segmente; `__proto__`, `constructor` und `prototype` verboten | Runtime, Server |
| `CSP_ADMIN_REQUIRED_ROLE`         | Rollen- oder Gruppenwert, den der Benutzer tragen muss                         | Regel: mindestens eine von beiden Berechtigungsregeln | keiner                                                                 | nicht leer                                                                 | Runtime, Server |
| `CSP_ADMIN_ALLOWED_SUBJECTS`      | Kommagetrennte Liste stabiler Benutzer-IDs (Entra: `oid`, sonst `sub`)         | Regel: mindestens eine von beiden Berechtigungsregeln | keiner                                                                 | Einträge nicht leer; bei Entra GUIDs                                       | Runtime, Server |
| `CSP_ADMIN_RATE_LIMIT_PER_MINUTE` | Anfragen je Client und Minute unter `/admin/api/*`                             | nein                                                  | `120`                                                                  | ganze Zahl von 1 bis 10000                                                 | Runtime, Server |

### Startregeln

- Der Demo-Modus ist nur aktiv, wenn `CSP_DEMO=true` gilt **und** keine Variable `CSP_ADMIN_OIDC_*` gesetzt ist. Er braucht keine weitere Admin-Variable.
- In jedem anderen Fall ist die vollständige Konfiguration Pflicht: Preset, das passende Tenant oder Issuer, Client-ID und mindestens eine der Variablen `CSP_ADMIN_REQUIRED_ROLE` und `CSP_ADMIN_ALLOWED_SUBJECTS`. Fehlt der Identitätsanbieter oder die Berechtigungsregel, bricht der Start des API-Hosts mit einer Fehlermeldung ab, die die Variable nennt (fail closed).
- Demo plus irgendein Wert in `CSP_ADMIN_OIDC_*` verlangt ebenfalls die vollständige Konfiguration.

Beispiel (Keycloak, synthetische Werte):

```sh
CSP_ADMIN_OIDC_PRESET=keycloak
CSP_ADMIN_OIDC_ISSUER=https://sso.example.invalid/realms/portal
CSP_ADMIN_OIDC_CLIENT_ID=csp-admin
CSP_ADMIN_REQUIRED_ROLE=portal-admin
# optional
CSP_ADMIN_RATE_LIMIT_PER_MINUTE=120
```

## Identitätsanbieter einrichten

Die Registrierung beim Anbieter erfolgt manuell; das Plugin legt nichts an.

### Microsoft Entra ID

1. App-Registrierung für die Admin-API anlegen (nur der eigene Tenant). Tenant-ID in `CSP_ADMIN_OIDC_TENANT_ID`, Anwendungs-ID in `CSP_ADMIN_OIDC_CLIENT_ID`.
2. Unter „Eine API verfügbar machen“ den Anwendungs-ID-URI vergeben und den Scope `Admin.Access` anlegen. Als Access-Token-Version `2` festlegen (`requestedAccessTokenVersion: 2` im Manifest), damit der Issuer `https://login.microsoftonline.com/<tenant>/v2.0` lautet. Die Audience ist standardmäßig die Client-ID; trägt das Token den Anwendungs-ID-URI als `aud`, `CSP_ADMIN_OIDC_AUDIENCE` entsprechend setzen.
3. Berechtigung: entweder eine App-Rolle (zum Beispiel `portal-admin`) definieren, Benutzern oder Gruppen zuweisen und in `CSP_ADMIN_REQUIRED_ROLE` eintragen, oder die `oid`s der erlaubten Benutzer in `CSP_ADMIN_ALLOWED_SUBJECTS` auflisten.
4. Redirect-URIs für die Admin-SPA: Plattform „Single-Page-Anwendung“ hinzufügen (Authorization Code Flow mit PKCE, kein Client-Geheimnis), Redirect-URI `https://<host>/admin/callback` und Abmelde-URL `https://<host>/admin/` eintragen. Unter „API-Berechtigungen“ die delegierte Berechtigung `Admin.Access` für die eigene API erteilen (Admin-Zustimmung nach Bedarf). Refresh-Tokens für SPAs sind bei Entra befristet; läuft die Sitzung ab, verlangt die SPA eine neue Anmeldung.

Die Entra-Werte dieses Plugins sind unabhängig von `CSP_ENTRA_*` des Support-Profils. Sovereign Clouds werden nicht unterstützt.

### Keycloak

1. Realm anlegen oder verwenden; die Realm-URL (`https://<host>/realms/<realm>`) ist `CSP_ADMIN_OIDC_ISSUER`.
2. Client anlegen und die Client-ID in `CSP_ADMIN_OIDC_CLIENT_ID` eintragen.
3. Realm-Rolle (zum Beispiel `portal-admin`) anlegen, Benutzern zuweisen und in `CSP_ADMIN_REQUIRED_ROLE` eintragen. Der Standard-Rollenpfad ist `realm_access.roles`.
4. Für die Admin-SPA den Client als öffentlichen Client (kein Client-Geheimnis) mit „Standard flow“ und PKCE-Methode `S256` einrichten. „Valid redirect URIs“: `https://<host>/admin/callback`; „Valid post logout redirect URIs“: `https://<host>/admin/`; „Web origins“: `https://<host>`.
5. Audience-Mapper am Client einrichten, damit `aud` die Client-ID (oder den Wert aus `CSP_ADMIN_OIDC_AUDIENCE`) enthält. Soll ein Scope geprüft werden, diesen als Client-Scope bereitstellen und `CSP_ADMIN_OIDC_SCOPE` setzen.

### Generisches OIDC

`CSP_ADMIN_OIDC_PRESET=generic` mit Issuer-URL und Client-ID genügt für jeden Anbieter mit Discovery-Dokument und signierten JWT-Access-Tokens (`RS256`, `PS256` oder `ES256`). Rollen oder Gruppen werden über `CSP_ADMIN_OIDC_ROLES_CLAIM` (Standard `roles`) gelesen. Claim-Namen, die selbst Punkte oder URLs enthalten, werden nicht unterstützt. Opake Tokens und Introspektion sind nicht Teil des Plugins. Für die Admin-SPA muss der Anbieter einen öffentlichen Client mit Authorization Code Flow und PKCE `S256` anbieten. Als Redirect-URI `https://<host>/admin/callback` und als Abmelde-Weiterleitung `https://<host>/admin/` eintragen; Discovery und Token-Endpoint müssen dieselbe Origin wie der Issuer haben. Ein `end_session_endpoint` ist optional (ohne ihn meldet die SPA nur lokal ab).

## Entwicklungsmodus

Die SPA ist ein Build-Artefakt ohne eigenen Dev-Server. Lokal zuerst `pnpm build` ausführen (erzeugt `packages/plugin-admin/dist/spa/`), dann `pnpm dev:api` starten und `http://localhost:3001/admin` öffnen. Die Oberfläche läuft im API-Prozess; der Vite-Dev-Server auf Port 5173 kennt `/admin` nicht. Nach Änderungen an der SPA ist erneut `pnpm build` nötig.

## Demo-Modus

Die Beispiel-Instanz `apps/demo` enthält das Plugin (Paket `@kieksme/csp-plugin-admin`, `portal.plugins.json`, `portal.server.ts` und `portal.browser.ts`). Alle Demo-Einstiege setzen `CSP_DEMO=true`; ohne `CSP_DEMO=true` und ohne vollständige `CSP_ADMIN_OIDC_*`-Konfiguration startet die Demo-App wegen der Fail-closed-Regel nicht. `apps/demo/.env.example` enthält einen auskommentierten OIDC-Beispielblock mit synthetischen Werten.

Mit `CSP_DEMO=true` und ohne `CSP_ADMIN_OIDC_*` startet das Plugin ohne Identitätsanbieter. Das einzige akzeptierte Token ist das feste Literal `csp-demo-admin` (Konstante `ADMIN_DEMO_TOKEN` im Server-Export). Es ergibt die gekennzeichnete synthetische Identität `{ id: "demo-admin", name, provider: "demo", demo: true }` (`name` ist lokalisiert, englisch „Demo admin (synthetic)“). Beim Start schreibt das Plugin eine `warn`-Meldung. Echte JWTs und alle anderen Werte ergeben 401. Ist ein `CSP_ADMIN_OIDC_*`-Wert gesetzt, ist das Literal ein ungültiges Token. Die SPA zeigt im Demo-Modus einen dauerhaft sichtbaren Demo-Hinweis und statt der OIDC-Anmeldung einen als „Demo-Anmeldung“ beschrifteten Button; das Literal liegt dafür in der gemeinsamen Datei `src/demo-token.ts` und ist damit im SPA-Bundle enthalten (es ist ohnehin öffentlich bekannt und wird nur im Demo-Modus akzeptiert).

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
- `ctx.admin.publish(topic, payload)` ist vorerst ein Platzhalter ohne Wirkung und wirft nie. Eine Echtzeit-Übertragung kann die Eigenschaft später ersetzen.
- `AdminContext` bietet weder die rohe Fastify-Instanz noch eine Möglichkeit, den Wächter zu entfernen oder zu umgehen. Jede Route unter `/admin/api/` ist unabhängig vom Modul geschützt.
- Der Wächter wirkt auf Routen, die nach dem Einrichten des Admin-Plugins entstehen. Module deshalb über `requires` oder `optionalRequires` nach `admin` laden.

Der CORS-Schutz des Cores erlaubt nur `GET` und `POST`; Module sollten sich darauf beschränken. Ein optionales Manifestfeld `cspPlugin.admin` (`"./admin"`, mit Export `./admin` im Paket) ist für künftige Admin-Oberflächen vorgesehen. Die CLI prüft es, die erzeugten Registrierungen importieren es nicht, damit Admin-Code nicht in das öffentliche Portal-Bundle gelangt.

## Reverse Proxy

Laufen Frontend und API auf verschiedenen Hosts, muss `/admin` inklusive der statischen Dateien (`/admin/assets/…`, `/admin/config.json`, `/admin/callback`) und der API (später auch `/admin/ws`) zum API-Host geroutet werden, nicht zum statischen Frontend. Das Core-CORS erlaubt weiterhin nur `GET` und `POST`. Hinter einem Proxy `CSP_TRUST_PROXY=true` nur für einen vertrauenswürdigen Proxy setzen, damit die Ratenbegrenzung echte Client-IPs sieht.

## Umfang dieser Version

Enthalten sind die geschützte API, die OIDC-Prüfung, der Modulvertrag auf dem Server, Ratenbegrenzung, Antwort-Header, die Admin-SPA mit OIDC-Anmeldung und minimaler Shell sowie die Einbindung in `apps/demo`. Nicht enthalten sind der Modulvertrag im Browser (Navigationsabschnitte aus Modulen, Browser-API-Client), `/admin/ws`, Datenbankzugriff, eine echte `publish`-Implementierung und ein Hell/Dunkel-Umschalter. Die Anmeldung wurde nur gegen einen synthetischen Mock-Identitätsanbieter getestet, nicht live gegen Entra oder Keycloak.

Weiter: [Konfiguration](configuration.md), [Sicherheit und Daten](security.md), [API](api.md), [Plugin-SDK](plugin-sdk.md).
