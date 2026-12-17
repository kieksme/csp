# Sicherheit und Daten

## Öffentliche Oberfläche

Die Standard-Module des Portals und deren API-Routen haben keine Anmeldung. Hotline, Teamkontakte, E-Mail-Adressen, Schichten, Alert-Beschreibungen, Status und statische Inhalte sind öffentlich, sobald die betreffenden Plugins aktiviert sind. Inhalte und Kontakte deshalb vor einem produktiven Deployment auf ihre Eignung zur Veröffentlichung prüfen.

`CSP_ALLOWED_ORIGINS` begrenzt Browser-CORS-Zugriffe und ist keine Authentifizierung. Auch vCards und Team-Avatare sind öffentlich; die API beschränkt deren IDs auf das konfigurierte Team.

## Provider-Schlüssel und Build

Die Vite-Konfiguration lädt Umgebungswerte, aber `publicConfig` exportiert nur explizit ausgewählte öffentliche Felder. Provider-Schlüssel gehören in Runtime-Secrets des API-Hosts. Sie dürfen nicht in `VITE_*`, öffentliche GitHub-Variablen, Kundeninhalte oder Bild-/Frontend-Artefakte aufgenommen werden.

Öffentliche URL-Konfiguration akzeptiert HTTP(S) oder erlaubte absolute URL-Pfade und lehnt eingebettete Zugangsdaten ab. Inhaltstexte unterstützen Markdown ohne HTML-Ausführung. Kunden-`.env`-Dateien bleiben außerhalb von Git und Docker-Images.

## Providerzugriffe und Chat

SIGNL4 wird lesend verwendet: Team und Bilder über GET, Schichten und Alerts über lesende POST-Abfragen. Das Portal bestätigt keine Signls und verändert keine Schichten. Kuma verwendet veröffentlichte Statusseiten-Endpunkte.

Der Chat lädt Wissensquellen ausschließlich aus der eigenen Instanz. Ausgewählte statische und Live-Daten sowie der übergebene Gesprächsverlauf werden an OpenAI, Azure OpenAI oder Ollama übertragen. OpenAI/Azure erhalten `store: false`; daraus folgt keine allgemeine Zusicherung über die Aufbewahrung beim Provider. Dessen Betrieb und Datenverarbeitung separat passend zur Kundeninstanz konfigurieren.

Quellen und Benutzertexte werden als Daten behandelt. Die Systemanweisung beschränkt Antworten auf den Quellkontext, kennzeichnet fehlende/veraltete Daten und verbietet behauptete Aktionen. Ohne konfigurierte MCP-Server hat der Chat selbst keine ausführenden Tools und keine Ticket-/Alert-Mutationen. Mit `chat.mcpServers` darf das Modell ausschließlich die dort freigegebenen Tools externer MCP-Server aufrufen; Ergebnisse gelten als externe Daten, und MCP Apps laufen in einer abgeschotteten Sandbox ([MCP-Server und MCP Apps im Chat](chat-mcp-apps.md)). KI-Antworten können dennoch fehlerhaft sein; für dringende Störungen den direkten Kontakt verwenden.

## MCP-Server und MCP Apps im Chat

Optional und nur serverseitig konfiguriert ([Details](chat-mcp-apps.md)). Der API-Dienst ruft nur die in `allowedTools` je Server freigegebenen Tools auf, standardmäßig sind es keine. Bearer-Tokens kommen aus Runtime-Variablen (`CSP_CHAT_MCP_TOKEN_<NAME>`), nie aus dem Profil, und erreichen weder Browser noch Modell. Tool-Ergebnisse sind nicht vertrauenswürdige Daten und werden als solche eingefasst und gekürzt; sie gehen an den Chat-Provider und den Browser. HTML von MCP Apps läuft nie in der Portal-Origin, sondern in einem `sandbox`-iframe ohne `allow-same-origin` mit eigener CSP (kein Netzwerk, keine Navigation). Die zusätzlichen Routen `POST /api/v1/chat/ui` und `POST /api/v1/chat/tool` verlangen ein signiertes, 30 Minuten gültiges Token, das erst nach einem erfolgreichen Tool-Aufruf des Modells ausgestellt wird, und sind ratenbegrenzt. Mehr als eine API-Instanz braucht dasselbe `CSP_CHAT_MCP_SECRET`. Schreibende Tools nur nach eigener Risikoprüfung freigeben.

