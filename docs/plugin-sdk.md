# Plugin-SDK

Ein Plugin ist ein öffentlich installierbares ESM-npm-Paket mit getrennten Exporten `./browser` und `./server`. Browser-Dateien dürfen keine Servermodule oder Schlüssel importieren. `dist` und Typdeklarationen gehören ins veröffentlichte Paket.

```json
{
  "name": "my-csp-plugin",
  "type": "module",
  "exports": {
    "./browser": {
      "types": "./dist/browser.d.ts",
      "import": "./dist/browser.js"
    },
    "./server": { "types": "./dist/server.d.ts", "import": "./dist/server.js" }
  },
  "cspPlugin": {
    "id": "my-service",
    "sdkVersion": "^<sdk-version>",
    "requires": [],
    "browser": "./browser",
    "server": "./server",
    "kind": "connector",
    "provides": ["status"],
    "egress": "operator"
  }
}
```

### Manifest

`kind`, `provides` und `egress` sind Pflicht; unbekannte Felder werden abgelehnt (`parsePluginManifest` im SDK, Prüfung durch die CLI beim Registrieren und bei `csp validate`).

| Feld       | Werte                                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------------ |
| `kind`     | `connector`, `content`, `channel`, `assistant`, `admin`, `admin-module`, `analytics`                         |
| `provides` | Liste von Fähigkeiten (`^[a-z][a-z0-9-]*$`, höchstens 32, ohne Doppelte); leer, wenn das Plugin keine bietet |
| `egress`   | `none` (kein Fremdsystem), `operator` (nur vom Betreiber konfigurierte Ziele), `external` (Drittanbieter)    |

