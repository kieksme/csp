# Infrastruktur: Lieferkette, Betrieb und Wiederherstellung

Die [Infrastrukturübersicht](infrastructure.md) enthält den belegten Instanzstand. Diese Seite erklärt, wie eine Änderung vom Produkt bis zur laufenden Instanz gelangt und welche Prüfungen dabei unterschiedliche Aussagen belegen.

## Release- und Deploymentarchitektur

```mermaid
flowchart TB
  Change["Conventional Commit / Produkt-PR"] --> Tests["CI: Typen, Tests, Builds, Pakete, Browser und Docker"]
  Tests --> Main["Produkt main"]
  Main --> RP["Release Please PR"]
  RP --> Tag["GitHub Release / unveränderlicher Tag"]
  Tag --> Packages["CSP-Pakete: npmjs und GitHub Packages"]
  Tag --> Wiki["docs des Release-Tags zum GitHub-Wiki"]
  Packages --> Update["Kunden-PR: Versionen und Lockfile"]
  Update --> CI["Kunden-CI: Profile, Frontend und API-Image"]
  CI --> Images["GHCR: Kundencommit und Image-Digest"]
  Images --> Coolify["Coolify-Rollout der gewählten API"]
  Images --> Manifest["Cluster-PR: Digest und Runtime-Konfiguration"]
  Manifest --> Argo["Argo CD reconciliert Kubernetes"]
  Coolify --> Acceptance["Laufender Stand und fachliche Live-Abnahme"]
  Argo --> Acceptance
```

Produktrelease, Kundenimage und Instanzrollout sind getrennte Vorgänge. Release Please verwaltet Versionen und Changelog; Tags werden nicht für eine Dokumentationskorrektur nachträglich verändert. Das Wiki zeigt die Dokumentation des gespiegelten Release-Tags. Änderungen unter `docs/` gelangen mit dem nächsten Release über den vorhandenen Wiki-Job dorthin, siehe [Wiki-Ablauf](wiki.md).

Thinkport-Images werden ausschließlich von der Kunden-CI gebaut. Kubernetes- und Anwendungskonfiguration kommen ausschließlich aus dem Clusterrepo über Argo CD. Kein direktes `kubectl apply` und kein nachträgliches Setzen von App-Konfiguration am laufenden Pod. Neue Secret-Werte werden in Key Vault verwaltet, Referenzen und Verbrauch über GitOps.

## Konfigurations- und Secret-Grenzen

| Datentyp                                         | Quelle                              | Änderung / Wirkung                                                   |
| ------------------------------------------------ | ----------------------------------- | -------------------------------------------------------------------- |
| Branding, öffentliche Origins und Plugin-Auswahl | Kundenprofil und Lockfile           | Frontend/API neu bauen; Browserwerte sind öffentlich                 |
| Runtime-Provider und API-Origin-Allowlist        | Coolify oder GitOps-ConfigMap       | Dienst neu starten / deklarativ ausrollen                            |
| Provider- und App-Secrets                        | Hosting-Secrets oder Key Vault      | Kontrolliert rotieren; Erneuerung der konsumierenden Prozesse prüfen |
| Private Registry-Pull-Zugangsdaten               | Hostverwaltung oder External Secret | Nur Pull für benötigte private Images                                |
| Teams-App-RSC                                    | Installation im ausgewählten Team   | App-/Team-Zuordnung und beide tatsächlichen Grants prüfen            |
| Gesprächsdaten                                   | PostgreSQL und Teams                | Getrennte Aufbewahrung, Zugriffsrechte und Backups                   |

Build-Secrets, Registry-Schreibrechte und Runtime-Provider-Zugänge sind keine austauschbaren Berechtigungen. GitHub Actions darf ein Paket veröffentlichen, ohne dadurch Zugriff auf Portal-Gespräche zu erhalten. Betreiber prüfen Secret-Erneuerung am Verbraucher und geben dabei keine Werte aus.

## Überwachung und Nachweis

| Prüfung                         | Belegt                                            | Belegt nicht                                  |
| ------------------------------- | ------------------------------------------------- | --------------------------------------------- |
| Produkt-/Kunden-CI              | Geprüften Quellstand, Builds und definierte Tests | Zugang zu realen Kundendiensten               |
| Registry-Push                   | Veröffentlichtes Image samt Digest                | Nutzung durch die laufende Instanz            |
| Coolify-Rollout / Argo `Synced` | Ausgerollte bzw. abgeglichene Konfiguration       | Vollständige fachliche Funktion               |
| Containerprobes / `/health`     | Prozessbereitschaft                               | Provider, Entra, Teams oder Graph erreichbar  |
| Externer HTTPS-Aufruf           | DNS, TLS, Proxy und Route                         | Inhaltlich korrekte Live-Daten                |
| Echter Nutzer- und Teams-Test   | Geprüfte vollständige Strecke                     | Dauerhafte Verfügbarkeit oder Backupfähigkeit |