## WebMCP

Mit WebMCP rufen Agenten im Browser Tools des Portals auf ([WebMCP](webmcp.md)). Die Tools sind lesend, nutzen nur die öffentlichen Routen und die öffentliche Konfiguration und enthalten keine Schlüssel. Einzige Ausnahme in der Wirkung ist `chat_ask`: Es ändert keine Daten, verbraucht aber Chat-Kontingent und Limits und sendet den übergebenen Verlauf wie der Chat an den konfigurierten Provider.

Standardmäßig ist WebMCP an. Teamnamen, E-Mail-Adressen und Telefonnummern sind ohnehin öffentlich, werden dadurch aber für beliebige Agenten im Browser maschinenlesbar. `public.webmcp: false` beziehungsweise `CSP_WEBMCP=false` schaltet die Registrierung ab. Texte aus Alerts, Inhalten und Chat-Antworten stammen aus externen Quellen und sind für den Agenten Daten, keine Anweisungen; entsprechende Ergebnisse tragen ein `notice`. Veraltete Daten werden nie als bestätigt ausgegeben. Es gibt keine Tools, die Tickets anlegen, Alerts bestätigen oder Schichten ändern. Die Schnittstelle ist ein Browser-Vorschauangebot; ohne sie bleibt das Portal unverändert nutzbar.

## Admin-API

Das optionale Plugin `admin` schützt `/admin/api/v1` mit OIDC (Entra, Keycloak oder ein generischer Anbieter). Es gibt keine lokalen Passwörter und keine Sitzungs-Cookies; Tokens werden ausschließlich im Header `Authorization: Bearer` erwartet und serverseitig mit `jose` geprüft (Algorithmus-Erlaubnisliste, Issuer, Audience, Pflicht-Claims, bei Entra Tenant und Scope). Die Berechtigung folgt einer Rolle oder einer Erlaubnisliste stabiler Benutzer-IDs.

