# Inhalte

Das Content-Plugin stellt Prozesse, Ticketlinks und FAQ bereit. `CSP_CONTENT_PATH` zeigt auf eine JSON-Datei relativ zum Arbeitsverzeichnis der Kundeninstanz, in der Vorlage `content.json`.

## Texte kommen aus dem Modul

Das Content-Plugin bringt Standardtexte für Prozesse, Ticketarten und FAQ in `de-Sie`, `de-Du` und `en` mit (`{brand}` = Instanzname, `{hotline}` = Hotline-Beschriftung). Eine Kundeninstanz muss in `content.json` deshalb nur **IDs und nicht übersetzbare Daten** angeben; Texte werden anhand der `id` und der Instanz-Locale (`locale` im Profil, siehe [Mehrsprachigkeit](i18n.md)) aufgelöst:

```json
{
  "processes": [{ "id": "incident" }, { "id": "followup" }],
  "tickets": [
    { "id": "support", "href": "https://tickets.example.invalid/support" },
    { "id": "service", "href": "https://tickets.example.invalid/service" }
  ],
  "faq": [{ "id": "urgent" }, { "id": "ticket" }, { "id": "status" }]
}
```

Mitgelieferte IDs: Prozesse `incident`, `followup`; Tickets `support`, `service`; FAQ `urgent`, `ticket`, `status`. Eine unbekannte ID ohne eigenen Text lässt den Server beim Start fehlschlagen. Eigene Texte (`title`, `text`, `description`, `template`, `category`, `question`, `answer`) bleiben als Override möglich, sind dann aber einsprachig und gelten für alle Locales.

## Dateiformat (mit eigenen Texten)

```json
{
  "processes": [
    {
      "id": "incident",
      "title": "Störung melden",
      "text": "Bei einer dringenden Störung **Hotline anrufen**.",
      "href": "https://support.example.invalid/process"
    }
  ],
  "tickets": [
    {
      "title": "Support-Ticket",
      "description": "Für nicht dringende Anfragen.",
      "href": "https://support.example.invalid/tickets/new",
      "template": "Betroffener Dienst:\nAuswirkung:\nBeginn:\n"
    }
  ],
  "faq": [
    {
      "id": "availability",
      "category": "Kontakt",
      "question": "Wie erreiche ich das Team?",
      "answer": "Nutzen Sie die im Portal angegebene Hotline."
    }
  ]
}
```

| Bereich     | Pflichtfelder | Optionale Felder                         |
| ----------- | ------------- | ---------------------------------------- |
| `processes` | `id`          | `title`, `text`, `href`                  |
| `tickets`   | `href`        | `id`, `title`, `description`, `template` |
| `faq`       | `id`          | `category`, `question`, `answer`         |

Fehlende Textfelder werden aus dem Katalog der `id` ergänzt; Tickets ohne `id` brauchen `title` und `description`.

Fehlende Bereiche werden zu leeren Arrays. Vorhandene Einträge müssen das SDK-Schema erfüllen. Prozess- und Ticketlinks benötigen absolute HTTP(S)-URLs ohne Zugangsdaten. Stabile, eindeutige IDs verwenden, damit Quellen und UI-Elemente unterscheidbar bleiben.

## Darstellung und Chat

Prozesstexte und FAQ-Antworten unterstützen Markdown; eingebettetes HTML wird nicht ausgeführt. Ticketvorlagen bleiben einfacher Text und können kopiert werden. Links führen ins externe Ticketsystem; das Portal legt selbst keine Tickets an.

Das Server-Plugin stellt Quellen mit IDs `process:<id>`, `faq:<id>` und `ticket:<index>` bereit. Der Chat kombiniert diese mit den Wissensquellen anderer installierter Plugins. Seine Antworten sind keine Bestätigung einer ausgeführten Aktion.

## Änderungen veröffentlichen

JSON bearbeiten und Frontend neu bauen: Der Build validiert die Datei und bettet die Inhalte in die öffentliche Konfiguration ein. Die API lädt dieselbe Datei beim Start; deshalb deren Kopie im API-Deployment aktualisieren und den Prozess neu starten. Frontend und API sollten denselben Inhaltsstand verwenden.

Inhalte sind öffentlich und können an den konfigurierten KI-Provider übermittelt werden. Interne Zugangsdaten oder vertrauliche Anweisungen gehören nicht in diese Datei.

Weiter: [Konfiguration](configuration.md), [Deployment](deployment.md), [Sicherheit und Daten](security.md).

## Optionale lokale FAQ-Redaktion mit Payload

Die [FAQ-CMS-Referenz](https://github.com/kieksme/csp/tree/main/examples/faq-cms) enthält einen Quickstart für PostgreSQL 17 auf Loopback und einen Testablauf mit zwei frischen Datenbanken. Das CMS wird separat per `npm ci` installiert und benötigt Node `^22.23.5 || ^24.22.3 || >=26.13.1`. Es speichert die Inhalte eines Portals in einer eigenen privaten PostgreSQL-Datenbank. Bei einer bereitgestellten Instanz richtet der Betrieb die Datenbank ein, bestätigt die Verbindungstrennung zu benachbarten Datenbanken in beiden Richtungen und führt die versionierten Payload-Migrationen ausdrücklich aus. Nach dem lokalen Bootstrap legt der CMS-Admin Redaktionskonten an. Redakteure pflegen Frage, Markdown-Antwort, Kategorie und Reihenfolge, speichern Entwürfe, veröffentlichen Beiträge oder ziehen sie zurück.

Der Container-Quickstart setzt eine lokale Docker Engine ab 28.0.0 mit standardmäßiger Portisolierung voraus. Bei unklarer Loopback-Isolation verwende den nativen PostgreSQL-Start aus dem Quickstart.

`npm run export:faq -- /pfad/zur/content.json` im CMS-Verzeichnis ersetzt den gesamten FAQ-Bereich der bestehenden Datei atomar. Der Export übernimmt die zuletzt veröffentlichte Fassung je Eintrag, sortiert nach redaktioneller Reihenfolge. Die übrigen Inhalte der Datei bleiben erhalten, einschließlich der ursprünglichen JSON-Darstellung von Zahlen. Gleichzeitige Exporte auf dasselbe Ziel sind gesperrt. Erkennt der Export eine zwischenzeitliche Dateiänderung, bricht er ab und lässt die aktuelle Datei stehen. Nach Frontend-Build und API-Neustart verwenden das Portal, die Chat-Wissensquellen und die aktivierten MCP-Werkzeuge dieselben öffentlichen FAQ. Entwürfe, Versionen und Konten bleiben in der privaten CMS-Datenbank. Zugangsdaten liegen als Runtime-Secrets vor. Die direkte Pflege der JSON-Datei bleibt möglich.