Regelmäßig prüfen: API-Latenz und Fehler, Containerneustarts, Zertifikatsablauf, VPS-RAM/Disk, Kubernetes-Events, ExternalSecret-Status, Datenbank-/PVC-Kapazität sowie Outbox-Rückstau und Zustellversuche. Graph-Ausfälle müssen Supportaktionen verweigern; nach Übernahme darf ein Teams-Ausfall die KI nicht freigeben. Keine Tokens oder Gesprächsinhalte in Alarmtexten veröffentlichen.

## Rollback und Wiederherstellung

Bei statischen Instanzen vorheriges Frontend-Artefakt und passendes API-Image samt Profil, Lockfile und Runtime wiederverwenden. Bei Thinkport den geprüften GitOps-Stand per Revert-PR zurücksetzen und Argo-Abgleich beobachten. Ein alter Code-Digest setzt keine Datenbank und keine Entra-/Teams-Berechtigungen zurück.

Vor Datenbankmigrationen Restore-Kompatibilität und Backup prüfen. Secret-Rotation, Datenbankschema und externe Bot-/Entra-Konfiguration getrennt protokollieren. Ein einzelner API-Prozess mit `Recreate` hat bei Pod-Ersatz eine Unterbrechung; horizontale Skalierung ist erst nach Verteilung von Limits, Generierungsjobs und Worker-Leases möglich.

Backupbedarf:

- Versionierte Profile, Manifeste und Lockfiles in den zuständigen Git-Repositories.
- Verfügbarkeit älterer unveränderlicher Image-Digests und Frontend-Artefakte sichern.
- PostgreSQL-Backups getrennt vom PVC speichern, verschlüsseln und Restore regelmäßig testen.
- RPO, RTO und Aufbewahrung je Instanz festlegen; hierfür ist noch kein abgeschlossener Thinkport-Support-Backupbetrieb nachgewiesen.
- Teams-Aufbewahrung mit Portal-Löschung und Backup-Aufbewahrung abstimmen; Portal-Löschung entfernt keine Teams-Kopie.

## Offene Backup-Aufgabe und Restore-Verfahren

