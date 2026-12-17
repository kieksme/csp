# FAQ-Pflege mit Payload CMS

Die lokale Referenz verwaltet die FAQ eines Portals in einer eigenen PostgreSQL-Datenbank. Payload, Payload Next und der PostgreSQL-Adapter sind auf 3.96.0 gepinnt, Next.js auf 16.5.1. Verwende Node `^22.23.5 || ^24.22.3 || >=26.13.1` für das CMS. Die CSP-Voraussetzungen stehen in der [Projekt-README](../../README.md).

## PostgreSQL vorbereiten

Für die lokale Abnahme eine isolierte PostgreSQL-17-Testinstanz mit synthetischen Daten verwenden. Für eine vorhandene Instanz müssen Host, Datenbankname, Rollen und Berechtigungen vor der Migration durch den Betrieb bestätigt sein. Auf der privaten DataHub-PostgreSQL-Instanz bekommt jedes Portal eine eigene Datenbank. Die DataHub-Datenbank und ihre Zugangsdaten sind getrennt. [DataHub-Betriebsdokumentation](https://github.com/kieksme/kieks.me.datahub/blob/main/docs/deployment/coolify.md).

Der Datenbankbetrieb richtet pro Portal eine eigene Migrationsrolle und eine eigene Runtime-Rolle ohne Superuser, `CREATEDB`, `CREATEROLE` oder Mitgliedschaft in anderen Portalrollen ein. Die folgenden Beispielnamen stehen für bereits bereitgestellte Logins. Passwörter und Verbindungs-URLs gehören in Runtime-Secrets.

```sql
CREATE DATABASE csp_faq_demo OWNER faq_demo_migration;
REVOKE ALL ON DATABASE csp_faq_demo FROM PUBLIC;
GRANT CONNECT ON DATABASE csp_faq_demo TO faq_demo_runtime;
```

Neue Datenbanken gewähren `PUBLIC` standardmäßig `CONNECT`. Der Entzug auf der CMS-Datenbank schützt den eingehenden Zugriff. Auf bereits bestehenden Nachbardatenbanken können beide CMS-Rollen weiterhin `CONNECT` über `PUBLIC` erben. Der Betrieb muss deshalb vor der ersten Migration die effektive Verbindungsgrenze in beiden Richtungen bestätigen. Bei offenen Nachbar-ACLs braucht es eine vom Betrieb freigegebene Verbindungsbeschränkung, etwa rollen- und datenbankspezifische Regeln in `pg_hba.conf`. [PostgreSQL-Datenbankprivilegien](https://www.postgresql.org/docs/17/ddl-priv.html).

Beispiel für einen isolierten IPv4-Loopback-Testcluster mit SCRAM-Logins. Platziere die Regeln vor allgemeinen Freigaben. Der Betrieb passt die erlaubte Quelladresse und Authentifizierung an den vorgesehenen Verbindungsweg an. PostgreSQL wendet die erste passende Regel an. [PostgreSQL-Clientauthentifizierung](https://www.postgresql.org/docs/17/auth-pg-hba-conf.html).

```text
host  csp_faq_demo  faq_demo_migration,faq_demo_runtime  127.0.0.1/32  scram-sha-256
host  all           faq_demo_migration,faq_demo_runtime  0.0.0.0/0     reject
host  all           faq_demo_migration,faq_demo_runtime  ::/0         reject
local all           faq_demo_migration,faq_demo_runtime              reject
```

Prüfe mit tatsächlichen Anmeldeversuchen und den vorgesehenen Netzwerkpfaden, etwa mit `psql -X -h <host> -p <port> -U <rolle> -d <datenbank> -c 'SELECT 1'`. Stelle Kennwörter über den vorgesehenen Secret-Kanal bereit. Im isolierten Test sollen bestehende Nachbardatenbanken ihre normalen `PUBLIC CONNECT`-Rechte behalten.

| Test                             | Erwartung                                                                                                                                    |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Migrations- und Runtime-Rolle    | Beide erreichen `csp_faq_demo`. Verbindungen zu allen anderen Datenbanken scheitern, einschließlich DataHub, fremder Portale und `postgres`. |
| DataHub- und fremde Portalrollen | Jede Rolle erreicht ihre eigene Datenbank. Die Verbindung zu `csp_faq_demo` scheitert.                                                       |

Authentifiziere jede Rolle zuerst erfolgreich an ihrer eigenen Datenbank. Prüfe danach, dass die Gegenprobe an der Verbindungsregel oder Datenbankberechtigung scheitert. Erst nach dokumentierter Bestätigung aller Prüfungen durch den Betrieb folgt die erste Migration.

In `csp_faq_demo` vor der Migration als Eigentümer ausführen:

```sql
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO faq_demo_runtime;
```

Im CSP-Checkout zuerst mit `pnpm install --frozen-lockfile` und `pnpm build` die CSP-Pakete bauen. Anschließend aus dem Repository-Root:

```sh
cd examples/faq-cms
npm ci
export FAQ_CMS_ORIGIN=http://faq-demo.localhost:5350
export PAYLOAD_SECRET="$(openssl rand -hex 32)"
FAQ_CMS_DATABASE_URL="$FAQ_CMS_MIGRATION_URL" npm run migrate
```

`FAQ_CMS_MIGRATION_URL` bezeichnet hier das separat bereitgestellte Secret der Migrationsrolle. Für dieselbe Datenbank führt der Betrieb jeweils nur einen Migrationslauf gleichzeitig aus. Der CMS-Start und der Export erstellen keine Datenbank und führen keinen Schema-Push aus.

Nach der Migration in dieser Datenbank als Eigentümer ausführen. Nach Folgemigrationen die Rechte für neu angelegte Tabellen und Sequenzen ebenfalls vergeben:

```sql
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO faq_demo_runtime;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO faq_demo_runtime;
REVOKE INSERT, UPDATE, DELETE ON public.payload_migrations FROM faq_demo_runtime;
```

## Lokal starten

Setze `FAQ_CMS_DATABASE_URL` als Runtime-Secret mit der URL der Runtime-Rolle zur migrierten Datenbank. Eine URL ohne Kennwort hat zum Beispiel die Form `postgresql://faq_demo_runtime@127.0.0.1:5432/csp_faq_demo`. Setze für Server und Export dieselbe `FAQ_CMS_ORIGIN` und behalte das CMS-Secret bei Neustarts bei. Halte den CMS-Server an `127.0.0.1` gebunden. Verwende pro CMS einen eigenen Browser-Host wie `faq-demo.localhost` und reserviere ihn auf allen Ports für dieses CMS. Öffne das Admin-Panel in einem eigenen Browserprofil. Das hostgebundene Sitzungscookie gilt auf allen Ports desselben Hosts. Verwende für die Demo und andere lokale Dienste deshalb andere Hostnamen. [Cookie-Geltungsbereich](https://www.rfc-editor.org/rfc/rfc6265.html#section-8.5).

```sh
npm run dev -- --port 5350
```

Öffne [das lokale Admin-Panel](http://faq-demo.localhost:5350/admin). Bei einer leeren Datenbank führt es zum Formular für das erste Admin-Konto. Unter **Users** legt der Admin ein Konto mit Rolle `editor` an. Das Redaktionskonto kann FAQ und ihre Versionen lesen, Entwürfe speichern, Beiträge veröffentlichen und zurückziehen. `viewer` hat keinen FAQ-Zugriff. Die Rollen und Konten verwaltet der Admin. Schreibende Browseraufrufe müssen von der konfigurierten CMS-Origin einschließlich Port stammen.

## Export ausprobieren

1. Melde dich als Redakteur an. Lege in **FAQ** „Testfrage B“ mit Position 20 und „Testfrage A“ mit Position 10 an. Wähle jeweils die Kategorie „Test“, schreibe `**Beispielantwort**` und veröffentliche beide. Speichere „Testfrage C“ als Entwurf.
2. Führe in einer zweiten Shell aus `examples/faq-cms` mit denselben Runtime-Werten den Export aus:

   ```sh
   faq_demo_dir="$(mktemp -d)"
   cp ../../apps/demo/content.json "$faq_demo_dir/content.json"
   npm run export:faq -- "$faq_demo_dir/content.json"
   cp "$faq_demo_dir/content.json" "$faq_demo_dir/statuswechsel.json"
   ```

3. Der Export enthält A vor B und lässt C aus. Für alle folgenden Exporte `statuswechsel.json` verwenden. Speichere eine neue Antwort zu A zunächst als Entwurf und exportiere erneut. Die alte Antwort bleibt sichtbar. Veröffentliche die Änderung und exportiere erneut. Die Antwort ändert sich bei gleicher ID. Ziehe B zurück und exportiere erneut. Der Eintrag verschwindet. Nach Rückzug von A ergibt der Export `"faq": []`.

Der Export ersetzt den gesamten FAQ-Bereich einer bestehenden regulären Datei. Er übernimmt die zuletzt veröffentlichte Fassung aller Einträge aus einem konsistenten PostgreSQL-Snapshot in der Reihenfolge der Positionswerte und nutzt bei Gleichstand die stabile Export-ID. Prozesse, Tickets und weitere JSON-Daten bleiben inhaltlich erhalten. Der Export sperrt das Ziel durch das benachbarte Verzeichnis `content.json.faq-export.lock` und prüft unmittelbar vor dem atomaren Austausch, ob es sich geändert hat. Bei einem Konflikt bleibt die aktuelle Datei erhalten und der Export kann wiederholt werden. Plane manuelle Änderungen außerhalb des Exportlaufs ein. Editoren, die die Sperre ignorieren, können im kurzen Zeitfenster zwischen Prüfung und Austausch weiterhin gleichzeitig schreiben. Entferne eine nach einem Prozessabbruch verbliebene Sperre erst, wenn kein Export mehr läuft.

Für die Übernahme im Demo-Portal aus dem Repository-Root die unveränderte Exportkopie aus Schritt 2 beim Build verwenden. Beende das CMS, damit Port 5350 für die Demo-Vorschau frei ist.

```sh
CSP_CONTENT_PATH="$faq_demo_dir/content.json" pnpm --filter csp-demo build
pnpm --filter csp-demo exec vite preview --host 127.0.0.1 --port 5350 --strictPort
```

Öffne [die FAQ in der Demo-Vorschau](http://127.0.0.1:5350/#faq). Starte die API parallel in einer weiteren Shell aus dem Repository-Root. Setze dort `faq_demo_dir` auf denselben Pfad wie in Schritt 2.

```sh
CSP_HOST=127.0.0.1 CSP_PORT=5351 CSP_DEMO=true CSP_CONTACT_PHONE='+49 000 000000' \
  CSP_CONTENT_PATH="$faq_demo_dir/content.json" pnpm --filter csp-demo start:api
```

Für ein Kundenportal die exportierte Datei als bestehende `contentFile` verwenden, das Frontend neu bauen und ausliefern sowie die API neu starten. Die FAQ sind anschließend öffentlich im Portal, für die Chat-Wissensquellen sowie über die aktivierten MCP-Werkzeuge verfügbar. Entwürfe, Versionsdaten und Konten bleiben in der privaten CMS-Datenbank. Die Zugangsdaten bleiben im Laufzeit-Secret.

## Lokal prüfen

Nach `npm ci` und dem CSP-Build aus `examples/faq-cms` `npm test` ausführen. Für die PostgreSQL-Tests zusätzlich zwei frische Datenbanken mit Namen der Form `csp_faq_test_<name>` auf der isolierten Testinstanz bereitstellen. In der ersten Datenbank die Migration und Runtime-Grants wie oben anwenden und die Runtime-URL als `FAQ_CMS_TEST_DATABASE_URL` setzen. Die zweite Datenbank leer lassen und ihre Runtime-URL als `FAQ_CMS_TEST_UNMIGRATED_URL` setzen. Die Tests schreiben ausschließlich synthetische Daten und setzen für jeden erneuten Lauf eine frische erste Testdatenbank voraus. Ohne diese Variablen werden die jeweiligen PostgreSQL-Tests übersprungen.

Die Tests prüfen Zugriffsrechte, Statuswechsel, Pagination bei parallelem Rückzug, Sortierung sowie den Dateierhalt bei Fehlern und parallelen Änderungen. Öffne für die Cookie-Gegenprobe im selben CMS-Browserprofil nach dem Login die Demo oder einen Prüfdienst unter `127.0.0.1` und kontrolliere in der Netzwerkanalyse, dass die Anfrage kein `payload-token`-Cookie sendet. Um auch die CSP-Verbraucher gegen die unveränderte Exportkopie aus Schritt 2 zu prüfen, aus dem Repository-Root `CSP_TEST_FAQ_EXPORT="$faq_demo_dir/content.json" pnpm test tests/mcp.test.ts` ausführen. Dafür muss die Kopie aus einer frischen Datenbank die oben angegebenen Testfragen in der angegebenen Anlagereihenfolge und mit exakt `**Beispielantwort**` enthalten.