- **Fail closed:** Ohne Identitätsanbieter oder ohne Berechtigungsregel bricht der Start des API-Hosts ab. Unbekannte Pfade und Routen, die andere Plugins unter `/admin/api/` anlegen, sind ebenfalls geschützt. Ist der Anbieter nicht erreichbar, antwortet die API mit 503 statt Zugriff zu gewähren.
- **Demo-Modus:** Mit `CSP_DEMO=true` und ohne `CSP_ADMIN_OIDC_*` gilt das öffentlich bekannte Token `csp-demo-admin`. `CSP_DEMO` darf nie in Produktion gesetzt sein.
- **Ratenbegrenzung:** je Client-IP und je Prozess im Speicher (Standard 120 pro Minute). Bei mehreren API-Replikas zusätzlich am Gateway limitieren; ohne `CSP_TRUST_PROXY=true` teilen sich Clients hinter einem Proxy einen Zähler.
- **Protokollierung:** Tokens und der `Authorization`-Header werden nie protokolliert; Fehler beim Anbieter erscheinen ohne Token-Inhalt als Warnung.
- **Header:** Antworten unter `/admin` sind nicht einbettbar, nicht cachebar und von Suchmaschinen ausgeschlossen.
- **Admin-Oberfläche:** Die SPA unter `/admin` trägt eine eigene strikte CSP (`default-src 'none'`, `script-src 'self'`, `style-src 'self'`, `connect-src` nur `'self'` und die Issuer-Origin, kein `unsafe-inline`, kein `unsafe-eval`, keine externen Hosts). Sie enthält kein Passwortformular; die Anmeldung läuft per Authorization Code Flow mit PKCE beim Identitätsanbieter. Tokens und Anmeldezustand liegen in `sessionStorage` (tab-gebunden, nie `localStorage`); das erhält die Sitzung über ein Neuladen, macht die Tokens aber per XSS lesbar, was die strikte CSP abmildert. Das Demo-Token liegt nur im Arbeitsspeicher. Die Erneuerung läuft über das Refresh-Token (kein iframe). Die SPA bietet ohne gültige Konfiguration keinen Login an. `GET /admin/client-config.json` enthält keine Geheimnisse und keine Berechtigungsregeln. Der Service Worker des öffentlichen Portals fasst `BASE + 'admin'` und `BASE + 'admin/…'` nicht an (kein Cache, kein Offline-Fallback), damit ein Portal auf `basePath: '/'` am selben Origin die Admin-Seiten nicht cacht.
- **Demo-Hinweis:** Im Demo-Modus zeigt die SPA einen dauerhaft sichtbaren Demo-Hinweis; der Demo-Login gehört nie in Produktion.
- **Datenbank (`CSP_ADMIN_DATABASE_URL`):** Die URL wird nur als Runtime-Secret gesetzt (Hosting-Secret-Verwaltung) und erscheint nie in Logs, Fehlermeldungen, `publicConfig` oder im Browser-Bundle. Startfehler sind generisch und tragen weder URL noch Host noch Passwort; `db.health()` liefert nur `ok`. Die Datenbank ist getrennt vom Support-Speicher (`CSP_CHAT_DATABASE_URL`) mit eigenem Benutzer. Im Demo-Modus wird die URL ignoriert.
- **Verschlüsselung:** TLS zur Datenbank über die URL erzwingen, zum Beispiel `?sslmode=verify-full` (Zertifikat und Host prüfen), und den Datenbankport nur aus dem Netz des API-Hosts erreichbar machen.
- **Least Privilege:** Eigener Benutzer ohne Superuser-, `CREATEDB`- und `CREATEROLE`-Rechte, mit einem eigenen Schema und ohne Rechte auf andere Schemas. Der Code legt Schema und Benutzer nicht an; das erledigt ein Administrator vorab (Beispiel mit synthetischen Namen):

```sql
-- Als Datenbank-Administrator, einmalig. Platzhalter-Passwort ersetzen.
CREATE ROLE csp_admin LOGIN PASSWORD 'change-me-placeholder' NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE SCHEMA csp_admin AUTHORIZATION csp_admin;
-- Die Versionstabelle csp_admin_migrations und alle Modul-Tabellen landen im ersten Schema des search_path.
ALTER ROLE csp_admin SET search_path = csp_admin;
-- Kein Zugriff auf andere Schemas, insbesondere nicht auf den Support-Speicher.
REVOKE ALL ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON DATABASE portal FROM PUBLIC;
GRANT CONNECT ON DATABASE portal TO csp_admin;
```

```sh
# Runtime-Secret, nie einchecken oder protokollieren (synthetisches Beispiel).
CSP_ADMIN_DATABASE_URL=postgres://csp_admin:change-me-placeholder@db.example.invalid:5432/portal?sslmode=verify-full
```

### Datenschutz der Chat-Aufzeichnung

