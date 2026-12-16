# FAQ-Pflege mit Payload CMS

Die lokale Referenz verwaltet die FAQ eines Portals in einer eigenen SQLite-Datei. Payload, Payload Next und der SQLite-Adapter sind auf 3.96.0 gepinnt, Next.js auf 16.5.1. Verwende Node `^22.23.5 || ^24.22.3 || >=26.13.1` für das CMS. Die CSP-Voraussetzungen stehen in der [Projekt-README](../../README.md).

## Lokal starten

Im CSP-Checkout zuerst mit `pnpm install --frozen-lockfile` und `pnpm build` die CSP-Pakete bauen. Anschließend aus dem Repository-Root:

```sh
cd examples/faq-cms
npm ci
mkdir -p .data
export FAQ_CMS_DATABASE_URL=file:./.data/demo.sqlite
export PAYLOAD_SECRET="$(openssl rand -hex 32)"
npm run dev -- --port 5350
```

Öffne [das lokale Admin-Panel](http://127.0.0.1:5350/admin). Lege beim ersten Aufruf mit leerer Datenbank das Admin-Konto an. Unter **Users** legt der Admin ein Konto mit Rolle `editor` an. Das Redaktionskonto kann FAQ und ihre Versionen lesen, Entwürfe speichern, Beiträge veröffentlichen und zurückziehen. `viewer` hat keinen FAQ-Zugriff. Die Rollen und Konten verwaltet der Admin. Halte den Server an die lokale Adresse gebunden und bewahre SQLite-Datei, Konten und Secret lokal auf. Verwende bei einem Neustart für diese Datenbank dasselbe Secret.

## Export ausprobieren

1. Melde dich als Redakteur an. Lege in **FAQ** „Testfrage B“ mit Position 20 und „Testfrage A“ mit Position 10 an. Wähle jeweils die Kategorie „Test“, schreibe etwa `**Beispielantwort**` und veröffentliche beide. Speichere „Testfrage C“ als Entwurf.
2. Führe in einer zweiten Shell aus `examples/faq-cms` mit denselben Umgebungswerten den Export aus:

   ```sh
   faq_demo_dir="$(mktemp -d)"
   cp ../../apps/demo/content.json "$faq_demo_dir/content.json"
   npm run export:faq -- "$faq_demo_dir/content.json"
   cat "$faq_demo_dir/content.json"
   ```

3. Der Export enthält A vor B und lässt C aus. Speichere eine neue Antwort zu A zunächst als Entwurf und exportiere erneut. Die alte Antwort bleibt sichtbar. Veröffentliche die Änderung und exportiere erneut. Die Antwort ändert sich bei gleicher ID. Ziehe B zurück und exportiere erneut. Der Eintrag verschwindet. Nach Rückzug von A ergibt der Export `"faq": []`.

Der Export ersetzt den gesamten FAQ-Bereich einer bestehenden regulären Datei. Er übernimmt die zuletzt veröffentlichte Fassung in der Reihenfolge der Positionswerte und nutzt bei Gleichstand die stabile Export-ID. Prozesse, Tickets und weitere JSON-Daten bleiben inhaltlich erhalten. Bei einem Fehler bleibt die bestehende Datei verfügbar.

Für die Übernahme im Demo-Portal aus dem Repository-Root die Kopie als `CSP_CONTENT_PATH` beim Build und API-Start angeben:

```sh
CSP_CONTENT_PATH="$faq_demo_dir/content.json" pnpm --filter csp-demo build
CSP_CONTENT_PATH="$faq_demo_dir/content.json" pnpm --filter csp-demo start:api
```

Für ein Kundenportal die exportierte Datei als bestehende `contentFile` verwenden, das Frontend neu bauen und ausliefern sowie die API neu starten. Die FAQ sind anschließend öffentlich im Portal, für die Chat-Wissensquellen sowie über die aktivierten MCP-Werkzeuge verfügbar. Entwürfe, Versionsdaten, Konten und das Secret bleiben im lokalen CMS.

## Lokal prüfen

Nach `npm ci` und dem CSP-Build aus `examples/faq-cms` `npm test` ausführen. Die Tests verwenden ausschließlich synthetische Daten und temporäre SQLite- und Inhaltsdateien. Sie prüfen Zugriffsrechte, Statuswechsel, Pagination, Sortierung sowie den Dateierhalt bei Fehlern.

Um auch die CSP-Verbraucher gegen die exportierte Kopie aus Schritt 2 zu prüfen, aus dem Repository-Root `CSP_TEST_FAQ_EXPORT="$faq_demo_dir/content.json" pnpm test tests/mcp.test.ts` ausführen. Dafür muss die Kopie aus einer frischen SQLite-Datei die oben angegebenen Testfragen in der angegebenen Anlagereihenfolge und mit exakt `**Beispielantwort**` enthalten.
