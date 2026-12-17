# Chat bedienen und persönlichen Support anfragen

Das Chat-Plugin stellt dieselbe Eingabe und denselben Verlauf für den KI-Chat und für Gespräche mit einem Support-Transport bereit. Acme bleibt eine offene Webseite mit anonymer Gesprächssitzung.

## Gestaltung

Beide Chat-Modi verwenden einen kompakten Kopf mit dem Titel „Service-Chat“, dem Gesprächsstatus und einem dauerhaften Hinweis zum Kontaktweg oder zur Weitergabe. Im KI-Chat schreiben Besucher dem digitalen Assistenten und erhalten automatische Antworten. Für persönlichen Kontakt rufen sie direkt die Hotline an. Eigene Nachrichten stehen rechts auf einer abgesetzten Fläche; Assistent und Support antworten links mit sichtbarem Absender. Übernommene Support-Antworten haben zusätzlich eine farbige Seitenmarkierung. Statusänderungen bleiben als Text erkennbar.

Eingabe, Senden, Tastenkürzel und optionale Spracheingabe bilden ein einziges abgerundetes Feld mit einem Rahmen und der Kartenfläche des Designs. Das Textfeld darin hat weder eigenen Rahmen noch eigene Fläche; den Fokus zeigt das ganze Feld. Im Ruhezustand ist das Feld einzeilig und niedrig: Textfeld, Mikrofon (bei aktiver Spracheingabe) und der runde **Senden**-Button mit Pfeil-Symbol stehen in einer Zeile. Bei mehrzeiligem Text wächst das Textfeld bis 180 px, die Buttons bleiben unten rechts. Der Senden-Button hat keinen sichtbaren Text; sein zugänglicher Name lautet im Service-Chat „Senden“ und im KI-Chat „Frage senden“. Der Hinweis zur Texterkennung steht dezent darunter, innerhalb des Feldes. Alle Eingabebuttons bleiben in einer Zeile; Mikrofon, Aufnahme stoppen, Abbrechen und Senden verwenden zugänglich beschriftete Symbole mit 44 × 44 px Touchfläche. Persönlicher Support und „Problem gelöst“ bleiben als separate Aktionen erreichbar. Die Gestaltung folgt den Kundenfarben und unterstützt helle sowie dunkle Darstellung und schmale Bildschirme.

## MCP Apps

Sind im Profil [MCP-Server](chat-mcp-apps.md) freigegeben, zeigt der Chat unter einer Antwort eine Zeile je Tool-Aufruf („… abgefragt“) und gegebenenfalls eine interaktive Ansicht des Tools. Die Ansicht läuft abgeschottet in einem iframe mit dem Titel „Interaktive Ansicht: …“, ist 80–560 px hoch und folgt dem hellen oder dunklen Portal-Design über Variablen. Ist sie nicht erreichbar, erscheint ein Hinweis; die Textantwort bleibt davon unberührt. Das gilt nur für den KI-Chat, nicht für den Support-Chat.

## Aufzeichnung durch Admin-Chats