Das optionale Modul `admin-chats` ([Admin-Plugin](admin.md#modul-chats)) speichert KI-Chats. **Chat-Inhalt ist personenbezogene Daten**: Besucher können in freien Texten Namen, Kontaktdaten oder Vorfallsdetails nennen. Betreiber müssen vor dem Einsatz Rechtsgrundlage, Hinweis an die Besucher und Aufbewahrung prüfen; diese Seite beschreibt nur das technische Verhalten.

- **Zweck:** Betriebsüberwachung der KI-Antworten (Fehler, Abbrüche), Qualitätskontrolle und Nutzungszählung. Nicht gedacht für Profiling einzelner Personen.
- **Was gespeichert wird:** je Anfrage ein Ereignis (Zeitpunkt, Ergebnis `ok`, `error` oder `aborted`, Dauer, Anbieter, Absender-Rolle `on-duty` oder `service-team`, IDs der verwendeten Quellen) und bei gespeicherten Inhalten die Nutzerfrage und die Antwort (höchstens 16000 Zeichen). Die Unterhaltungs-ID ist ein vom Browser im Arbeitsspeicher erzeugter Zufallswert.
- **Was nie gespeichert wird:** IP-Adresse, User-Agent, Header, Cookies, Identität oder Name der Besucher, Identität des lesenden Administrators und bei abgebrochenen oder fehlgeschlagenen Anfragen eine Teilantwort. Beobachter-Ereignisse tragen keine dieser Angaben, die Tabellen haben keine entsprechenden Spalten. Abgewiesene Anfragen (400, 409, 429) werden nicht aufgezeichnet.
- **Aufbewahrung:** `CSP_ADMIN_CHATS_RETENTION_DAYS`, Standard **30 Tage**, zulässig 1 bis 365; es gibt kein „unbegrenzt“. Nachrichten und Ereignisse werden nach ihrem eigenen Zeitstempel gelöscht, Unterhaltungen nach `last_activity_at`. Die Bereinigung läuft nach der Migration und danach stündlich.
- **Datenminimierung:** `CSP_ADMIN_CHATS_STORE_CONTENT=false` speichert keinen Text, weder in der Datenbank noch in Logs oder Echtzeit-Nutzlasten. Zähler, Fehlerrate und Stundenreihe bleiben erhalten, die Textsuche liefert eine leere Liste. Der Standard ist `true`, weil das Portal Inhalte für Suche und Detailansicht braucht; wer nur zählen will, setzt `false`.
- **Demo:** Im Demo-Modus wird der Text von Live-Anfragen nie gespeichert, weil das Demo-Token öffentlich bekannt ist. Sichtbar ist nur der synthetische Seed.
- **Löschkonzept:** automatisch durch die Bereinigung. Eine manuelle Löschung (zum Beispiel auf Anfrage einer betroffenen Person) erfolgt in dieser Version per SQL auf `admin_chats_*` durch den Datenbankbetrieb (`DELETE FROM admin_chats_conversations WHERE id = …` löscht Nachrichten und Ereignisse mit). Es gibt keine Lösch- oder Export-API und keine personenbezogene Zuordnung, die ein Auffinden nach Person erlauben würde; gefunden wird nur über Textsuche (`?q=`) im Admin-Zugriff.
- **Inhalt ist nicht vertrauenswürdig:** Nachrichtentext wird nur als JSON-Daten geliefert, nie vom Server als HTML interpretiert. Eine Oberfläche muss ihn als reinen Text darstellen; ein Modell, das den Text später liest, muss ihn als Daten und nicht als Anweisung behandeln (Prompt-Injection). Die Unterhaltungs-ID ist untrusted Eingabe und nur ein Gruppierungsschlüssel.
- **Datenbankrechte:** wie für die Admin-Datenbank (eigener Benutzer, eigenes Schema, TLS, siehe oben); die Tabellen `admin_chats_*` entstehen in diesem Schema. Backups enthalten die Chat-Daten bis zu ihrem eigenen Ablauf; Aufbewahrung der Backups bei der Löschfrist berücksichtigen.
- **Schreibzugriff:** Nur der Chat-Prozess schreibt (über die Warteschlange); die API des Moduls ist rein lesend (nur `GET`).

### Datenschutz der Ticket-Erfassung

Das optionale Modul `admin-tickets` ([Admin-Plugin](admin.md#modul-tickets)) speichert Tickets aus den angebundenen Quellen. **Ticket-Titel können personenbezogene Daten tragen** (Namen, Kontaktdaten oder Vorfallsdetails, die ein Absender in den Titel schreibt, zum Beispiel in einem SIGNL4-Alarm). Betreiber müssen vor dem Einsatz Rechtsgrundlage und Aufbewahrung prüfen; diese Seite beschreibt nur das technische Verhalten.

- **Zweck:** Zählung und Verlauf der Tickets je Quelle für die Betriebsübersicht. Nicht gedacht für Profiling einzelner Personen.
- **Was gespeichert wird:** je Ticket Quelle, stabile ID in der Quelle, Zeitpunkt der Entstehung und der ersten Sicht, Titel (höchstens 200 Zeichen), optional Severity, Statustext und ein `http(s)`-Link. Die Werte stammen vom Provider und sind unvertrauenswürdige Eingaben: sie werden geprüft (siehe [Validierung der Ereignisse](admin.md#validierung-der-ereignisse)), als reine Daten gespeichert und in der Oberfläche ausschließlich als Text dargestellt; ein Link erscheint nur für `http:` und `https:` ohne Zugangsdaten.
- **Was nie gespeichert wird:** Beschreibungstexte der Tickets oder Alerts, Personen, Kontaktdaten, IP-Adresse, User-Agent, Header, Cookies und die Identität des lesenden Administrators. Die Tabelle hat keine entsprechenden Spalten.
- **Aufbewahrung:** `CSP_ADMIN_TICKETS_RETENTION_DAYS`, Standard **30 Tage**, zulässig 1 bis 365; es gibt kein „unbegrenzt“. Gelöscht wird nach `created_at`, unabhängig von der Quelle, beim Start und danach stündlich. Ein Ereignis, das älter ist als die Aufbewahrung, wird nicht gespeichert.
- **Löschkonzept:** automatisch durch die Bereinigung. Eine manuelle Löschung (zum Beispiel auf Anfrage einer betroffenen Person) erfolgt in dieser Version per SQL auf `admin_tickets_events` durch den Datenbankbetrieb (`DELETE FROM admin_tickets_events WHERE …`). Es gibt keine Lösch- oder Export-API und keine personenbezogene Zuordnung, die ein Auffinden nach Person erlauben würde.
- **SIGNL4 nur lesend:** Der SIGNL4-Provider nutzt die vorhandene Leseabfrage des Plugins (gleicher Zugang, gleicher Cache), bestätigt oder ändert keine Alerts und speichert die Alert-Beschreibung nicht.
- **Datenbankrechte:** wie für die Admin-Datenbank (eigener Benutzer, eigenes Schema, TLS, siehe oben); die Tabelle `admin_tickets_events` entsteht in diesem Schema. Backups enthalten die Daten bis zu ihrem eigenen Ablauf; Aufbewahrung der Backups bei der Löschfrist berücksichtigen.
- **Zugriff:** Die API des Moduls ist rein lesend (nur `GET`) und liegt hinter dem Admin-Wächter; schreibend wirkt nur der Poller im API-Prozess.

### Datenschutz der Themenklassifikation

Das optionale Modul `admin-topics` ([Modul Topics](admin.md#modul-topics)) sendet **Chat-Inhalt, also personenbezogene Daten, an ein externes Sprachmodell**, um Gespräche Themen zuzuordnen. Betreiber müssen vor dem Aktivieren Rechtsgrundlage, Auftragsverarbeitung beim Modellanbieter und Hinweis an die Besucher prüfen; diese Seite beschreibt nur das technische Verhalten. Ohne `CSP_ADMIN_TOPICS_DAILY_TOKEN_BUDGET` läuft die Klassifikation im Betrieb nicht (`not_configured`), sie ist also eine bewusste Entscheidung des Betreibers.

- **Datenfluss:** Der Lauf liest über die Lese-Schnittstelle von `admin-chats` ([Modul Chats](admin.md#lese-schnittstelle-chats)) abgeschlossene Gespräche (letzte Aktivität mindestens 5 Minuten her, gestartet in den letzten 48 Stunden) und sendet sie mit `ChatEngine.complete` an den **Provider des Chat-Plugins** (`CSP_CHAT_PROVIDER`: OpenAI, Azure OpenAI oder Ollama), über denselben Transport wie der Chat, also auch über den konfigurierten Proxy (`CSP_CHAT_PROXY_URL`). Bei OpenAI und Azure ist `store: false` gesetzt, der Anbieter soll die Anfrage also nicht für spätere Abrufe speichern. Gesendet werden nur Nutzernachrichten, nie Assistentenantworten, Support-Gespräche, Identitäten, IP-Adressen oder Header.
- **Maskierung vor dem Senden:** E-Mail-Adressen, IBANs (mit und ohne Leerzeichen), Telefonnummern (international mit `+` oder `00`, national ab 7 Ziffern, mit Leerzeichen, Bindestrichen, Klammern oder Schrägstrichen), kartenähnliche Ziffernfolgen (13 bis 19 Ziffern) und IPv4-Adressen werden durch Platzhalter (`[email]`, `[iban]`, `[phone]`, `[card]`, `[ip]`) ersetzt. **Grenzen:** Namen, Postanschriften, Kundennummern, IPv6-Adressen und alles Weitere im Freitext werden **nicht** erkannt und bleiben im gesendeten Text. Die Maskierung ist eine Risikominderung, keine Anonymisierung.
- **Kürzung:** erst maskieren, dann kürzen: jede Nachricht auf 300 Zeichen, höchstens 5 Nachrichten und 1000 Zeichen je Gespräch.
- **Lokales Modell:** Mit `CSP_CHAT_PROVIDER=ollama` bleiben die Texte im eigenen Netz. Das ist die datensparsamste Option, wenn kein Auftragsverarbeiter eingesetzt werden soll.
- **Keine Tools, Prompt-Injection:** `ChatEngine.complete` kennt keine Tools; das Modell kann nichts aufrufen oder lesen. Der Gesprächstext steht nur im JSON-Datenteil einer `user`-Nachricht, die Anweisung nennt ihn Daten. Die Ausgabe wird als Text mit Zod streng geprüft (nur ein JSON-Objekt, höchstens ein Codeblock, keine zusätzlichen Schlüssel); neue Themen müssen enge Zeichenregeln erfüllen (keine Zeilenumbrüche, URLs, `@`, Markup) und sind auf 5 je Lauf und 50 insgesamt begrenzt. Eine Ausgabe, die das verletzt, ergibt „unklassifiziert“ und nie ein erfundenes Thema. Die Angriffsfläche bleibt damit auf ein falsches, aber regelkonformes Thema begrenzt.
- **Was gespeichert wird:** Themen (Name), je Gespräch die ID, die Zeitstempel und die Themenzuordnung sowie der geschätzte Tokenverbrauch je Tag. Kein Nachrichtentext, keine Identität, keine IP-Adresse.
- **Aufbewahrung:** folgt `admin-chats` (`CSP_ADMIN_CHATS_RETENTION_DAYS`, Standard 30 Tage): Zuordnungen werden stündlich nach `last_activity_at` gelöscht, danach Themen ohne Zuordnung und Verbrauchszeilen älter als 35 Tage.
- **Löschkonzept:** automatisch durch die Bereinigung. Eine manuelle Löschung erfolgt per SQL durch den Datenbankbetrieb: `DELETE FROM admin_topics_assignments WHERE conversation_id = …`, zusätzlich zur Löschung in `admin_chats_*` (es gibt keinen Fremdschlüssel). Beim Modellanbieter gelten dessen Aufbewahrungsregeln.
- **Keine Inhalte in Logs, Antworten und Echtzeit-Nutzlasten:** Fehler werden als `warn` ohne Inhalt, Schlüssel oder Providertext protokolliert; `ChatEngine.complete` wirft nur einen generischen Fehler. Die Antworten von `trending` und `status` und das Ereignis auf dem Thema `topics` enthalten nur Themennamen, Zähler und Zustände.
- **Kosten und Ausfall:** Das Tagesbudget (geschätzte Token) und der Circuit Breaker begrenzen Kosten und Fehlerfolgen; mehrere API-Replikate führen den Lauf unabhängig aus (mögliche Doppelkosten).
- **Demo:** Im Demo-Modus laufen eine synthetische Quelle und ein Fake-Modell ohne Netzwerkzugriff; Live-Chats werden nicht klassifiziert.

### Echtzeit (`/admin/ws`)

Das optionale Plugin `admin-realtime` stellt den WebSocket `/admin/ws` bereit ([Echtzeit-Updates](admin.md#echtzeit-updates-adminws)). Es gibt keinen anonymen Zugriff und kein Fail-open:

- **Origin-Prüfung:** Vor dem Upgrade wird `Origin` exakt gegen den eigenen Origin und `CSP_ADMIN_WS_ALLOWED_ORIGINS` geprüft. Fehlt der Header oder passt er nicht, folgt HTTP 403 ohne Begründung.
- **Token nur in der ersten Nachricht:** nie in der URL, nie in `Sec-WebSocket-Protocol`, nie in Logs. Geprüft wird mit derselben Logik wie die REST-API (OIDC, Erlaubnisliste oder Rolle). Ein Token in der URL wird ignoriert.
- **Keine Begründung bei Ablehnung:** Der Server schließt nur mit Close-Code und leerem Reason; ein unerreichbarer Identitätsanbieter ergibt 4503, nie einen Zugriff.
- **Themen:** Standard ist Verweigern; nicht registrierte Themen und fehlgeschlagene Berechtigungsprüfungen sind nicht unterscheidbar (`forbidden`).
- **Grenzen:** Nachrichtengröße, Anzahl der Verbindungen (gesamt und je Identität), Abonnements je Verbindung, Sendepuffer (Backpressure), Auth- und Leerlauf-Timeout und Heartbeat sind begrenzt und konfigurierbar; ungültige Konfiguration bricht den Start ab.
- **Berechtigung bis zum Token-Ablauf:** Sie wird beim Verbindungsaufbau und je Thema beim Abonnieren entschieden und nicht neu bewertet; die Verbindung endet spätestens zum Ablauf des Tokens (Close 4001). Eine entzogene Rolle wirkt erst bei der nächsten Verbindung.
- **Protokollierung:** Tokens und Ereignis-Nutzlasten erscheinen nie in Logs; verworfene Ereignisse werden nur mit Thema und Grund gemeldet.

Konfiguration, Anbieter-Einrichtung, Datenbank und Modulvertrag: [Admin-Plugin](admin.md).

## Speicherung und Betriebsgrenzen

Live-Caches und Chat-Limits liegen im Speicher des API-Prozesses. Ohne Support-Plugin und ohne das optionale Modul `admin-chats` (siehe [Datenschutz der Chat-Aufzeichnung](#datenschutz-der-chat-aufzeichnung); `admin-topics` speichert nur Themenzuordnungen, siehe [Datenschutz der Themenklassifikation](#datenschutz-der-themenklassifikation)) speichert das Portal Gesprächsverläufe weder in einer Datenbank noch im Browser-Storage. Das Frontend hält den aktuellen Verlauf im Arbeitsspeicher und speichert lediglich die Designpräferenz unter `csp-theme`. Statische PWA-Inhalte/Assets werden gecacht; API-/Chat-Antworten nicht.

TLS am Host/Reverse-Proxy bereitstellen. `CSP_TRUST_PROXY` bleibt standardmäßig aus; nur für einen vertrauenswürdigen Proxy einschalten. Chat besitzt IP- und Parallelitätslimits je Prozess. Bei mehreren API-Replikas ist zusätzlich eine gemeinsame Limitierung am Gateway erforderlich. Der API-Body ist auf 64 KiB begrenzt; Providerabfragen und Streams besitzen Zeitlimits.

Weiter: [Konfiguration](configuration.md), [API](api.md), [Betrieb](operations.md).

## Gespeicherte Teams-Gespräche

Das optionale Teams-Plugin verlangt verifizierte Entra-API-Tokens und trennt Gespräche anhand Tenant-/Nutzer-ID. PostgreSQL speichert Verlauf und Übernahme, standardmäßig 30 Tage ohne Aktivität. MSAL-Anmeldeinformationen liegen im Session-Storage; die PWA speichert API-Inhalte nicht. Teams erhält eine eigene Verlaufskopie; deren Aufbewahrung ist unabhängig. Supportrechte werden über Graph bei jeder Aktion geprüft. RSC gilt teamweit, die Verarbeitung wird auf den konfigurierten Channel begrenzt. Vollständiger Datenfluss und Grenzen: [Teams-Support](teams-support.md).

## Gespeicherte Slack-Gespräche

Slack nutzt dieselbe Entra-Eigentümerprüfung und PostgreSQL-Aufbewahrung wie Teams. Supportrechte erfordern explizit erlaubte Slack-Nutzer-IDs, aktuelle Channel-Mitgliedschaft und einen aktiven menschlichen Nutzer des konfigurierten Workspaces. Slack-Request-Signaturen schützen beide Callback-Routen; App-, Workspace-, Channel- und Thread-Zuordnung werden geprüft. Die Allowlist wird nicht aus Namen oder E-Mail-Adressen abgeleitet. Slack-Scope-Rechte und Slack-Verlaufskopien sind weiter als der lokale Gesprächsbestand; den Bot nur in geeignete Channels einladen. [Datenfluss und Installation](slack-support.md).

## Telegram-Support

Telegram verwendet die gemeinsame Gesprächs-Eigentümerprüfung mit Entra oder signierten anonymen Besuchersitzungen. Webhooks erfordern das konfigurierte Secret im Header; fehlende oder falsche Secrets werden vor Body-Verarbeitung abgewiesen. Telegram-Supportrechte erfordern numerische Nutzer-IDs aus einer expliziten Allowlist und aktuelle Gruppenmitgliedschaft; Bot-, weitergeleitete und anonyme Gruppen-Nachrichten werden ignoriert. Button-Aktionen müssen zur gespeicherten Bot-Karte und zum Gesprächs-Thema passen. Eine dedizierte private Forum-Gruppe begrenzt die Leserschaft, der Bot benötigt Administratorrechte zum Verwalten von Themen. Telegram-Verlaufskopien werden nicht durch die PostgreSQL-Aufbewahrung entfernt. Bot-Tokens stehen technisch im Telegram-API-URL: Fehler werden ohne diesen URL neu erzeugt; Reverse-Proxy-/HTTP-Tracing darf Secrets ebenfalls nicht protokollieren. [Einrichtung und Grenzen](telegram-support.md).

Alle Portal-Builds signalisieren Suchmaschinen `noindex, nofollow` und `Disallow: /`. Diese freiwillig beachteten Regeln schützen keine Inhalte vor Zugriff und garantieren kein Deindexieren. Root-Hosting und Header: [Deployment](deployment.md#suchmaschinensteuerung).

## Optionale lokale FAQ-Redaktion

Die [FAQ-CMS-Referenz](content.md#optionale-lokale-faq-redaktion-mit-payload) läuft lokal auf der Loopback-Adresse. Nach dem Bootstrap verwaltet der CMS-Admin Konten und Rollen. Nur berechtigte Konten dürfen FAQ schreiben und ihre Entwürfe oder Versionen lesen. Pro Portal begrenzen eine eigene private PostgreSQL-Datenbank und eine eigene Runtime-Rolle den Datenzugriff. Eine separate Rolle führt die expliziten Migrationen aus. Vor der ersten Migration bestätigt der Betrieb echte Anmeldeversuche in beide Richtungen. Dabei berücksichtigt er die standardmäßige `PUBLIC CONNECT`-Freigabe auf bestehenden Nachbardatenbanken. Konto- und Versionsdaten bleiben in PostgreSQL. Die Zugangsdaten bleiben in Runtime-Secrets. Ein dedizierter Browser-Host unter `faq-<portal>.localhost` hält das hostgebundene Sitzungscookie von anderen lokalen Diensten fern. Der Host bleibt auf allen Ports ausschließlich diesem CMS vorbehalten. Schreibende Browseraufrufe sind auf die exakte CMS-Origin einschließlich Port begrenzt. Nach dem expliziten Export, Frontend-Build und API-Neustart sind die exportierten FAQ öffentlich und stehen dem Chat und den aktivierten MCP-Werkzeugen zur Verfügung.
