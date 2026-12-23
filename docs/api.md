# API-Referenz

Die API gehört jeweils zu einer Kundeninstanz. Der Browser ergänzt an `CSP_API_URL` den Präfix `/api/v1`; die konfigurierte URL darf diesen Präfix deshalb nicht schon enthalten. Nur installierte Server-Plugins registrieren ihre Routen.

## Routen

| Methode | Pfad                            | Verantwortlich | Antwort                                                                                                      |
| ------- | ------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------ |
| GET     | `/health`                       | Core           | `{ "status": "ok", "plugins": ["contact", "content", "chat"] }` entsprechend der Registrierung               |
| GET     | `/api/v1/team`                  | SIGNL4         | `LiveData<Person[]>`                                                                                         |
| GET     | `/api/v1/schedule`              | SIGNL4         | `LiveData<Schedule>`                                                                                         |
| GET     | `/api/v1/alerts`                | SIGNL4         | `LiveData<Alert[]>`                                                                                          |
| GET     | `/api/v1/status`                | Kuma           | `LiveData<Status>`                                                                                           |
| GET     | `/api/v1/team/:id/avatar`       | SIGNL4         | Bild, nur für IDs des konfigurierten Teams                                                                   |
| GET     | `/api/v1/team/:id/vcard`        | SIGNL4         | vCard 3.0 als `contact.vcf`                                                                                  |
| POST    | `/api/v1/chat`                  | Chat           | Server-Sent Events                                                                                           |
| GET     | `/admin/api/v1/me`              | Admin          | `{ id, name, provider, oid?, demo? }`; Bearer-Token erforderlich                                             |
| GET     | `/admin/api/v1/chats`           | Admin-Chats    | Unterhaltungen mit Cursor; Bearer-Token erforderlich ([Admin-Chats-API](#admin-chats-api))                   |
| GET     | `/admin/api/v1/chats/stats`     | Admin-Chats    | Zähler und Stundenreihe; Bearer-Token erforderlich                                                           |
| GET     | `/admin/api/v1/chats/settings`  | Admin-Chats    | Polling-Takt der Chats-Ansicht; Bearer-Token erforderlich                                                    |
| GET     | `/admin/api/v1/chats/:id`       | Admin-Chats    | eine Unterhaltung mit Nachrichten und Ereignissen; Bearer-Token erforderlich                                 |
| GET     | `/admin/api/v1/tickets/summary` | Admin-Tickets  | Summen, Vorfenster und Zahlen je Quelle; Bearer-Token erforderlich ([Admin-Tickets-API](#admin-tickets-api)) |
| GET     | `/admin/api/v1/tickets/series`  | Admin-Tickets  | lückenlose Zeitreihe in UTC-Eimern; Bearer-Token erforderlich                                                |
| GET     | `/admin/api/v1/tickets`         | Admin-Tickets  | letzte Tickets mit Cursor; Bearer-Token erforderlich                                                         |
| GET     | `/admin/api/v1/topics/trending` | Admin-Topics   | Trend der Themen (24 h gegen 24 h davor); Bearer-Token erforderlich ([Admin-Topics-API](#admin-topics-api))  |
| GET     | `/admin/api/v1/topics/status`   | Admin-Topics   | Zustand, Budget, Circuit Breaker, letzter Lauf; Bearer-Token erforderlich                                    |
| GET     | `/admin/client-config.json`     | Admin          | `{ mode, locale, name, issuer?, clientId?, scope? }` für die Admin-SPA; ohne Authentifizierung               |
| GET     | `/admin`, `/admin/*`            | Admin          | Admin-SPA (`index.html`, SPA-Fallback und statische Dateien); ohne Authentifizierung                         |

Kontakt und statische Inhalte werden über öffentliche Konfiguration/HTML bereitgestellt und als Wissensquellen registriert; sie haben keine eigene JSON-Route. `/health` testet keine Provider-Verbindung.

## Live-Daten

```json
{
  "data": {
    "timezone": "Europe/Berlin",
    "shifts": []
  },
  "updatedAt": "2026-01-01T12:00:00.000Z",
  "stale": false
}
```

`updatedAt` ist der Zeitpunkt der letzten erfolgreichen Cache-Ladung. Bei einem Provider-Ausfall liefert die Route gegebenenfalls HTTP 200 mit `stale: true`, dem letzten Datenstand und `error`. Ohne erfolgreichen Vorwert sind `data` und `updatedAt` `null`. Clients und Monitoring müssen daher neben HTTP-Status auch den Datenzustand auswerten.

| SDK-Typ    | Datenfelder                                                                                                                                              |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Person`   | `id`, `name`, `phones`; optional `email`, `avatar`, `role`                                                                                               |
| `Shift`    | `userId`, `name`, `start`, `end`                                                                                                                         |
| `Schedule` | `timezone`, `shifts`                                                                                                                                     |
| `Alert`    | `id`, `title`, `description`, `status`, `createdAt`, `severity`                                                                                          |
| `Monitor`  | `id`, `name`, `status` (`up`, `down`, `maintenance`, `unknown`), optional `uptime`, optional `days` (`MonitorDay[]`), optional `hours` (`MonitorHour[]`) |
| `Status`   | `monitors`, `url`, optional `incident`                                                                                                                   |

`MonitorDay` hat die Felder `date` (UTC-Kalendertag `YYYY-MM-DD`) und `status` (`MonitorDayStatus`: `ok`, `partial`, `outage`, `nodata`). `Monitor.days` enthält bis zu 90 Einträge, den ältesten zuerst; der letzte Eintrag ist der heutige UTC-Tag. Das Kuma-Plugin liefert immer genau 90 Einträge, Tage ohne Daten sind `nodata`; andere Quellen dürfen `days` weglassen. `uptime` bleibt der 24-Stunden-Wert und ist keine Zusammenfassung von `days`. Die Tagesregel des Kuma-Plugins steht unter [Plugins](plugins.md).

`MonitorHour` hat die Felder `hour` (Beginn der UTC-Stunde als ISO-8601-String, z. B. `2026-10-06T09:00:00.000Z`) und `status` (`MonitorHourStatus`: `up`, `down`, `maintenance`, `unknown`). `Monitor.hours` enthält bis zu 24 Einträge, den ältesten zuerst; der letzte Eintrag ist die laufende UTC-Stunde. Das Feld ist optional und additiv; derzeit liefert nur der Demo-Modus des Kuma-Plugins es (immer 24 Einträge). `hours` ist weder eine Zusammenfassung von `uptime` noch von `days`, sondern ein eigener, gröberer Verlauf über 24 Stunden.

Eine Schicht ist ab `start` einschließlich bis `end` ausschließlich aktiv. Alle Zeitstempel als ISO-8601 behandeln. Das SIGNL4-Feld `avatar` enthält einen relativen API-Pfad wie `/team/<id>/avatar`; ihn gegen den API-Präfix auflösen. Hat ein SIGNL4-Mitglied keinen Namen, verwendet die Team-Route den Teil der E-Mail-Adresse vor dem `@`, sonst `Teammitglied`. Ohne Bild zeigt das Portal die Initialen; ohne Initialen ein neutrales Personensymbol statt eines leeren Kreises.

## Chat anfragen

```sh
curl --no-buffer http://localhost:3001/api/v1/chat \
  -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"Wie erreiche ich das Team?"}]}'
```

`messages` enthält 1–20 Nachrichten mit den Rollen `user` oder `assistant`; die letzte Nachricht muss `user` sein. Jede Nachricht enthält 1–4000 Zeichen, der gesamte Verlauf höchstens 16000. Optional ist `conversationId` (UUID): ein vom Client erzeugter Schlüssel, der zusammengehörige Anfragen für das Modul [Admin-Chats](admin.md#modul-chats) gruppiert; er verändert die Antwort nicht. Ohne ID ist jede Anfrage eine eigene Unterhaltung, eine ungültige ID ergibt 400. Weitere Felder werden abgelehnt. Fastify begrenzt den Body auf 65536 Bytes.

| SSE-Ereignis | `data`                                                    | Bedeutung                                                                           |
| ------------ | --------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `sources`    | Array aus Quellenmetadaten ohne Quelltext                 | Verwendbarer Kontext mit ID, Titel und gegebenenfalls Link/Zeit/Veraltet-Markierung |
| `delta`      | `{ "text": "…" }`                                         | Antwortstück an bisherigen Text anhängen                                            |
| `tool`       | `{ "server", "tool", "status" }`                          | Tool-Aufruf des Modells; `status` ist `running`, `done` oder `error` (nur mit MCP)  |
| `ui`         | `{ "server", "tool", "uri", "token", "input", "result" }` | MCP App zum Tool-Ergebnis; `token` autorisiert die beiden Routen unten              |
| `done`       | `{}`                                                      | Antwort abgeschlossen                                                               |
| `error`      | `{ "message": "…" }`                                      | Streaming fehlgeschlagen; direkten Kontakt anbieten                                 |

Ein HTTP-200-Stream kann mit `error` enden; ein Client darf HTTP 200 allein nicht als vollständige Antwort werten. Requests können mit 400 (ungültiger Verlauf), 429 (Limit; `Retry-After: 60`), 503 (Chat/Quellen vor Streaming nicht verfügbar) oder 504 (Zeitlimit vor Streaming) scheitern. Unbekannte Routen beziehungsweise IDs liefern je nach Route 404; Avatar-Providerfehler ohne Cache liefern 502.

### MCP Apps: UI und Tools

Nur mit konfigurierten [MCP-Servern](chat-mcp-apps.md); sonst antworten die Routen mit 404. Beide Routen verlangen das `token` aus dem `ui`-Ereignis (30 Minuten gültig), nehmen JSON per POST an und antworten mit `Cache-Control: no-store`. Zusätzliche Felder werden abgelehnt.

| Route                    | Body                                | Antwort                                                                                                           |
| ------------------------ | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `POST /api/v1/chat/ui`   | `{ "token" }`                       | `{ "html" }` der `ui://`-Ressource (MIME `text/html;profile=mcp-app`, begrenzt durch `CSP_CHAT_MCP_MAX_UI_BYTES`) |
| `POST /api/v1/chat/tool` | `{ "token", "name", "arguments"? }` | `{ "content": [{ "type": "text", "text" }], "structuredContent"?, "isError" }`                                    |

Fehler: 403 (Token fehlt, ungültig, abgelaufen oder Body ungültig), 429 (Limit `CSP_CHAT_MCP_APP_RATE_LIMIT`, `Retry-After: 60`), 502 (Tool nicht freigegeben oder MCP-Server nicht erreichbar; ohne Details).

## Header und Zugriffe

Core setzt `Cache-Control: no-store` und `X-Content-Type-Options: nosniff`. CORS erlaubt die in `CSP_ALLOWED_ORIGINS` aufgeführten Origins, GET/POST und keine Credentials. Die Standardrouten benötigen keine Benutzeranmeldung; gespeicherte Teams-/Slack-Gespräche verlangen verifizierte Entra-API-Tokens. WebMCP-Tools im Browser verwenden dieselben GET-Routen und `POST /api/v1/chat`; sie fügen keine Routen hinzu ([WebMCP](webmcp.md)). Nicht-Browser-Clients sind durch CORS nicht von öffentlichen Daten ausgeschlossen.

Weiter: [Konfiguration](configuration.md), [Sicherheit und Daten](security.md), [Betrieb](operations.md).

### Admin-API

Das Plugin `admin` liefert außerdem die Admin-Oberfläche: `GET /admin/client-config.json` (unauthentifiziert; Felder `mode` `demo` oder `oidc`, `locale`, `name`, im OIDC-Modus `issuer`, `clientId`, `scope`; derselbe Rate-Limit-Zähler wie `/admin/api`, 429 mit `Retry-After`) und die SPA unter `/admin` mit Fallback auf `index.html` für Pfade ohne Dateiendung. Sie trägt eine eigene strikte CSP (`script-src 'self'`, `connect-src` nur `'self'` und der Issuer). `/admin/api/` wird nie vom Fallback beantwortet. Details: [Admin-Plugin](admin.md#oberfläche).

Mit dem Plugin `admin` ist jeder Pfad unter `/admin/api/` durch `Authorization: Bearer <OIDC-Access-Token>` geschützt, auch unbekannte Pfade. Statuscodes: 401 (Header fehlt oder Token ungültig, mit `WWW-Authenticate: Bearer` und stets derselben allgemeinen Meldung), 403 (gültiger Benutzer ohne Rolle oder Eintrag in der Erlaubnisliste), 429 (Limit je Client-IP, mit `Retry-After`), 503 (Identitätsanbieter nicht erreichbar). Antworten unter `/admin` tragen `X-Frame-Options: DENY`, eine restriktive `Content-Security-Policy`, `X-Robots-Tag`, `Cache-Control: no-store` und `Referrer-Policy: no-referrer`. Details: [Admin-Plugin](admin.md).

### Absender und Links im Chat

Vor den Antworttexten sendet die API zusätzlich `event: responder` mit `{ "name": "Lena Beispiel", "role": "on-duty" }`. Ohne bestätigte aktive Bereitschaft lautet der Wert `{ "name": null, "role": "service-team" }`. Bestehende `sources`, `delta`, `done` und `error` bleiben erhalten; Clients dürfen unbekannte Ereignisse ignorieren. Die Anfrage bleibt unverändert.

Absender und Quellen gehören jeweils zu einer Antwort, nicht zum gesamten Verlauf. Quellenmarker wie `[ticket:0]` werden im Browser anhand der übermittelten Quellen zu verständlichen Links; unbekannte technische IDs und unsichere Linkziele erzeugen keine Links. Modelltext wird nicht als HTML ausgeführt. Die Quellen einer Antwort zeigt der Browser zusätzlich als einklappbaren, standardmäßig geschlossenen Block „Referenzquellen (n)“; der Zustand gilt pro Antwort und wird nicht gespeichert.

## Admin-Chats-API

Mit den Plugins `admin` und `admin-chats` ([Modul Chats](admin.md#modul-chats)) gibt es vier schreibgeschützte Routen. Sie liegen hinter dem Admin-Wächter: 401 ohne oder mit ungültigem Token, 403 ohne Berechtigung. Es gibt nur `GET` (andere Methoden: 404). Ohne Datenbank (außerhalb des Demo-Modus) antworten die Routen `/`, `/stats` und `/:id` mit 503 „Speicher nicht konfiguriert“; `/settings` antwortet weiterhin. Ungültige Parameter ergeben 400 `{ "error": "…" }` mit lokalisiertem Text; unbekannte Parameter sind ungültig. Alle Beispiele sind synthetisch.

### `GET /admin/api/v1/chats`

| Parameter | Regel                                                                                                                                                                                                        |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `status`  | `ok`, `error` oder `aborted`: Ergebnis der letzten Anfrage                                                                                                                                                   |
| `source`  | nur `ai`                                                                                                                                                                                                     |
| `from`    | ISO-8601-Datum mit Uhrzeit und Zeitzone, zum Beispiel `2026-06-01T00:00:00Z` (ein `+` im Offset als `%2B` kodieren); filtert `last_activity_at`, `from` muss kleiner oder gleich `to` sein                   |
| `to`      | wie `from`                                                                                                                                                                                                   |
| `q`       | Textsuche, getrimmt 2 bis 100 Zeichen, ohne Groß-/Kleinschreibung als Teilstring über den gespeicherten Nachrichtentext; `%`, `_` und `\` sind normale Zeichen. Ohne gespeicherte Inhalte ist die Liste leer |
| `limit`   | ganze Zahl von 1 bis 100, Standard 25                                                                                                                                                                        |
| `cursor`  | undurchsichtiger Wert aus `nextCursor`; ein manipulierter Wert ergibt 400                                                                                                                                    |

Sortierung: `last_activity_at` absteigend, dann `id` absteigend. `nextCursor` ist `null` auf der letzten Seite; wer ihm folgt, erhält jede Unterhaltung genau einmal.

```json
{
  "items": [
    {
      "id": "00000000-0000-4000-8000-100100000000",
      "source": "ai",
      "status": "ok",
      "startedAt": "2026-06-15T10:00:00.000Z",
      "lastActivityAt": "2026-06-15T10:04:00.000Z",
      "requestCount": 2,
      "errorCount": 0,
      "preview": "Beispielanfrage 1.1: Synthetische Frage zum Dienstplan."
    }
  ],
  "nextCursor": null
}
```

`requestCount` und `errorCount` (Ergebnis `error`) stammen aus den vorhandenen Ereignissen. `preview` ist die erste gespeicherte Nutzernachricht, auf 120 Zeichen gekürzt, oder `null`.

### `GET /admin/api/v1/chats/:id`

`id` muss eine UUID sein (sonst 400); eine unbekannte ID ergibt 404 `{ "error": "…" }`.

```json
{
  "id": "00000000-0000-4000-8000-100100000000",
  "source": "ai",
  "status": "ok",
  "startedAt": "2026-06-15T10:00:00.000Z",
  "lastActivityAt": "2026-06-15T10:04:00.000Z",
  "contentStored": true,
  "messages": [
    {
      "id": 1,
      "requestId": "00000000-0000-4000-8000-200100000001",
      "role": "user",
      "content": "Beispielanfrage 1.1: Synthetische Frage zum Dienstplan.",
      "createdAt": "2026-06-15T09:59:58.000Z"
    }
  ],
  "events": [
    {
      "requestId": "00000000-0000-4000-8000-200100000001",
      "at": "2026-06-15T10:00:00.000Z",
      "result": "ok",
      "durationMs": 1800,
      "provider": "demo",
      "responderRole": "service-team",
      "sourceIds": ["schedule", "status"]
    }
  ]
}
```

Höchstens 500 Nachrichten und 500 Ereignisse, jeweils älteste zuerst. `content` ist reine Daten-Zeichenkette (JSON); der Server interpretiert sie nie als HTML. `contentStored` zeigt die aktuelle Einstellung (`false` bei `CSP_ADMIN_CHATS_STORE_CONTENT=false` und für Live-Unterhaltungen im Demo-Modus); dann ist `messages` leer. `responderRole` ist `on-duty`, `service-team` oder `null`, wenn der Fehler vor der Bestimmung des Absenders auftrat.

### `GET /admin/api/v1/chats/settings`

```json
{ "pollIntervalSeconds": 15 }
```

Der Wert stammt aus `CSP_ADMIN_CHATS_POLL_SECONDS` (Standard 15, ganze Zahl von 5 bis 300, siehe [Konfiguration](configuration.md#admin-chats)). Die Chats-Ansicht nutzt ihn als Abstand des REST-Pollings ohne Live-Verbindung. Die Route hat keine Parameter (unbekannte ergeben wie überall 400) und liefert keine Gesprächsdaten.

### `GET /admin/api/v1/chats/stats`

`window` ist `24h` (Standard), `7d` oder `30d`, alles andere ergibt 400.

```json
{
  "window": "24h",
  "from": "2026-06-14T12:30:00.000Z",
  "to": "2026-06-15T12:30:00.000Z",
  "conversations": 3,
  "requests": 4,
  "errors": 1,
  "aborted": 1,
  "errorRate": 0.25,
  "series": [{ "hour": "2026-06-14T12:00:00.000Z", "requests": 0, "errors": 0 }]
}
```

`conversations` zählt Unterhaltungen mit mindestens einem Ereignis im Zeitraum, `requests` die Ereignisse, `errors` und `aborted` die Ereignisse mit diesem Ergebnis. `errorRate` ist `errors / requests` (0 bis 1) oder `null` bei 0 Anfragen. `series` enthält **jede UTC-Stunde, die das Fenster berührt**, einschließlich Stunden ohne Anfragen (echte Nullen eines aktiven Moduls): bei `24h` 25 Einträge (die erste und die laufende Stunde sind nur teilweise im Fenster), bei `7d` 169, bei `30d` 721; `hour` ist der Stundenbeginn. Die Werte stammen aus der Ereignistabelle und stimmen auch ohne gespeicherte Inhalte. Das Fenster kann bei kurzer Aufbewahrung weiter zurückreichen als die Daten.

## Admin-Tickets-API

Mit den Plugins `admin` und `admin-tickets` ([Modul Tickets](admin.md#modul-tickets)) gibt es drei schreibgeschützte Routen. Sie liegen hinter dem Admin-Wächter: 401 ohne oder mit ungültigem Token, 403 ohne Berechtigung. Es gibt nur `GET` (andere Methoden: 404), keine Route außerhalb von `/admin/api/v1/tickets`. Ohne Datenbank (außerhalb des Demo-Modus) antworten alle drei mit 503 „Speicher nicht konfiguriert“, noch vor der Prüfung der Parameter. Ungültige Parameter ergeben 400 `{ "error": "…" }` mit lokalisiertem Text; unbekannte und doppelte Parameter sind ungültig. Alle Beispiele sind synthetisch.

Gezählt wird nach dem Zeitpunkt der Entstehung in der Quelle (`createdAt`), nicht nach der ersten Sicht. Quellen, die in der Instanz nicht angemeldet sind, fließen nirgends ein.

### `GET /admin/api/v1/tickets/summary`

| Parameter | Regel                             |
| --------- | --------------------------------- |
| `window`  | `24h` (Standard), `7d` oder `30d` |

```json
{
  "window": "24h",
  "from": "2026-06-14T12:30:00.000Z",
  "to": "2026-06-15T12:30:00.000Z",
  "configured": true,
  "partial": true,
  "total": 4,
  "previousTotal": 2,
  "sources": [
    {
      "id": "signl4",
      "name": "SIGNL4",
      "count": 3,
      "previousCount": 1,
      "state": "ok",
      "lastSuccessAt": "2026-06-15T12:29:10.000Z"
    },
    {
      "id": "example",
      "name": "Beispiel-Ticketsystem",
      "count": 1,
      "previousCount": 1,
      "state": "failed",
      "lastSuccessAt": "2026-06-15T10:12:00.000Z"
    }
  ]
}
```

`previousTotal` und `previousCount` zählen das unmittelbar vorangehende Fenster gleicher Länge. Ohne angemeldete Quelle ist `configured` `false`, `sources` leer und `total` 0. `state` ist `ok`, `failed` oder `pending` ([Zustände](admin.md#zustände-und-teilausfall)); `lastSuccessAt` ist `null`, solange es keinen erfolgreichen Lauf gab. `partial` ist `true`, sobald eine Quelle nicht `ok` ist. Die Zahl einer Quelle, die nicht `ok` ist, ist der bisher gespeicherte Stand und kann unvollständig sein; sie erscheint nie ohne `state`.

### `GET /admin/api/v1/tickets/series`

| Parameter | Regel                             |
| --------- | --------------------------------- |
| `window`  | `24h` (Standard), `7d` oder `30d` |
| `bucket`  | `1h` (Standard) oder `1d`         |

```json
{
  "window": "24h",
  "bucket": "1h",
  "from": "2026-06-14T12:30:00.000Z",
  "to": "2026-06-15T12:30:00.000Z",
  "partial": false,
  "buckets": [
    { "start": "2026-06-14T12:00:00.000Z", "count": 0 },
    { "start": "2026-06-14T13:00:00.000Z", "count": 2 }
  ]
}
```

Die Eimer sind an UTC ausgerichtet und enthalten **jeden Eimer, den das Fenster berührt**, auch leere mit `count: 0` (bei `24h` und `1h` 24 oder 25 Einträge, der erste und der laufende Eimer sind nur teilweise im Fenster). Die Summe der `count`-Werte entspricht der Zahl der Tickets im Fenster. `partial` gilt wie in `summary`.

### `GET /admin/api/v1/tickets`

| Parameter | Regel                                                                     |
| --------- | ------------------------------------------------------------------------- |
| `limit`   | ganze Zahl von 1 bis 100, Standard 25                                     |
| `cursor`  | undurchsichtiger Wert aus `nextCursor`; ein manipulierter Wert ergibt 400 |

Sortierung: `createdAt` absteigend, dann die interne ID absteigend. `nextCursor` ist `null` auf der letzten Seite; wer ihm folgt, erhält jedes Ticket genau einmal.

```json
{
  "items": [
    {
      "id": 12,
      "source": "example",
      "sourceName": "Beispiel-Ticketsystem",
      "createdAt": "2026-06-15T11:58:00.000Z",
      "title": "Beispiel: Zertifikat für portal.example.invalid läuft ab",
      "severity": 2,
      "status": "Offen",
      "href": "https://tickets.example.invalid/EX-12"
    }
  ],
  "nextCursor": null
}
```

`severity`, `status` und `href` fehlen, wenn die Quelle sie nicht lieferte (`href` nur für `http:` und `https:` ohne Zugangsdaten). `title` und alle Quellenfelder sind reine Daten-Zeichenketten (JSON), die der Server nie als HTML interpretiert; eine Oberfläche muss sie als Text darstellen. `sourceName` ist der Anzeigename des angemeldeten Providers.

## Admin-Topics-API

Mit den Plugins `admin` und `admin-topics` ([Modul Topics](admin.md#modul-topics)) gibt es zwei schreibgeschützte Routen. Sie liegen hinter dem Admin-Wächter: 401 ohne oder mit ungültigem Token, 403 ohne Berechtigung. Es gibt nur `GET` (andere Methoden: 404). Ohne Datenbank (außerhalb des Demo-Modus) antworten beide mit 503 „Speicher nicht konfiguriert“. Ungültige oder unbekannte Parameter ergeben 400 `{ "error": "…" }` mit lokalisiertem Text. Beispiele sind synthetisch.

### `GET /admin/api/v1/topics/trending`

| Parameter | Regel                                |
| --------- | ------------------------------------ |
| `window`  | nur `24h` (Standard)                 |
| `limit`   | ganze Zahl von 1 bis 50, Standard 10 |

Der Trend vergleicht die 24 Stunden vor `generatedAt` mit den 24 Stunden davor, nach Start des Gesprächs (`(jetzt − 24 h, jetzt]` gegen `(jetzt − 48 h, jetzt − 24 h]`). Ein Thema erscheint, wenn es in einem der beiden Fenster mindestens `minCount` (3) Gespräche hat. Sortierung: `count` absteigend, dann `change` absteigend, dann `topic` aufsteigend; `limit` schneidet danach ab. Rückgänge bleiben bis `count: 0` sichtbar.

```json
{
  "window": "24h",
  "from": "2026-06-14T12:30:00.000Z",
  "to": "2026-06-15T12:30:00.000Z",
  "generatedAt": "2026-06-15T12:30:00.000Z",
  "minCount": 3,
  "state": "idle",
  "unclassified": 1,
  "items": [
    {
      "rank": 1,
      "topic": "VPN-Zugang",
      "count": 7,
      "previousCount": 4,
      "change": 3,
      "changePercent": 75,
      "isNew": false
    },
    {
      "rank": 2,
      "topic": "Ausfall Cloud-Dienst",
      "count": 5,
      "previousCount": 0,
      "change": 5,
      "changePercent": null,
      "isNew": true
    },
    {
      "rank": 3,
      "topic": "Druckerstörung",
      "count": 0,
      "previousCount": 4,
      "change": -4,
      "changePercent": -100,
      "isNew": false
    }
  ]
}
```

`change` ist `count − previousCount` (kann negativ sein), `changePercent` ist `change / previousCount × 100` mit einer Nachkommastelle und `null`, wenn `previousCount` 0 ist, `isNew` ist `previousCount === 0`. `unclassified` zählt die Gespräche des aktuellen Fensters ohne Thema. `state` ist der aktuelle Zustand ([Zustände](admin.md#aktivierung-und-zustände)). Bei `budget_exhausted` und `provider_unavailable` antwortet die Route weiter mit 200 und den bisher klassifizierten Daten.

Ist die Funktion nicht aktiv, antwortet die Route mit **503** und nie mit erfundenen oder auf 0 gesetzten Werten:

```json
{
  "error": "Die Themenklassifikation ist nicht konfiguriert: CSP_ADMIN_TOPICS_DAILY_TOKEN_BUDGET fehlt.",
  "state": "not_configured",
  "reason": "no_budget"
}
```

`reason` ist `no_provider`, `no_budget` (`not_configured`), `chats_missing` (`not_installed`), `chats_unavailable` oder `content_not_stored` (`not_available`).

### `GET /admin/api/v1/topics/status`

Keine Parameter. Antwort 200 bei vorhandenem Speicher, auch wenn die Funktion nicht aktiv ist:

```json
{
  "state": "idle",
  "reason": null,
  "demo": false,
  "budget": {
    "dailyTokens": 200000,
    "usedToday": 41230,
    "resetsAt": "2026-06-16T00:00:00.000Z"
  },
  "circuit": { "open": false, "until": null },
  "lastRun": {
    "at": "2026-06-15T12:15:00.000Z",
    "durationMs": 4120,
    "classified": 18,
    "unclassified": 2,
    "result": "ok"
  },
  "topicCount": 9
}
```

`budget` ist `null` ohne Budget und im Demo-Modus, `lastRun` ist `null`, solange seit dem Start kein Lauf stattgefunden hat (`result`: `ok`, `budget_exhausted`, `provider_unavailable` oder `error`). `usedToday` ist eine Schätzung. Die Antwort enthält nie Schlüssel, URLs, Modelltexte oder Gesprächsinhalt.

## Gespeicherte Support-Gespräche

Die optionalen Teams- und Slack-Plugins ergänzen authentifizierte Gesprächsrouten und einen wiederaufnehmbaren SSE-Strom. Im Supportmodus antwortet der Legacy-Chat-Endpunkt mit 409. Schnittstellen, Fehler und Grenzen: [Teams-Support-API](teams-support.md#api).

Slack ergänzt `POST /api/slack/events` (JSON) und `POST /api/slack/actions` (URL-encoded `payload`). Beide prüfen den unveränderten Body mit Slack-Signatur und Zeitstempel; sie verwenden keine Portal-Tokens. Relevante Ereignisse werden vor Bestätigung dauerhaft gespeichert. [Details und Grenzen](slack-support.md).

## Telegram-Webhook

Das aktivierte Telegram-Plugin registriert `POST /api/telegram/webhook` (maximal 128 KiB). Erforderlicher Header: `X-Telegram-Bot-Api-Secret-Token`. Fehlendes/falsches Secret: 401; fehlerhaftes Update: 400; unbekannte Gruppe, Thema oder Nachrichtentyp: 200 ohne Verarbeitung. Zugeordnete Textnachrichten und Button-Aktionen werden vor HTTP-200 dauerhaft gespeichert; bei Datenbankfehlern 5xx für Telegram-Retry. Keine Inhalte oder Bot-Tokens loggen. Gesprächs- und Besuchersitzungsrouten entsprechen Slack. [Betrieb und Einrichtung](telegram-support.md).

### Problem gelöst

`POST /api/v1/conversations/:id/resolve` mit leerem JSON-Objekt und bestehender Portal-Authentifizierung markiert nur das eigene Gespräch als gelöst. Fehlende Authentifizierung: 401; fremde/unbekannte Gesprächs-ID: 404; zusätzliche Body-Felder: 400; bereits ohne Lösung abgeschlossenes Gespräch: 409. Wiederholungen eines gelösten Gesprächs sind idempotent (200). Antwort und SSE-Status enthalten `resolution: { by: "visitor" | "support", name, at }`, wobei `at` Unix-Millisekunden bezeichnet. Der gemeinsame Status ist danach `closed`; der Grund unterscheidet eine Lösung von normalem Abschluss. KI-Generierung wird beendet, Lösungsmeldung und Kanal-Karte werden über die Outbox zugestellt.

## Chat-Capabilities, Transkription und Supportanfrage

`GET /api/v1/chat/capabilities` meldet die serverseitige Verfügbarkeit der Spracheingabe. `POST /api/v1/chat/transcriptions` nimmt eine begrenzte binäre Audioaufnahme an und liefert nur `{ text }`; die Nachricht wird nicht automatisch gesendet. Bei aktivem Support-Transport gilt dessen Authentifizierung. [Formate, Limits und Fehler](chat.md#diktieren).

`POST /api/v1/conversations/:id/request-support` ist eine idempotente Eigentümeraktion mit leerem JSON-Body. Sie pausiert die KI sofort und speichert den Status `waiting` neben `bot`, `support` und `closed`. Die Gesprächsansicht und SSE-Statusereignisse enthalten optional `supportRequest` mit Anfrage-ID, Unix-Zeitpunkt in Millisekunden und Zustellung `pending`, `sent` oder `failed`; die interne Plattform-Nachrichten-ID kann zusätzlich vorhanden sein. [Übergabe, Benachrichtigung und Berechtigungen](chat.md#persönlichen-support-anfragen).

Die optionale [serverseitige MCP-Schnittstelle](mcp.md) ermöglicht externen Agents lesenden Zugriff ohne Browser.
