# Admin-Plugin

`@kieksme/csp-plugin-admin` (Plugin-ID `admin`) stellt eine geschützte JSON-API für Administrations-Module bereit. Dieser Release enthält **nur die API** (mit optionalem Datenbankzugriff für Module): keine Oberfläche, keine statischen Dateien und keine Browser-Anmeldung. Die Admin-SPA und die Anmeldung im Browser folgen mit separaten Änderungen.

## Architektur und Pfade

- Das Plugin läuft im bestehenden Fastify-Host der Instanz. Es gibt keinen zusätzlichen Prozess und keinen zusätzlichen Port.
- Alle Routen liegen unter `/admin/api/v1`. Das Plugin selbst liefert `GET /admin/api/v1/me`; weitere Routen kommen von Admin-Modulen unter `/admin/api/v1/<modul-id>/…`.
- `GET /admin` und jeder andere Pfad unter `/admin`, der nicht unter `/admin/api/` liegt, antwortet weiterhin mit 404. Ohne das Plugin antwortet jeder `/admin*`-Pfad mit 404 und keine bestehende Route ändert sich.
- Das Plugin wird nicht automatisch in `apps/demo`, `apps/northstar` oder die Kunden-Vorlage eingetragen. Es gehört wie jedes andere Plugin über `csp plugin add @kieksme/csp-plugin-admin` in die Instanz.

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

Der Vergleich arbeitet auf Pfadsegmenten; `/administrator` ist nicht betroffen. Andere Antworten bleiben unverändert.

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
4. Redirect-URI: die spätere Browser-Anmeldung (Admin-SPA) benötigt eine Single-Page-Application-Redirect-URI. Sie ist für diese API-Version nicht erforderlich und wird mit der SPA dokumentiert.

Die Entra-Werte dieses Plugins sind unabhängig von `CSP_ENTRA_*` des Support-Profils. Sovereign Clouds werden nicht unterstützt.

### Keycloak

1. Realm anlegen oder verwenden; die Realm-URL (`https://<host>/realms/<realm>`) ist `CSP_ADMIN_OIDC_ISSUER`.
2. Client anlegen und die Client-ID in `CSP_ADMIN_OIDC_CLIENT_ID` eintragen.
3. Realm-Rolle (zum Beispiel `portal-admin`) anlegen, Benutzern zuweisen und in `CSP_ADMIN_REQUIRED_ROLE` eintragen. Der Standard-Rollenpfad ist `realm_access.roles`.
4. Audience-Mapper am Client einrichten, damit `aud` die Client-ID (oder den Wert aus `CSP_ADMIN_OIDC_AUDIENCE`) enthält. Soll ein Scope geprüft werden, diesen als Client-Scope bereitstellen und `CSP_ADMIN_OIDC_SCOPE` setzen.

### Generisches OIDC

`CSP_ADMIN_OIDC_PRESET=generic` mit Issuer-URL und Client-ID genügt für jeden Anbieter mit Discovery-Dokument und signierten JWT-Access-Tokens (`RS256`, `PS256` oder `ES256`). Rollen oder Gruppen werden über `CSP_ADMIN_OIDC_ROLES_CLAIM` (Standard `roles`) gelesen. Claim-Namen, die selbst Punkte oder URLs enthalten, werden nicht unterstützt. Opake Tokens und Introspektion sind nicht Teil des Plugins.

## Demo-Modus

Mit `CSP_DEMO=true` und ohne `CSP_ADMIN_OIDC_*` startet das Plugin ohne Identitätsanbieter. Das einzige akzeptierte Token ist das feste Literal `csp-demo-admin` (Konstante `ADMIN_DEMO_TOKEN` im Server-Export). Es ergibt die gekennzeichnete synthetische Identität `{ id: "demo-admin", name, provider: "demo", demo: true }` (`name` ist lokalisiert, englisch „Demo admin (synthetic)“). Beim Start schreibt das Plugin eine `warn`-Meldung. Echte JWTs und alle anderen Werte ergeben 401. Ist ein `CSP_ADMIN_OIDC_*`-Wert gesetzt, ist das Literal ein ungültiges Token.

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
- `ctx.admin.publish(topic, payload)` ist vorerst ein Platzhalter ohne Wirkung und wirft nie. Eine Echtzeit-Übertragung kann die Eigenschaft später ersetzen.
- `AdminContext` bietet weder die rohe Fastify-Instanz noch eine Möglichkeit, den Wächter zu entfernen oder zu umgehen. Jede Route unter `/admin/api/` ist unabhängig vom Modul geschützt.
- Der Wächter wirkt auf Routen, die nach dem Einrichten des Admin-Plugins entstehen. Module deshalb über `requires` oder `optionalRequires` nach `admin` laden.

Der CORS-Schutz des Cores erlaubt nur `GET` und `POST`; Module sollten sich darauf beschränken. Ein optionales Manifestfeld `cspPlugin.admin` (`"./admin"`, mit Export `./admin` im Paket) ist für künftige Admin-Oberflächen vorgesehen. Die CLI prüft es, die erzeugten Registrierungen importieren es nicht, damit Admin-Code nicht in das öffentliche Portal-Bundle gelangt.

## Reverse Proxy

Laufen Frontend und API auf verschiedenen Hosts, muss `/admin` (später auch `/admin/ws`) zum API-Host geroutet werden, nicht zum statischen Frontend. Das Core-CORS erlaubt weiterhin nur `GET` und `POST`. Hinter einem Proxy `CSP_TRUST_PROXY=true` nur für einen vertrauenswürdigen Proxy setzen, damit die Ratenbegrenzung echte Client-IPs sieht.

## Umfang dieser Version

Enthalten sind die geschützte API, die OIDC-Prüfung, der Modulvertrag, Ratenbegrenzung, Antwort-Header sowie der optionale PostgreSQL-Zugriff mit Migrationsrunner (`AdminContext.db`). Nicht enthalten sind die Fachmodule (Chats, Tickets, Themen) und deren Tabellen, Aufbewahrungsfristen für Chat-Inhalte, die Admin-Oberfläche, statische Dateien, die Anmeldung im Browser, `/admin/ws`, eine echte `publish`-Implementierung und die Einbindung in die Beispiel-Instanzen.

Weiter: [Konfiguration](configuration.md), [Sicherheit und Daten](security.md), [API](api.md), [Plugin-SDK](plugin-sdk.md).