Stand 08.12.2026 ([Issue #46](https://github.com/kieksme/csp/issues/46)): Acmes interne Supportdatenbank ist gesund, die frisch abgefragte Liste ihrer Coolify-Backuppläne ist leer. Ein automatisiertes verschlüsseltes Offsite-Backup und dessen Fehlerbenachrichtigung sind damit nicht nachgewiesen. Thinkports Supportdatenbank ist noch nicht ausgerollt. Ein manueller Dump oder ein erfolgreicher isolierter Restore ersetzt keinen regelmäßigen Sicherungsbetrieb.

Am 08.12.2026 wurde Acmes Live-Datenbank aus einem konsistenten Nur-Lese-Snapshot mit `pg_dump` im Custom-Format direkt nach `pg_restore` gestreamt, ohne unverschlüsselte Dumpdatei. Das Ziel verwendete denselben PostgreSQL-18-Image-Digest wie die Quelle, ausschließlich `tmpfs`, 512 MiB Limit, `network=none` und keine veröffentlichten Ports. Es liefen weder API noch Zustellworker; der Testcontainer wurde anschließend entfernt und die Quelldatenbank blieb gesund. Dump und Restore dauerten zusammen etwa **1 Sekunde**, der gesamte Test etwa **6 Sekunden**. Vollständige Zeilen-Hashes stimmten für ein Gespräch einschließlich Inhalt, Tenant und Eigentümer sowie die leere Outbox und Slack-Inbox überein. Das bestätigt die Wiederherstellung dieses Snapshots; bei leeren Warteschlangen ist keine Retry-/Replay-Abnahme und kein Test einer aktiven Supportzuständigkeit belegt. Ein extern gelagertes verschlüsseltes Backup wurde dabei nicht angelegt, ein vereinbartes RPO/RTO nicht nachgewiesen.

Vor Einrichtung eines Jobs im geschützten Instanzinventar festlegen: verantwortliche Person und Vertretung, zulässiger Datenverlust (RPO), maximale Wiederherstellungszeit (RTO), Ziel außerhalb des Datenvolumes und Hosts, Verschlüsselung und getrennte Schlüsselverwaltung, Zugriffsrechte, Aufbewahrung, Fehlerempfänger und Termin für wiederkehrende Restore-Tests. Diese Werte sind derzeit offen; diese Dokumentation setzt keine ungeprüften Betriebszusagen. Bestehende Sicherungen und Zeitpläne zuerst inventarisieren, dann genau einen zuständigen Sicherungsweg einrichten.

Ein Restore-Test läuft nach folgendem Verfahren:

1. PostgreSQL-Dump mit passender Clientversion erzeugen; keine Gesprächsinhalte oder Zugangsdaten in Terminalausgaben, Artefaktlogs oder Alarmtexten ausgeben. Sicherungsdatei verschlüsselt auf das festgelegte externe Ziel übertragen und Integrität prüfen.
2. Dump in eine getrennte PostgreSQL-Testinstanz mit eigenem Volume zurückspielen. Netzwerkzugriff auf Slack, Teams, Telegram und KI-Provider verhindern; keine produktive API oder Outbox-Worker gegen die Kopie starten. Ein kopierter Zustellauftrag darf keine echte Nachricht auslösen.
3. Schema, Gesprächseigentümer, Verlauf, Status, Supportzuständigkeit, Zuordnungen sowie Inbox-/Outbox-Bestand mit der Sicherung vergleichen. Für fachliche Wiederholungsprüfungen ausschließlich synthetische Transporte und getrennte Testidentitäten verwenden.
4. Dauer vom Beginn der Wiederherstellung bis zum nachgewiesenen nutzbaren Zustand messen und gegen das vereinbarte RTO prüfen. Sicherungsalter gegen RPO prüfen. Ergebnis, Zeitpunkt, verwendete Versionen und Prüfbereich ohne Gesprächsinhalte im geschützten Betriebsnachweis festhalten.
5. Testinstanz und temporäre unverschlüsselte Kopien kontrolliert entfernen; externes Backup und reguläre Produktionsdaten gemäß eigener Aufbewahrung behandeln. Fehlerbenachrichtigung und wiederkehrenden Restore-Termin gesondert testen.

Die standardmäßige Portal-Löschung nach 30 Tagen ohne Aktivität entfernt keine externen Slack-/Teams-/Telegram-Kopien und keine Backupkopien. Backup-Aufbewahrung, Zugriff auf gelöschte Daten und externe Kanalfristen müssen mit der verantwortlichen Stelle abgestimmt werden.

## Secret-Inventar und kontrollierte Rotation

Stand 08.12.2026 ([Issue #49](https://github.com/kieksme/csp/issues/49)): Das Ablaufdatum des vorbereiteten Thinkport-Bot-Secrets wurde anhand der Entra-Metadaten frisch mit **08.04.2027** bestätigt. Der dokumentierte Ablauf des GHCR-Pull-Secrets ist **08.03.2027** ([Thinkport-Infrastruktur](infrastructure-thinkport.md)); aktuelle Verbraucherprüfung und Rotationsnachweis sind gesondert zu prüfen. Die vollständige Bot-Verbraucherprüfung bleibt wegen der noch fehlenden Teams-App-Installation offen. Ein `Ready`-ExternalSecret belegt den Secret-Abgleich, keine erfolgreiche Anmeldung beim externen Dienst.

Das geschützte Inventar muss je Bot-/Provider-, Registry-, Datenbank- und Session-Zugang enthalten: verantwortliche Person, Verbraucher, Secret-Store-Referenz, Ablaufdatum beziehungsweise Verfahren ohne feste Laufzeit, letzten Prüftermin, geplanten Rotationstermin und Widerrufsschritt. Keine Secret-Werte aufnehmen. Zuständigkeit und verbindliche Rotationstermine sind noch festzulegen; die bekannten Ablaufdaten allein schließen die Aufgabe nicht ab.

Bei Bot- oder Registry-Rotation zunächst einen Ersatz mit den erforderlichen Mindestrechten anlegen, im vorhandenen Secret-Store aktualisieren und External-Secrets-Abgleich beziehungsweise Host-Konfiguration prüfen. Anschließend die konsumierende Runtime kontrolliert erneuern und Anmeldung, Image-Pull sowie die betroffene Zustellstrecke wirklich prüfen. Erst nach erfolgreichem Nachweis den alten Zugang widerrufen. Thinkport-Konfiguration bleibt im GitOps-Verfahren; keine parallele manuelle App-Konfiguration im Pod einführen.

PostgreSQL-Passwörter gesondert koordinieren: Eine Änderung im Secret-Store ändert kein initialisiertes Datenbankpasswort. Datenbankrolle und API-Verbindung mit geplantem Unterbrechungs-/Rollbackverfahren gemeinsam aktualisieren. Slack-App- und Telegram-Bot-Verwaltung benötigen eigene Verantwortliche und dokumentierte Widerrufswege. Den Schlüssel für anonyme Besuchersitzungen nur nach bewusster Entscheidung über die Folgen für bestehende Sitzungen wechseln; kein vorsorglicher Schlüsselwechsel im Rahmen einer reinen Metadatenprüfung.

## Zuständigkeiten bei Störungen

Frontend-/Paketfehler gehen an die Produkt-/Kundenentwicklung; Host-/Rolloutfehler an den Coolify- bzw. AKS-Betrieb. Portal-Anmeldung und App-Zuweisung gehören zur Entra-Verwaltung. Teams-App-Freigabe, RSC und Teammitgliedschaft gehören zur Teams-Verwaltung. Microsoft-Connector- und Provider-Störungen müssen mit realen Fehlercodes und Zustellnachweisen eingegrenzt werden; ein gesunder Pod löst sie nicht.

Weiter: [Betrieb und Releases](operations.md), [Fehlerbehebung](troubleshooting.md), [Teams-Support](teams-support.md).