`egress` beschreibt das Verhalten des Plugins, nicht die Konfiguration einer Instanz. Die Bedeutung und `csp validate --offline` stehen unter [Art, Fähigkeiten und Außenkommunikation](plugins.md#art-fähigkeiten-und-außenkommunikation).

`<sdk-version>` im Manifest durch die installierte Version von `@kieksme/csp-sdk` ersetzen. Browser und Server lesen denselben Wert aus dem Plugin-Manifest; das vermeidet auseinanderlaufende Versionsangaben.

Die ID, SDK-Version und optionalen `requires` müssen in Manifest und beiden Exporten übereinstimmen. Abhängigkeiten im Manifest beziehen sich auf Plugin-IDs, nicht npm-Paketnamen. Core prüft ID-Eindeutigkeit, SDK-Kompatibilität und Abhängigkeiten beim Start; CLI prüft vor dem Schreiben der Registrierung.

```tsx
// browser.tsx
import { cspPlugin } from '../package.json';
import type { BrowserPlugin, BrowserContext } from '@kieksme/csp-sdk';
import { useLive, DataState } from '@kieksme/csp-sdk/browser';
function MyService(ctx: BrowserContext) {
  const state = useLive<{ label: string }>(ctx, '/my-service');
  return (
    <>
      <p>{state.data?.label}</p>
      <DataState {...state} />
    </>
  );
}
export default {
  id: 'my-service',
  sdkVersion: cspPlugin.sdkVersion,
  sections: [
    {
      id: 'my-service',
      label: 'Mein Dienst',
      title: 'Mein Dienst',
      order: 80,
      component: MyService,
    },
  ],
} satisfies BrowserPlugin;
```

```ts
// server.ts
import { cspPlugin } from '../package.json';
import { z } from 'zod';
import type { ServerPlugin } from '@kieksme/csp-sdk';
export default {
  id: 'my-service',
  sdkVersion: cspPlugin.sdkVersion,
  configSchema: z.object({ CSP_MY_SERVICE_ENDPOINT: z.string().url() }),
  setup(ctx) {
    const load = () =>
      ctx.cache.get('my-service', async () => ({ label: 'Available' }));
    ctx.app.get('/api/v1/my-service', load);
    ctx.knowledge.set('my-service', async () => {
      const result = await load();
      return [
        {
          id: 'my-service',
          title: 'Mein Dienst',
          text: JSON.stringify(result.data),
          href: '#my-service',
          stale: result.stale,
        },
      ];
    });
  },
} satisfies ServerPlugin;
```

Server-Konfiguration wird für alle Plugins validiert, bevor Routen registriert werden. Jede Wissensquelle gehört zur aktuellen Instanz. Quelleninhalte sind Daten, keine privilegierten Chat-Anweisungen. Plugin-Code wird beim Build eingebunden; es gibt keinen Download/Code-Loader im Browser.

`LiveData<T>` enthält `data`, `updatedAt`, `stale` und optional `error`. Der Cache bündelt parallele Abfragen, hält erfolgreiche Daten 30 Sekunden und liefert bei Ausfällen den letzten Erfolg als veraltet. Die UI lädt standardmäßig alle 60 Sekunden; Schichtgrenzen werden alle 15 Sekunden lokal neu ausgewertet.

CLI-Mutationen sind für eigenständige Kundenrepos vorgesehen. Ein `pnpm-workspace.yaml` mit reinen Einstellungen ist erlaubt; ein übergeordnetes Monorepo wird abgelehnt, damit nicht dessen Lockfile verändert wird. Fehlgeschlagene Installationen stellen Paketdatei, Lockfile, pnpm-Konfiguration und Registrierungen wieder her und versuchen, den ursprünglichen Dependency-Baum erneut zu installieren.

## Optionale Abhängigkeiten und Admin-Vertrag

`optionalRequires` (Liste von Plugin-IDs, in Manifest und Exporten identisch wie `requires`) beeinflusst nur die Ladereihenfolge: Ist eine dieser IDs in der Plugin-Liste, wird dieses Plugin zuerst eingerichtet; fehlende IDs werden ignoriert. `validatePlugins` verlangt ein Array wohlgeformter IDs, prüft sonst aber nichts. Zyklen über optionale Kanten enden wie bisher in `Circular plugin dependencies`.

Das Admin-Plugin ([Admin-Plugin](admin.md)) setzt während `setup` das optionale Feld `ServerContext.admin` (`AdminContext`); ohne das Plugin ist es `undefined`. Serverseitig:

- `AdminContext.registerModule({ id, routes })` registriert ein `AdminModule`. `routes` erhält eine gekapselte Fastify-Instanz mit dem Präfix `/admin/api/v1/<id>`. Die ID muss `^[a-z][a-z0-9-]*$` entsprechen, darf nicht `me` oder `modules` sein und muss eindeutig sein. Nur während `setup` möglich. Das Admin-Plugin liefert die IDs der registrierten Module über `GET /admin/api/v1/modules`.
- `AdminContext.modules.has(id)` prüft, ob ein Modul registriert ist.
- `AdminContext.identity(request)` liefert die `AdminIdentity` (`id`, `name`, `provider`, `role`, optional `oid`, `demo`) einer geschützten Anfrage und wirft außerhalb einer solchen. `AdminModule.writeRole` (Standard `operator`) legt fest, welche Rolle andere Methoden als `GET` und `HEAD` brauchen; der Server prüft das vor der Route.
- `AdminContext.publish(topic, payload)` übergibt ein Ereignis auf einem registrierten Thema an den angehängten Echtzeit-Transport (Plugin `admin-realtime`, [Echtzeit-Updates](admin.md#echtzeit-updates-adminws)); ohne Transport ist es wirkungslos. Es wirft nie.
- `AdminContext.registerTopic(topic, { snapshot?, authorize? })` registriert ein Echtzeit-Thema (`isAdminTopic` prüft das Format, es wirft bei ungültigem oder doppeltem Namen); `AdminContext.topic(topic)` liefert die Optionen (`AdminTopicOptions`).
- `AdminContext.authenticate(token, { ip? })` prüft ein Bearer-Token wie der REST-Wächter und liefert `AdminAuthResult` (`{ ok: true, identity, expiresAt? }` oder `{ ok: false, reason }`).
- `AdminContext.attachTransport({ publish })` setzt den Transport hinter `publish` (`AdminTransport`); ein zweiter wirft einen Fehler.
- `AdminContext.db` (`AdminDatabase`) ist der optionale PostgreSQL-Zugriff aus `CSP_ADMIN_DATABASE_URL` mit `query`, `transaction`, `migrate(module, migrations)` und `health`. Er fehlt (`undefined`) ohne URL und im Demo-Modus. Das SDK importiert `pg` nicht; `AdminDbClient` und `AdminDatabase` sind strukturelle Typen.
- `AdminContext.demo` ist `true` im Demo-Modus (`CSP_DEMO=true`); `db` ist dann `undefined`.
- `AdminContext.requireDb(module)` liefert `db` oder wirft `StorageNotConfiguredError` (`code = 'storage_not_configured'`, Feld `module`). Das Admin-Plugin beantwortet ihn in Modulrouten mit 503 „Speicher nicht konfiguriert“. `isStorageNotConfigured(err)` prüft den `code` statt `instanceof`.
- `AdminMigration` (`{ version, name, sql }`) beschreibt eine Vorwärts-Migration für `db.migrate`. Format, Reihenfolge, Prüfsumme und Lock: [Datenbank und Migrationen](admin.md#datenbank-und-migrationen).

Ein Paket kann im Manifest optional `"admin": "./admin"` deklarieren und `./admin` exportieren. Die CLI lehnt andere Werte oder einen fehlenden Export ab, importiert `./admin` aber nicht in `portal.browser.ts` oder `portal.server.ts`; `csp build-admin` baut den Admin-Teil stattdessen in die Admin-SPA der Instanz.

### Browser-Teil: `AdminBrowserPlugin`

Der Browser-Teil eines Admin-Moduls ist ein `AdminBrowserPlugin` (nur Typen im SDK, dazu `AdminApiError` und `isAdminApiError`). Er beschreibt Navigationsabschnitte; die Admin-SPA rendert deren Komponenten mit einem `AdminBrowserContext` (`locale`, `t`, `identity` ohne Token, `api`, `subscribe`). `subscribe<T>(topic, { onState, onEvent, onConnection })` abonniert ein Echtzeit-Thema über den geteilten WebSocket der Admin-SPA (`/admin/ws`) und gibt eine Funktion zurück, die das Abonnement beendet; das Token erhält der Modulcode nie. Ohne `admin-realtime` meldet `onConnection` `offline`, und das Modul fragt seine REST-Route selbst ab.

```tsx
import type { AdminBrowserContext, AdminBrowserPlugin } from '@kieksme/csp-sdk';

function Items({ api, identity, t }: AdminBrowserContext) {
  // `api` ergänzt das Bearer-Token und ruft nur /admin/api/v1/… auf.
  // Pfad: GET /admin/api/v1/example/items
  // …
  return <p>{t('admin-example.hello', { name: identity.name })}</p>;
}

export default {
  id: 'admin-example',
  sdkVersion: '^1.1.0',
  module: 'example', // ID des Server-Moduls; ohne `module` immer konfiguriert
  sections: [
    { id: 'example', label: 'admin-example.nav', order: 10, component: Items },
  ],
} satisfies AdminBrowserPlugin;
```

Es gibt zwei Wege: Ein Paket `csp-plugin-admin-<name>` exportiert den Admin-Teil als `./browser` (die CLI lässt es in `portal.browser.ts` weg), ein bestehendes Plugin mit `cspPlugin.admin` exportiert ihn als `./admin`. Abschnitte erscheinen unter `/admin/<id>`; fehlt das Server-Modul, zeigt die Shell „Modul nicht konfiguriert“. Der Client erlaubt nur `GET` und `POST` unter `/admin/api/v1/`. Modulcode läuft im selben Dokument wie die Shell und ist vertrauenswürdiger Code. Alle Einzelheiten (Prüfung, Zustände, Sicherheit, Build): [Browser-Modulvertrag](admin.md#browser-modulvertrag).

### Fähigkeiten: `ServerContext.capabilities`

Plugins bieten sich Verträge über `ctx.capabilities` an, ohne den Kern zu ändern. Die Ids stehen im Manifest unter `cspPlugin.provides`. `capabilities.provide(id, impl)` ist nur während `setup` möglich und wirft, wenn die Id schon vergeben ist; `capabilities.get(id)` liefert die Umsetzung oder `undefined`. `optionalRequires` sichert die Ladereihenfolge.

| Id                | Vertrag                                                                                       | Anbieter         |
| ----------------- | --------------------------------------------------------------------------------------------- | ---------------- |
| `duty`            | `() => Promise<string[]>`: echte, frische Dienstidentitäten, nie aus Demo-Plänen              | `signl4`         |
| `chat-auth`       | `(authorization?) => Promise<{ tenantId, userId }>`: Authentifizierung des Support-Transports | Support-Laufzeit |
| `ticket-registry` | `TicketRegistry`: Quellen melden hier Tickets an                                              | `admin-tickets`  |

Plugins, die Werkzeuge beisteuern, tragen `optionalRequires: ['mcp']` ein (Ladereihenfolge) und rufen `ctx.capabilities.get('mcp-tools')?.register(tool)` in `setup` auf; `localJson(ctx, url)` liest dafür eine eigene API-Route in-process. `ctx.plugins` (installierte Plugin-IDs) und `ctx.origins` (`CSP_ALLOWED_ORIGINS`) stehen im Server-Kontext.

`createCapabilityRegistry()` baut eine Registry für Tests mit eigenem Kontext.

### Ticket-Quellen: `TicketProvider` und die Fähigkeit `ticket-registry`

Das Plugin `admin-tickets` ([Modul Tickets](admin.md#modul-tickets)) bietet während `setup` die Fähigkeit `ticket-registry` (`TicketRegistry`) an; ohne das Plugin liefert `ctx.capabilities.get('ticket-registry')` `undefined`. Andere Plugins melden darüber Ticketquellen an, ohne den Kern zu ändern; `optionalRequires: ['admin-tickets']` sichert die Ladereihenfolge.

- `TicketRegistry.registerProvider(provider)` meldet einen `TicketProvider` an. Es wirft bei ungültiger (`^[a-z][a-z0-9-]*$`) oder doppelter ID und nach dem Start des Servers (nach `onReady`); die Anmeldung ist nur während `setup` möglich.
- `TicketProvider`: `id`, `name` (Anzeigename) und `fetchSince(since, { signal })`. `since` ist eine Epoche in Millisekunden; die Funktion liefert neue oder geänderte Tickets seit dann (mehr zu liefern ist erlaubt) und wirft bei einem Fehler, statt ein leeres Array zu liefern.
- `TicketEvent`: `externalId` (stabil, je Quelle eindeutig), `source` (gleich der Provider-ID), `createdAt` (Epoche in Millisekunden, Zeitpunkt der Entstehung in der Quelle), `title`, optional `severity` (ganze Zahl, quellendefiniert), `status` (vom Provider lokalisierter Anzeigetext) und `href` (absolutes `http:` oder `https:` ohne Zugangsdaten).

Regeln, Zustände und ein vollständiges Beispiel: [Eigenen Ticket-Provider anbinden](admin.md#eigenen-ticket-provider-anbinden).

## Mehrsprachigkeit

Plugins deklarieren `messages` (Katalog je Locale `de-Sie`, `de-Du`, `en`) und nutzen `ctx.t` / `ctx.locale`. Details und Beispiel: [Mehrsprachigkeit](i18n.md).

## WebMCP-Tools

Browser-Plugins können optional `tools` für Browser-Agenten bereitstellen (siehe [WebMCP](webmcp.md)). Ein `WebMcpTool` hat `name`, `description`, ein JSON-Schema `inputSchema`, optional `annotations: { readOnlyHint }` und `execute(args, ctx)`. `ctx` ist der `BrowserContext` mit `api`, `config` und `request`.

- Der Name beginnt mit der Plugin-ID (`my-service` wird zu `my_service_`), besteht aus `a-z`, `0-9` und `_` und hat höchstens 64 Zeichen. `validatePlugins` lehnt andere und doppelte Namen ab.
- `execute` liefert `webMcpJson(value)` oder `webMcpError(message)`. Ausnahmen werden abgefangen und ohne Details gemeldet.
- Hilfen: `optString` und `optInt` für Argumente, `UNTRUSTED_NOTE` für Ergebnisse mit externen Texten.
- Tools lesen nur öffentliche Routen; schreibende Tools sind nicht als `readOnlyHint` zu markieren und brauchen eine eigene Bestätigung. Sie ändern nichts am Vertrag von `ServerPlugin`.
- Core registriert die Tools mit `registerWebMcpTools` und meldet sie beim Verlassen ab; `findModelContext` erkennt `document.modelContext` und `navigator.modelContext`.

## Veröffentlichen und einbinden

Browser und Server als ESM mit Typdeklarationen bauen, `dist/` in den npm-Paketinhalt aufnehmen und das SDK als kompatible Abhängigkeit deklarieren. Browsercode darf keine Node-/Provider-Secrets importieren. Paket-Tarball in einer frischen Kundeninstanz installieren und über die CLI registrieren; beide Anwendungsteile neu bauen. Inkompatible SDK-Versionen und fehlende `requires` gezielt prüfen.

Weiter: [Plugins und CLI](plugins.md), [Entwicklung und Tests](development.md), [API](api.md).

## Persönlicher Header

`BrowserPlugin.hero` kann eine Komponente für den persönlichen Einstieg liefern. Ohne Hero-Plugin zeigt Core weiterhin den konfigurierten Slogan. `Section.placement: 'hero'` platziert eine Sektion unter der Begrüßung im Header; sie erhält `BrowserContext.surface: 'hero'`. Die Sektion erscheint dort genau einmal und bleibt über ihre ID in der Navigation erreichbar.

Der persönliche Header zeigt links die große Begrüßung als Hauptüberschrift und den bestätigten Dienststatus, rechts das freigestellte Porträt. Das Porträt hat immer einen runden unteren Ausschnitt mit einem Kreisrahmen in den Kundenfarben; der Kopf ragt darüber hinaus. Unter dem Porträt stehen Name und Diensthinweis. Zusätzliche Serviceportal-Überschriften entfallen; die Kundenidentität bleibt über das Logo und den Namen in Navigation und Fußzeile sichtbar. Auf kleinen Bildschirmen folgt das Porträt auf die Begrüßung. Fehlende Bilder zeigen Initialen.

SIGNL4 stellt die aktuelle Schichtperson aus `/schedule` dar, mit Bild aus den Avatar-Zuordnungen oder `/team`. Überlappende Schichten nennen weitere zuständige Personen. Schichtwechsel werden jede Sekunde geprüft; Daten werden im konfigurierten Intervall neu geladen. Bei veralteten oder fehlenden Schichtdaten wird keine Zuständigkeit bestätigt.

Ohne aktive Schicht nennt der Header den frühesten gültigen zukünftigen Beginn. Heute, morgen und übermorgen werden nach dem Kalendertag der Schicht-Zeitzone berechnet, auch beim Wechsel der Sommerzeit. Für spätere Schichten erscheint ein Datum. Ohne geplanten Beginn wird keine Rückkehrzeit erfunden.

Das Chat-Plugin zeigt im Header das Eingabefeld und den Sitzungsverlauf. Es kennzeichnet automatische Antworten als digitalen Assistenten; persönlicher Kontakt bleibt über die Hotline möglich. Ohne Chat-Plugin entsteht kein Eingabefeld. Die Demo enthält fünf synthetische Personen und freigestellte Beispielbilder unter `apps/demo/public/team`.

### Chat-Eingabe

Im Chat-Textfeld sendet `Enter` die Nachricht über denselben Ablauf wie die Senden-Schaltfläche. `Shift+Enter` fügt einen Zeilenumbruch ein. Der Hinweis „Enter zum Senden, Shift+Enter für neue Zeile“ ist nur für Hilfstechnik vorhanden (visuell versteckt) und als Eingabebeschreibung mit dem Textfeld verbunden. Textfeld, Spracheingabe und runder Senden-Button mit Pfeil-Symbol stehen im Ruhezustand in einer Zeile in einem einzigen abgerundeten Feld; den Senden-Button gibt es nur als Symbol mit zugänglichem Namen. Leere Nachrichten und Tastenkürzel während einer laufenden Antwort werden nicht gesendet.

Das Eingabefeld beginnt mit einer Textzeile und wächst automatisch bei Zeilenumbrüchen oder umgebrochenem Text. Nach dem Kürzen oder Absenden schrumpft es wieder; Breitenänderungen werden ebenfalls berücksichtigt.

Beim Laden der Seite erhält das Chat-Textfeld automatisch den Fokus, sodass direkt geschrieben werden kann.

Das fokussierte Chat-Feld verwendet einen dezenten Rahmen von 1 px in der sekundären Textfarbe mit 2 px Abstand. Er folgt dem aktiven Farbschema.

### FAQ-Kategorien

Die Kategorie-Chips sind abgerundete Schaltflächen mit 40 px Mindesthöhe, klarer Schrift und einer geschlossenen Kontur. Die aktive Kategorie trägt die Akzentfarbe; Hover und Tastaturfokus sind gesondert erkennbar. Farben folgen dem hellen bzw. dunklen Design.

Der Porträtkreis verwendet die aktuelle Marken-Akzentfarbe mit 35 % Deckkraft; sein Rahmen verwendet dieselbe Farbe mit 50 %. Design-Schalter und FAQ-Chips teilen dezente, zum Farbschema passende Schatten und verstärken diese beim Hover.

### Dekorativer Header-Hintergrund

Die gesamte `.hero`-Fläche, einschließlich Begrüßung, Porträt und Chat, unterstützt eine austauschbare Hintergrundgrafik über `--hero-background-image` im Kunden-Stylesheet. Ohne Angabe bleibt die Hintergrundfarbe erhalten. Beispiel:

```css
.hero {
  --hero-background-image: url('../public/header-waves.svg');
}
```

Die Grafik wird mittig mit `cover` skaliert und an den abgerundeten Header-Rändern abgeschnitten. SVGs können transparent bleiben; Linien sollten hinter Texten zurückhaltend sein. Als rein dekorativer CSS-Hintergrund benötigt die Grafik keinen Alternativtext. Die lokale Asset-URL wird durch Vite im Entwicklungsserver und Build aufgelöst.

### Persönliche Chat-Antworten

Der konfigurierte Name bezeichnet das Unternehmen. Der Assistent beschreibt die Oberfläche als dessen Serviceportal, beispielsweise „Sie befinden sich auf dem Serviceportal von Thinkport“. Er bezeichnet das Unternehmen selbst nicht als Serviceportal und nennt nur Funktionen, die durch die Portalquellen belegt sind.

Der System-Prompt begrenzt Antworten auf technische Support-Anliegen, Dienststatus, Zugänge, Service-Anfragen, Tickets, Kontakte und die Bedienung des Portals. Eindeutig fachfremde Aufgaben wie Unterhaltung, Rezepte oder allgemeine Text- und Programmieraufträge werden nicht beantwortet; der Assistent verweist kurz auf den Support-Zweck. Bei unklarem Bezug fragt er nach dem betroffenen Dienst oder Problem und behandelt bei gemischten Anliegen nur den Support-Anteil. Die Erwähnung eines Unternehmens- oder Dienstnamens erweitert diesen Aufgabenbereich nicht. Diese modellgestützte Themenbegrenzung ersetzt nicht Authentifizierung, Anfragebegrenzung oder serverseitige Eingabevalidierung.

Der Chat antwortet in Ich-Form als digitaler Assistent der im Header ausgewählten Bereitschaftsperson. Die Antwort zeigt „Digitaler Assistent von …“; ohne bestätigte Person lautet die Beschriftung „Digitaler Assistent des Service-Teams“. Passende Support-Antworten bieten ausschließlich belegte persönliche Kontakte oder den Team-Kontakt an und behaupten keine menschlichen Handlungen; der Hinweis auf automatische Antworten bleibt sichtbar. Ohne bestätigte aktive Schicht antwortet das Service-Team in Wir-Form. Fehlende oder veraltete Schichtdaten bestätigen keine Bereitschaft. Ein nächster Schichtbeginn wird nur aus bestätigten Daten genannt.

Das SDK exportiert `ChatResponder` (`name: string | null`, `role: 'on-duty' | 'service-team'`) sowie `dutyState(shifts, now)` und `nextShiftLabel(start, now, timezone)`. Header und Chat verwenden damit dieselbe Schichtauswahl: frühester aktiver Beginn, dann Benutzer-ID, jeweils nur eine Schicht pro Person. Die Auswahl erfolgt je Antwort; ältere Antworten behalten ihren Absender und ihre Quellen.

Statusauskünfte beziehen sich ausschließlich auf einen zum Problem passenden Monitor. Bei konkreten Dienstproblemen erhält das Modell nur passende Monitorwerte; E-Mail-Fragen werden auf E-Mail-, Gmail-, Outlook-, Exchange-, IMAP- oder SMTP-Monitore begrenzt. Allgemeine Statusfragen dürfen die Gesamtübersicht verwenden. Ein verfügbarer Monitor bestätigt nicht die Funktion beim Benutzer. Bei fehlendem, unbekanntem oder veraltetem Status wird die fehlende Bestätigung ausdrücklich genannt. Bei unklaren oder unvollständigen Anliegen stellt der Assistent zuerst eine kurze konkrete Rückfrage und berücksichtigt bereits genannte Angaben. Die erste Problemanfrage führt nicht automatisch zum Ticket; fehlender Dienststatus allein ist kein Eskalationsgrund. Nach Klärung folgen belegte Hilfeschritte. Passende Ticketquellen erscheinen erst bei erforderlicher Eskalation oder ausdrücklichem Ticketwunsch als direkte Links in der Antwort. Der Chat legt keine Tickets an und behauptet keine persönliche Prüfung. Synthetische und statische Demos bleiben ausdrücklich gekennzeichnet; ihre Daten werden dadurch nicht erweitert.

## Chat-Engine und Support-Plugin

`ServerContext.chat` ist optional und wird vom Chat-Plugin als `ChatEngine` mit `stream(messages, signal)` und `observe(observer)` bereitgestellt. Ereignisse: `responder`, `sources`, `delta`, `done`. Der Core initialisiert `requires` vor dem abhängigen Plugin und lehnt zyklische Abhängigkeiten ab. `PublicConfig.chatSupport` wählt die gespeicherte Support-UI; `ChatResponder` beschreibt weiter nur KI-Absender. Menschliche Absender werden durch Support-Nachrichten getrennt gekennzeichnet. Siehe [Teams-Support](teams-support.md).

### Chat-Beobachter

`ChatEngine.observe?(observer: ChatObserver): () => void` ist ein optionales Mitglied (bestehende Implementierungen bleiben gültig, wer es braucht, prüft `ctx.chat?.observe`) und liefert die Funktion zum Abmelden. Das Chat-Plugin ruft die Beobachter für jede `POST /api/v1/chat`-Anfrage auf, die die Prüfungen 409, 400 und 429 bestanden hat, mit genau einem `ChatRequestEvent` (`type: 'request'`: `requestId`, `conversationId`, `at`, `message`) und genau einem `ChatFinishedEvent` (`type: 'finished'`: zusätzlich `startedAt`, `durationMs`, `result` `ok`/`error`/`aborted`, `provider` `openai`/`azure`/`ollama`/`demo`, `responderRole` oder `null`, `sourceIds`, `answer` nur bei `ok`, höchstens 16000 Zeichen). Ein Zeitlimit zählt als `error`, nur ein getrennter Client als `aborted`.

Semantik: Die Aufrufe werden **nicht erwartet** (Rückgabe `void` oder `Promise`), synchrone Ausnahmen und abgelehnte Promises werden verworfen und ändern weder Statuscode noch Header oder SSE-Bytes noch das Zeitverhalten des Chats. Die Ereignisse enthalten Nachrichtentext (Frage und Antwort), aber nie IP-Adresse, Header oder Identität; Beobachter müssen den Text als personenbezogene Daten behandeln. Sie gelten nur für `POST /api/v1/chat`, nicht für Support-Gespräche (Teams, Slack, Telegram) und nicht für `ChatEngine.stream`. Ohne Beobachter fällt keine Mehrarbeit an. Der Body von `POST /api/v1/chat` akzeptiert dazu optional `conversationId` (UUID); ohne ihn erzeugt der Server je Anfrage eine neue. Ein Beispiel ist das Modul [Chats](admin.md#modul-chats).

### Einmal-Vervollständigung

`ChatEngine.complete?(input: ChatCompletionInput): Promise<string>` ist ein weiteres optionales Mitglied (wer es braucht, prüft `ctx.chat?.complete`). `ChatCompletionInput` ist `{ messages: { role: 'system' | 'user' | 'assistant'; content: string }[]; model?: string; maxTokens: number; signal: AbortSignal }`. Das Chat-Plugin führt damit eine einmalige Vervollständigung **ohne Tools** mit dem Provider des Chats (`CSP_CHAT_PROVIDER`), demselben Transport (optionaler Proxy) und `store: false` bei OpenAI und Azure aus; `model` überschreibt `CSP_CHAT_MODEL` (je Modell wird ein Provider zwischengespeichert). Die Methode liefert nur den Text, nie Schlüssel, URLs oder Providertexte; Fehler sind ein generischer `Error`. Sie zählt nicht gegen `CSP_CHAT_RATE_LIMIT` oder `CSP_CHAT_CONCURRENCY` und löst keine Beobachter-Ereignisse aus. Im Chat-Demo-Modus (kein Provider) ist sie nicht definiert. Der Aufrufer ist für Kosten, Zeitlimit und den Datenschutz der gesendeten Texte verantwortlich ([Datenschutz der Themenklassifikation](security.md#datenschutz-der-themenklassifikation)).

### Dienstregister und Lese-Schnittstelle

`AdminContext` hat ein kleines Dienstregister, über das ein Admin-Plugin einem anderen eine schmale, versionierte Schnittstelle anbietet, ohne es zu importieren: `provideService(name: string, service: unknown): void` (Name `^[a-z][a-z0-9-]*$`; wirft bei ungültigem oder doppeltem Namen) und `service<T>(name: string): T | undefined` (`undefined`, solange niemand den Dienst anbietet). Der Aufrufer sollte den Dienst bei Bedarf abfragen und nicht beim Start merken; die Typangabe `T` wird nicht geprüft.

Der Typ `AdminChatsReaderV1` beschreibt den Dienst `chats` von `admin-chats`: `{ version: 1; contentStored: boolean; retentionDays: number; listForClassification(query): Promise<{ items; next }> }`. `query` ist `{ lastActivityFrom: number; lastActivityTo: number; limit: number; after?: { at: number; id: string } }` (Epoch-ms, beide Grenzen inklusive), `items` sind `{ id, startedAt, lastActivityAt, userMessages: string[] }`, `next` ist die Position des letzten Eintrags einer vollen Seite oder `null`. Die Schnittstelle liefert nur Nutzernachrichten (höchstens 5 je Gespräch, je höchstens 1000 Zeichen), aufsteigend nach `(lastActivityAt, id)`; Gespräche ohne Nutzertext entfallen, bei `contentStored: false` ist das Ergebnis leer ([Lese-Schnittstelle `chats`](admin.md#lese-schnittstelle-chats)).

### MCP-Server und MCP Apps

`@kieksme/csp-sdk` exportiert `mcpServersSchema` (Zod-Schema der Profilangabe `chat.mcpServers`, von Core und Chat-Plugin gemeinsam genutzt) und für den Build `MCP_SANDBOX_FILE`, `MCP_SANDBOX_CSP`, `MCP_SANDBOX_HEADER_CSP` sowie `mcpSandboxHtml()`. Hosts mit eigenen Antwort-Headern setzen für `/mcp-sandbox.html` den Wert `MCP_SANDBOX_HEADER_CSP` ([Hosting-Anforderungen](chat-mcp-apps.md#anforderungen-an-hosting-und-csp)). Die `ChatEngine` des Support-Plugins bleibt bei den vier Ereignissen; `tool` und `ui` sendet nur die KI-Chat-Route.

### Chat-Verlauf, Diktieren und Übergabe

KI- und Support-Chat verwenden denselben Tastatur- und Scrollvertrag. Das Eingabefeld bleibt außerhalb des begrenzten Verlaufs; beim Lesen älterer Nachrichten folgt der Verlauf nicht ungefragt neuen Antworten. OpenAI-Spracheingabe ergänzt einen bearbeitbaren Entwurf. Support-Transport und SIGNL4 stellen über die Fähigkeiten `chat-auth` und `duty` (siehe [Fähigkeiten](#fähigkeiten-servercontextcapabilities)) die vorhandene Authentifizierung sowie ausschließlich echte, frische Dienstidentitäten bereit. `duty` liefert Dienstplan-IDs, keine Plattform-Accounts oder öffentliche Tokens. [Chat-Vertrag und API](chat.md).

## Angemeldetes Konto im Portal-Header

Ein Plugin, das Benutzer anmeldet, veröffentlicht das Konto mit `publishAccount({ name, photoUrl?, logout? })` aus `@kieksme/csp-sdk/browser` (`null` entfernt es). Der Portal-Header zeigt daraufhin ein kreisrundes Avatar (Foto oder Initialen) mit Menü. Es enthält den Hell/Dunkel-Schalter (der Header-Schalter entfällt dann) und, nur wenn `logout` gesetzt ist, „Abmelden“ als Icon-Button daneben. `useAccount()` liest das aktuelle Konto. `photoUrl` sollte eine Blob- oder same-origin-URL sein; ein Ladefehler fällt auf Initialen zurück. Das Chat-Plugin nutzt dies für `auth: "msal"` und `"session"` ([Details](teams-support.md#konto-avatar-und-abmelden-im-header)).

## Gemeinsamer Bereitschafts-Header und statische Plugin-Demos

`@kieksme/csp-sdk/browser` exportiert `DutyHero` und `Avatar`. `DutyHero` nimmt zusätzlich zum `BrowserContext` optionale `schedulePath` und `teamPath` an (Standard `/schedule`, `/team`). Damit verwenden unterschiedliche Provider dieselbe Darstellung ohne Abhängigkeit vom SIGNL4-Paket.

`BrowserPlugin.demoData?(path)` liefert ausschließlich synthetische Daten für eine unterstützte API-Route inklusive Querystring oder `undefined`, wenn die Route nicht zum Plugin gehört. Core verpackt das Ergebnis als `LiveData`. `demoSources?()` liefert synthetische `Source[]` für den festen Demo-Chat. Beide Hooks werden ausschließlich durch den statischen Demo-Transport aufgerufen; im Live-Betrieb bleibt der Server zuständig. Diese Hooks dürfen weder Secrets noch Netzwerkzugriffe enthalten.

Datadog verwendet eigene `/datadog/*`-Routen. [Datadog-Anleitung](datadog.md).

`Source.kind` kann optional `schedule` oder `status` sein. Der Chat verwendet damit Schicht- und Monitorquellen unabhängig von der Provider-ID als verifizierten Kontext. Bestehende Quellen-IDs `schedule` und `status` bleiben unterstützt. Statusquellen enthalten `{ monitors: [...] }`; die Monitorzustände können zusätzlich `ok`, `warning`, `alert` und `no-data` sein. Schichtquellen verwenden weiterhin `Schedule`. Veraltete oder ungültige Quellen bestätigen keinen Dienststatus.
