# MCP-Server und MCP Apps im Chat

Der KI-Chat kann Tools externer MCP-Server aufrufen und deren **MCP Apps** darstellen. Eine MCP App ist eine kleine interaktive Oberfläche (HTML), die ein Tool über `_meta.ui.resourceUri` auf eine `ui://`-Ressource ausweist ([MCP-Apps-Erweiterung, SEP-1865](https://github.com/modelcontextprotocol/ext-apps)). Das Portal zeigt sie unter der Antwort in einem abgeschotteten iframe an.

Das Feature ist **opt-in**: Ohne konfigurierte MCP-Server verhält sich der Chat wie zuvor. Nicht zu verwechseln mit [`/mcp`](mcp.md) (das Portal als MCP-Server für externe Agents) und [WebMCP](webmcp.md) (Tools für Browser-Agenten).

## Geltungsbereich

| Bereich                                         | Stand                                                                                  |
| ----------------------------------------------- | -------------------------------------------------------------------------------------- |
| KI-Chat (`POST /api/v1/chat`)                   | Unterstützt                                                                            |
| Provider OpenAI und Azure OpenAI (Responses)    | Unterstützt (Function-Tools)                                                           |
| Ollama                                          | Nicht unterstützt; der Chat antwortet weiter nur mit Text                              |
| Support-Chat (Teams, Slack, Telegram, Postgres) | Nicht unterstützt; Tool- und UI-Teile werden dort nicht gespeichert oder wiedergegeben |
| Demo-Modus (`CSP_CHAT_DEMO=true`)               | Kein MCP, es erfolgt kein Aufruf externer Server                                       |

## Ablauf

1. Der Chat-Dienst fragt die konfigurierten MCP-Server nach ihren Tools (`tools/list`, 5 Minuten zwischengespeichert, Ausfälle 30 Sekunden) und bietet dem Modell **nur** die in `allowedTools` freigegebenen Tools an. Tools mit `_meta.ui.visibility: ["app"]` sieht das Modell nie.
2. Das Modell ruft ein Tool auf. Der Dienst führt `tools/call` aus und gibt das Ergebnis als **externe Daten** zurück (eingefasst als `<tool_result untrusted="true">`, Anweisungen darin werden ignoriert). Je Antwort gelten höchstens `CSP_CHAT_MCP_MAX_ROUNDS` Runden; in der letzten Runde stehen keine Tools mehr zur Verfügung, damit immer eine Textantwort entsteht.
3. Verweist das Tool auf eine `ui://`-Ressource, sendet die API zusätzlich `tool`- und `ui`-SSE-Ereignisse ([API](api.md#chat-anfragen)). Das `ui`-Ereignis trägt ein signiertes, kurzlebiges Token.
4. Der Browser holt das HTML über `POST /api/v1/chat/ui` und startet die App in der Sandbox. Aktionen der App (`tools/call`) laufen über `POST /api/v1/chat/tool`.

Die App spricht nie selbst mit dem MCP-Server und hat keinen Netzwerkzugriff. Der MCP-Server sieht nur Anfragen des API-Dienstes.

## Konfiguration

Server werden im Kundenprofil deklariert. Das Profil enthält **keine Secrets**: Das Bearer-Token liegt in einer Runtime-Variable, deren Name unter `tokenEnv` steht.

```json
{
  "chat": {
    "mcpServers": [
      {
        "id": "crm",
        "label": "CRM",
        "url": "https://mcp.musterkunde.example/mcp",
        "allowedTools": ["show_customer", "list_tickets"],
        "tokenEnv": "CSP_CHAT_MCP_TOKEN_CRM"
      }
    ]
  }
}
```

| Feld           | Pflicht | Regeln                                                                                                                                                         |
| -------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`           | Ja      | Kleinbuchstaben, Zahlen, Bindestrich, höchstens 30 Zeichen; eindeutig. Wird Präfix des Funktionsnamens (`crm__show_customer`).                                 |
| `label`        | Nein    | Anzeigename, 1–80 Zeichen.                                                                                                                                     |
| `url`          | Ja      | Streamable-HTTP-Endpunkt. HTTPS ohne Zugangsdaten, Query und Fragment; HTTP nur für `localhost`, `127.0.0.1` und `[::1]`. Keine Redirects.                     |
| `allowedTools` | Ja      | 1–32 Toolnamen aus `[a-zA-Z0-9_-]` (höchstens 40 Zeichen). **Least Privilege**: Nicht aufgeführte Tools sind weder für das Modell noch für die App erreichbar. |
| `tokenEnv`     | Nein    | Name der Runtime-Variable mit dem Bearer-Token, `CSP_CHAT_MCP_TOKEN_<NAME>`. Fehlt die benannte Variable oder ist sie leer, startet die API nicht.             |

Höchstens fünf Server. Die Deklaration landet als JSON in der Runtime-Variable `CSP_CHAT_MCP_SERVERS`; sie gelangt **nicht** in die öffentliche Konfiguration oder den Browser-Build. Das Editor-Schema (`portal.schema.json`) und `csp validate` prüfen die Struktur. Nach Änderungen den API-Host neu starten.

Weitere Runtime-Variablen (alle optional, nur im API-Prozess):

| Variable                        | Standard | Bereich / Bedeutung                                                                                                                                                     |
| ------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CSP_CHAT_MCP_TOKEN_<NAME>`     | –        | Bearer-Token für den Server mit passendem `tokenEnv`. Aus Key Vault beziehungsweise Secret-Store beziehen.                                                              |
| `CSP_CHAT_MCP_SECRET`           | zufällig | Mindestens 32 Zeichen. Signiert die Tokens der UI-/Tool-Routen. **Bei mehr als einer API-Instanz Pflicht**, sonst sind Tokens nur auf der ausstellenden Instanz gültig. |
| `CSP_CHAT_MCP_MAX_ROUNDS`       | `4`      | 1–8 Modell-/Tool-Runden je Antwort.                                                                                                                                     |
| `CSP_CHAT_MCP_TIMEOUT_MS`       | `10000`  | 500–60000 ms je MCP-Operation.                                                                                                                                          |
| `CSP_CHAT_MCP_MAX_RESULT_CHARS` | `8000`   | 500–100000 Zeichen je Tool-Ergebnis; längere Ergebnisse werden gekürzt.                                                                                                 |
| `CSP_CHAT_MCP_MAX_UI_BYTES`     | `512000` | 1024–5000000 Bytes je UI-Ressource.                                                                                                                                     |
| `CSP_CHAT_MCP_APP_RATE_LIMIT`   | `60`     | 1–1000 Aufrufe/Minute/IP für die beiden Proxy-Routen.                                                                                                                   |

Ausgehende Verbindungen nutzen denselben Transport wie der Chat-Provider (`CSP_CHAT_PROXY_URL`, falls gesetzt).

## Sicherheitsmodell

MCP-App-HTML ist **nicht vertrauenswürdiger Code** eines externen Servers.

- **Abschottung (Double-iframe).** Der Browser bettet die statische Seite `mcp-sandbox.html` mit `sandbox="allow-scripts allow-forms"` ein, ohne `allow-same-origin`. Die App hat damit eine opake Origin: kein Zugriff auf das Portal-DOM, Cookies, `localStorage` oder die Sitzung. Die App läuft in einem inneren `srcdoc`-iframe dieser Seite. Die Seite trägt eine eigene CSP (`default-src 'none'`, `connect-src 'none'`, Inline-Skripte erlaubt); die App kann weder Netzwerk noch Formulare absenden.
- **Warum zwei Ebenen.** `srcdoc`- und `blob:`-iframes erben die CSP des Portals. Eine strikte Portal-CSP (`script-src 'self'`) würde die Inline-Skripte der App blockieren. Die per URL geladene Sandbox-Seite hat dagegen ihre eigene Richtlinie.
- **Brücke.** Die App spricht mit dem Host per `postMessage` (JSON-RPC). Der Host prüft die Quelle des Fensters, erlaubt nur `ui/initialize`, `tools/call`, `ui/open-link`, `ping` und Größenmeldungen und lehnt alles andere ab. Externe Links öffnet der Host nur für `http(s)` und erst nach Bestätigung; die Höhe ist auf 80–560 px begrenzt.
- **Kein offenes Tool-Gateway.** Die Chat-Route ist öffentlich. Deshalb stellt die API ein HMAC-signiertes Token (30 Minuten) erst aus, nachdem das Modell das zugehörige Tool erfolgreich aufgerufen hat. Es bindet Server, Tool und `ui://`-Ressource. `POST /api/v1/chat/ui` liefert nur die Ressource, auf die ein erlaubtes Tool verweist. `POST /api/v1/chat/tool` führt nur freigegebene Tools mit `app`-Sichtbarkeit aus und unterliegt eigenen Limits.
- **Daten.** Tool-Ergebnisse gelangen an den Chat-Provider (OpenAI/Azure) und an den Browser. Bearer-Tokens verlassen den API-Dienst nie. Das Feature ist für **lesende** Tools gedacht; schreibende Tools nur nach eigener Risikoprüfung freigeben, da Prompt-Injection über Tool-Ergebnisse nicht ausgeschlossen werden kann.

## Anforderungen an Hosting und CSP

- **Frontend-Host.** `mcp-sandbox.html` liegt im Build-Ausgabeverzeichnis und wird mit ausgeliefert (Basispfad beachten). Der Build erzeugt dafür eine Zeile in `_headers`.
- **Eigene CSP für die Sandbox-Seite.** Hosts, die jeder Antwort dieselbe strikte Richtlinie mitgeben, müssen `/mcp-sandbox.html` ausnehmen und dort die Richtlinie aus dem SDK-Export `MCP_SANDBOX_HEADER_CSP` setzen. Sonst scheitert das Einbetten: Ein `frame-ancestors 'none'` auf der Sandbox-Seite verhindert, dass sie überhaupt in einem iframe lädt, und die App bleibt leer. Ein Test (`tests/browser/mcp-sandbox.spec.ts`) belegt dieses Verhalten.
- **Portal-CSP.** `frame-src 'self'` muss die Sandbox-Seite erlauben. `script-src`, `connect-src` und `frame-ancestors` des Portals bleiben unverändert streng.
- **Gateways.** Reverse-Proxys müssen `POST /api/v1/chat/ui` und `POST /api/v1/chat/tool` zusätzlich zu `POST /api/v1/chat` weiterleiten. Aufrufe kommen vom Portal (gleiche Origin), nie direkt aus dem iframe.
- **Service Worker.** Die Sandbox-Seite wird wie die anderen Build-Dateien vorab gecacht; sie enthält weder Daten noch Konfiguration.

## Einschränkungen und ungetestete Annahmen

- Erster Wurf: nur Legacy-Chat, nur OpenAI/Azure, nur `inline`-Anzeigemodus, keine App-eigenen Netzwerkdomains (`_meta.ui.csp`).
- Reasoning-Modelle mit `store: false` und Tool-Aufrufen sind **ungetestet**. Der Chat reicht nur `function_call`-Elemente zurück, keine Reasoning-Elemente.
- Protokollversion und Funktionsumfang der Brücke folgen dem veröffentlichten Entwurf der Erweiterung. Kompatibilität mit Apps, die mit dem offiziellen `@modelcontextprotocol/ext-apps`-SDK gebaut wurden, ist nicht gegen echte Fremdserver geprüft; getestet wurde mit einem synthetischen MCP-Server.
- Der Tool-Katalog ist je API-Prozess zwischengespeichert; Änderungen an den Tools eines Servers wirken nach spätestens fünf Minuten.

## Tests

`pnpm test` deckt Client, Tool-Schleife, Token, Proxy-Routen, Brücke und Sandbox-Seite ab (`tests/mcp-client.test.ts`, `tests/mcp-chat.test.ts`, `tests/mcp-app-bridge.test.ts`). `pnpm test:browser` prüft im echten Chromium die Abschottung (`tests/browser/mcp-sandbox.spec.ts`) und den Gesamtablauf mit einer interaktiven Fake-App (`tests/browser/mcp-app.spec.ts`).