Ist das optionale Plugin `@kieksme/csp-plugin-admin-chats` zusammen mit `admin` installiert, zeichnet es jeden KI-Chat auf, der die Verarbeitung erreicht ([Modul Chats](admin.md#modul-chats)). Die Chat-Oberfläche erzeugt dafür beim Start eines Chats eine zufällige `conversationId` (UUID) im Arbeitsspeicher, sendet sie in jedem `POST /api/v1/chat` und erneuert sie bei **Neuen Chat starten**; sie wird nie im Browser gespeichert und enthält keine Identität. Ohne ID (zum Beispiel bei direkter API-Nutzung) ist jede Anfrage eine eigene Unterhaltung. Aufbewahrung, gespeicherte Daten und Löschkonzept: [Sicherheit und Daten](security.md#datenschutz-der-chat-aufzeichnung).

## Eingabe und Verlauf

`Enter` sendet über denselben Ablauf wie der Senden-Button. Der Hinweis ist nur für Hilfstechnik vorhanden: Er ist visuell versteckt, nimmt keinen Platz ein und ist als Eingabebeschreibung (`aria-describedby`) mit dem Textfeld verbunden. `Shift+Enter` fügt einen Zeilenumbruch ein; der Hinweis lautet „Enter zum Senden, Shift+Enter für neue Zeile“. Leere Eingaben, wiederholte Tastendrücke, IME-Komposition und bereits laufende Sendevorgänge lösen keine weitere Nachricht aus.

Der Verlauf ist per Tab-Taste erreichbar und lässt sich mit den Pfeiltasten scrollen. Der Verlauf ist maximal 400 px beziehungsweise 45 Prozent der dynamischen Bildschirmhöhe hoch. Das Eingabefeld bleibt außerhalb des scrollbaren Verlaufs und ist auf 180 px begrenzt. Am Ende folgt der Verlauf neuen Nachrichten und gestreamten Antworten weich (animiertes Scrollen). Wer mehr als 80 px hochscrollt, behält seine Leseposition; **Neue Nachrichten ↓** scrollt weich wieder ans Ende. Eigene gesendete Nachrichten führen ebenfalls weich ans Ende. Ein Konversationswechsel, der erste Aufbau (auch beim Wiederherstellen eines Chats) und eine Größenänderung des Verlaufs positionieren dagegen sofort am Ende. Scrollt die Leserin oder der Leser während der Animation selbst, bricht sie ab. Bei reduzierter Bewegung (`prefers-reduced-motion: reduce`) wird nicht animiert, der Verlauf springt direkt ans Ende.

## Diktieren

Bei einem echten OpenAI-Provider und aktivierter Transkription erscheint ein kompakter Mikrofon-Button mit Tooltip und zugänglichem Namen **Nachricht diktieren**, sofern der Browser Mikrofonzugriff und eine unterstützte MediaRecorder-Aufnahme anbietet. Erst der Klick startet die Mikrofonfreigabe. Aufnahme stoppen lädt die Aufnahme zur Texterkennung über die API an OpenAI; Abbrechen verwirft sie. Nach spätestens 60 Sekunden stoppt die Aufnahme automatisch. Mikrofonspuren werden bei Stop, Abbruch, Gesprächsabschluss und Verlassen der Komponente freigegeben.

Das Transkript ergänzt den aktuellen Entwurf. Es erzeugt weder eine Gesprächsnachricht noch eine KI-Anfrage: Der Benutzer prüft, bearbeitet und sendet selbst. Mikrofon-, Upload- und Providerfehler erhalten den bisherigen Entwurf. Ein Transkript, das den Entwurf über 4000 Zeichen verlängern würde, wird mit einem Hinweis abgelehnt. Es gibt keine Audioantwort und keine dauerhafte Speicherung der Audiodatei im Portal.

- `GET /api/v1/chat/capabilities`: `{ transcription, maxRecordingSeconds: 60, maxAudioBytes: 10485760 }`; keine Schlüssel oder Accountdaten.
- `POST /api/v1/chat/transcriptions`: Binärbody mit passendem `Content-Type` (`audio/webm`, `audio/mp4`, `video/mp4`, `audio/ogg`, `audio/wav`, `audio/mpeg`). Erfolgreiche Antwort `{ text }`. Formatkopf wird geprüft; maximal 10 MiB.
- Mit Support-Transport gilt dieselbe Authentifizierung wie für die Gesprächs-API, einschließlich anonymer Sitzung oder vorhandener Portal-Anmeldung. Ohne Transport gilt das öffentliche Chat-Modell. IP und gegebenenfalls Sitzungsidentität teilen die Transkriptionsquote; Parallelität und Timeout entsprechen den dokumentierten Chat-Limits.
- `401` fehlt/ungültige Anmeldung, `404` Transkription deaktiviert, `400` ungültige Aufnahme, `413` zu groß, `415` nicht unterstützter Content-Type, `422` leerer/zu langer Text, `429` Quote/Parallelität, `503` Providerfehler, `504` Zeitlimit. Audiodaten und Providerfehlermeldungen werden nicht geloggt.

## Persönlichen Support anfragen

Sobald die Support-Sitzung bereit ist, erklärt der Hinweis am Eingabefeld beide Wege. Eine Nachricht geht zunächst an den digitalen Assistenten. Über **Ich möchte mit einer echten Person sprechen** lässt sich persönlicher Support auch bei leerem Eingabefeld anfragen. Die Schaltfläche bleibt im laufenden Bot-Gespräch sichtbar. Der Chatkopf nennt den Kanal, in dem das Team Nachrichten erhält (Slack, Telegram oder Microsoft Teams). In der Support-Demo steht dort, dass das Gespräch simuliert und nichts an das Team weitergeleitet wird.

`POST /api/v1/conversations/:id/request-support` nimmt nur ein leeres JSON-Objekt an und prüft den Gesprächseigentümer. Fehlende Anmeldung führt zu `401`, fremde Gespräche zu `404`, abgeschlossene Gespräche zu `409`. Wiederholte Anfragen im Warte- oder Supportmodus erzeugen keine zweite Anfrage.

Das Gespräch wechselt atomar von `bot` nach `waiting`. Der sichtbare Wartehinweis erklärt, dass die KI pausiert und das Team den Chat noch übernehmen muss. Laufende KI-Ausgabe wird unterbrochen; weitere Besuchernachrichten werden weitergeleitet, ohne neue KI-Generierung. Der Wartezustand und die Anfrage bleiben nach Neuladen und API-Neustart erhalten. Erst eine berechtigte Person kann das Gespräch atomar übernehmen (`support`). Nur ihre Antworten gehen an den Besucher. Rückgabe aktiviert ausdrücklich wieder den Bot; Schließen und **Problem gelöst** bleiben eigenständige Abläufe.

Die gespeicherte Outbox sendet eine hervorgehobene Anfrage samt Übernahme-Button an den zugeordneten Thread bzw. das Telegram-Thema. `supportRequest.notification` ist `pending`, `sent` nach bestätigter Zustellung oder `failed` bei einem Fehler mit weiterlaufender Wiederholung. „Informiert“ bestätigt die Plattformzustellung, nicht das Lesen oder eine Antwortzeit. Sobald eine Supportperson das Gespräch übernimmt, zeigt der Chatkopf ihren Namen mit dem Status „Support“. Nach Übernahme, Rückgabe oder Abschluss wird auch die zusätzliche Benachrichtigung aktualisiert; ihr Übernahme-Button entfällt. Benachrichtigungsbuttons werden nur aus dem gespeicherten Channel und der gespeicherten Karte akzeptiert. Externe Zustellung bleibt bei verlorenen Bestätigungen mindestens einmal; keine Exactly-once-Zusage.

Echte, aktuelle SIGNL4-Schichten liefern die Dienstidentitäten. Die API ordnet sie über `CSP_SUPPORT_DUTY_USER_MAP` den Accounts des aktiven Transports zu. Demo-Schichten registrieren keinen Dienstresolver. Fehlende, veraltete oder nicht zugeordnete Dienstinformationen verwenden `CSP_SUPPORT_FALLBACK_USER_IDS`; ohne gültigen berechtigten Account wird der Channel ohne Erwähnung informiert. Mitgliedschaft und Supportberechtigung werden vor gezielten Erwähnungen erneut geprüft. Acme verwendet André als feste Vertretung; die Beispielperson Lena ist keine reale Bereitschaft.

Slack zeigt Besuchernachrichten als [Rich-Text-Zitat](https://docs.slack.dev/reference/block-kit/blocks/rich-text-block/) unter **Besucher · Name**. Teams zeigt dieselben Inhalte [kursiv](https://learn.microsoft.com/en-us/microsoftteams/platform/bots/how-to/format-your-bot-messages) unter einem Besucher-Label. Besuchertext wird weder als Erwähnung noch als eigenes Markup interpretiert. KI-Antworten in Slack und Teams beginnen mit **🤖**; echte Support-Antworten tragen weiterhin den Namen. Im Portal bleibt die Kennzeichnung als digitaler Assistent sichtbar.

Konfiguration: [Runtime-Optionen](configuration.md#spracheingabe-und-supportanfragen). Einrichtung: [Slack](slack-support.md), [Teams](teams-support.md), [Telegram](telegram-support.md).

Die Aktion „Problem gelöst“ verwendet auch außerhalb der Chat-Karte die Kartenfarben. Dadurch bleibt sie im dunklen Header nach einer Antwort kontrastreich.
