# Deployment

Das Frontend wird als statisches `dist/` veröffentlicht. Die API läuft separat als Node-Prozess oder Container. Beide gehören zur selben Kundeninstanz und benötigen passende, aber getrennt gesetzte Konfigurationen.

## GitHub Pages im Kundenrepo

Die CLI liefert einen kurzen `.github/workflows/deploy.yml`, der den gemeinsamen Kundenbuild auf einer festen Commit-SHA aufruft. Pull Requests und Pushes auf `main` erzeugen Frontend und API-Image als Artefakte. `pages: true` aktiviert zusätzlich die Pages-Veröffentlichung bei Pushes. Unter **Settings → Pages → Build and deployment → Source** `GitHub Actions` auswählen und das Environment `github-pages` einrichten.

Branding, Kontakt und öffentliche Standardwerte liegen in `portal.config.json`. Umgebungsabhängige Werte werden ausdrücklich über `public-overrides` als JSON übergeben:

```yaml
with:
  config: portal.config.json
  pages: true
  public-overrides: '{"CSP_API_URL":"https://api.musterkunde.example","CSP_BASE_PATH":"/kundenportal/"}'
```

Ungesetzte Werte werden ausgelassen; leere Overrides werden abgelehnt. Öffentliche Konfiguration ist im Browser sichtbar. Provider-Schlüssel ausschließlich am API-Host setzen. Prozessvariablen haben Vorrang vor Profil und Build-Env-Dateien.

## Custom Domain und andere Frontend-Hosts

Für eine Pages-Domain zusätzlich DNS, die Domain in Pages konfigurieren. `CSP_DOMAIN` setzt nur den Canonical-Link. Bei einer Domain am Webroot `CSP_BASE_PATH=/` verwenden. Unterpfade müssen mit einem Slash beginnen und enden; Logos und Avatar-URLs berücksichtigen diesen Pfad.

Bei anderem statischem Hosting den Inhalt von `dist/` unter dem konfigurierten Basispfad bereitstellen. Frontend und API über HTTPS erreichbar machen; ein HTTPS-Frontend darf keine HTTP-API verwenden.

## API bereitstellen

Der Kundenworkflow stellt das gebaute Docker-Image als Artefakt `api-image` bereit; er deployt die API nicht. Das Image beim gewählten Host laden. Das zentrale Dockerfile stammt aus dem CLI-Paket; die Kundeninstanz benötigt kein eigenes Dockerfile. Runtime-Konfiguration über Hosting-Secrets oder eine nicht eingecheckte Env-Datei übergeben:

```sh
docker load -i api-image.tar
docker run --rm -p 3001:3001 --env-file customer-runtime.env customer-api
```

Das Kundenrepo muss dafür ein Lockfile enthalten. Kontakt und Inhalte stammen aus dem mitgelieferten Profil. Am API-Host die Provider-Konfiguration und `CSP_ALLOWED_ORIGINS=https://portal.musterkunde.example` setzen. Für OpenTelemetry optional `OTEL_SERVICE_NAME`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_RESOURCE_ATTRIBUTES` und bei Bedarf `OTEL_SDK_DISABLED` setzen; Telemetrie benötigt einen erreichbaren OpenTelemetry Collector (`otel-collector`, OTLP HTTP), keine Vendor-API-Keys in der App. Build-Variablen aus GitHub werden nicht automatisch dorthin übertragen. Die Inhaltsdatei muss auch im API-Image vorhanden sein.

TLS am Reverse-Proxy/Host terminieren. `CSP_TRUST_PROXY=true` nur setzen, wenn der vertrauenswürdige Proxy eingehende Forwarded-Header ersetzt. SSE für Chat ohne Response-Buffering weiterleiten und das 60-Sekunden-Zeitlimit berücksichtigen. `/health` und installierte Provider-Routen von außen prüfen.

Das Kunden-API-Image enthält standardmäßig `curl` (abschaltbar mit `--build-arg INSTALL_CURL=false`, etwa für Kubernetes-Probes), damit Hosting-Plattformen ihren HTTP-Healthcheck im Container ausführen können. In Coolify den Typ **HTTP**, `GET /health`, Host `localhost`, internen Port `3001` und erwarteten Status `200` verwenden. Als Intervall `30` Sekunden, Timeout `5` Sekunden und Startzeit `15` Sekunden setzen. Diese Prüfung bestätigt die Erreichbarkeit der API, nicht die Anmeldung bei OpenAI oder anderen Providern. Ein neuer Runtime-Dockerfile-Stand benötigt einen Image-Neubau.

## Admin-Datenbank betreiben

Nur für Instanzen mit dem [Admin-Plugin](admin.md) und Modulen, die Daten speichern. Ohne `CSP_ADMIN_DATABASE_URL` startet die API unverändert; speicherabhängige Module antworten mit 503 „Speicher nicht konfiguriert“. Mit `CSP_DEMO=true` wird die URL ignoriert.

- **Vorab anlegen:** Datenbank, Schema und Benutzer mit minimalen Rechten legt ein Administrator an (Beispiel: [Sicherheit und Daten](security.md#admin-api)); der Code legt sie nicht an. Der `search_path` des Benutzers zeigt auf das eigene Schema, dort entstehen `csp_admin_migrations` und alle Modul-Tabellen.
- **Secret:** `CSP_ADMIN_DATABASE_URL` nur über die Hosting-Secret-Verwaltung oder eine nicht eingecheckte Env-Datei setzen, mit TLS (`sslmode`). Sie gehört weder in Build-Variablen noch in das Image oder in Logs.
- **Migrationen:** Sie laufen beim Start des API-Hosts, bevor er Anfragen annimmt. Eine nicht erreichbare Datenbank oder eine fehlgeschlagene Migration bricht den Start ab; die neue Version nimmt keine Anfragen an, bis die Ursache behoben ist.
- **Mehrere Replikas:** Ein Advisory-Lock serialisiert parallele Starts, jede Migration wird genau einmal angewendet. Neue Replikas warten auf den Lock (bis zu 120 Sekunden).
- **Rollback:** Migrationen sind nur vorwärts gerichtet und werden nicht zurückgenommen. Beim Rollback des Images bleiben neuere Versionen in der Datenbank erhalten und werden vom älteren Code ignoriert. Abwärtskompatible Schemaänderungen (erst erweitern, später entfernen) halten das möglich.
- **Backup und Netz:** Die Datenbank braucht eigene Sicherungen und Wiederherstellungstests. Den Port nur aus dem Netz des API-Hosts erreichbar machen. Der Pool nutzt höchstens 5 Verbindungen je API-Prozess; bei mehreren Replikas das Verbindungslimit des Servers einplanen.
- **Chat-Aufzeichnung (`admin-chats`):** Die Tabellen `admin_chats_conversations`, `admin_chats_messages` und `admin_chats_events` wachsen mit dem Chat-Verkehr, begrenzt durch `CSP_ADMIN_CHATS_RETENTION_DAYS` (Standard 30 Tage, stündliche Bereinigung durch jede Replika). Sie enthalten Chat-Inhalt als personenbezogene Daten: Backups behalten ihn bis zu ihrem eigenen Ablauf, manuelle Löschung per SQL ([Sicherheit und Daten](security.md#datenschutz-der-chat-aufzeichnung)). Bei der Dimensionierung gilt: je Anfrage ein Ereignis und höchstens zwei Nachrichten (Frage 4000 und Antwort 16000 Zeichen); `CSP_ADMIN_CHATS_STORE_CONTENT=false` hält die Tabelle `admin_chats_messages` leer.
- **Ticket-Zählung (`admin-tickets`):** Die Tabelle `admin_tickets_events` wächst mit der Zahl der Tickets aller angebundenen Quellen, begrenzt durch `CSP_ADMIN_TICKETS_RETENTION_DAYS` (Standard 30 Tage, Bereinigung beim Start und stündlich durch jede Replika). Je Ticket gibt es eine Zeile mit Titel (höchstens 200 Zeichen), ohne Beschreibung; die Titel können personenbezogene Daten tragen, Backups behalten sie bis zu ihrem eigenen Ablauf ([Sicherheit und Daten](security.md#datenschutz-der-ticket-erfassung)). Jede Replika pollt die Quellen für sich (alle 60 Sekunden); die Eindeutigkeit `(source, external_id)` hält die Zählung korrekt, die Last auf die Quelle wächst aber mit der Zahl der Replikas.
- **Themenklassifikation (`admin-topics`):** Die Tabellen `admin_topics_topics`, `admin_topics_assignments` und `admin_topics_usage` enthalten nur Themen, Gesprächs-IDs mit Zeitstempeln und den geschätzten Tokenverbrauch je Tag, keinen Text. Die Aufbewahrung folgt `admin-chats`, die manuelle Löschung ergänzt die in `admin_chats_*` ([Sicherheit und Daten](security.md#datenschutz-der-themenklassifikation)). Die Klassifikation sendet maskierte Chat-Auszüge an den Modellanbieter des Chats und verbraucht Token bis zu `CSP_ADMIN_TOPICS_DAILY_TOKEN_BUDGET`; mehrere API-Replikate führen den Lauf unabhängig aus (mögliche Doppelkosten).

## Änderungen und Rollback

Branding und Inhalte benötigen einen neuen Frontend-Build; Runtime-/Inhaltsänderungen benötigen einen API-Neustart. Plugin-Änderungen erfordern den Neubau beider Teile. Für Rollbacks das vorherige Kunden-Lockfile, Frontend-Artefakt, API-Image und passende Runtime-Konfiguration gemeinsam verwenden.

Weiter: [Konfiguration](configuration.md), [Betrieb](operations.md), [Fehlerbehebung](troubleshooting.md).

## Gemeinsamer Kundenbuild

`.github/workflows/customer-build.yml` verarbeitet den Kundencheckout: Installation mit Lockfile, produktive Profilvalidierung, Frontend/API-Build und API-Image-Artefakt. Das Dockerfile wird aus dem installierten CLI-Paket bereitgestellt. Der Aufruf im Kundenrepo erhält eine geprüfte Workflow-Commit-SHA, `config`, optional `pages` und `public-overrides` als JSON mit ausdrücklich gesetzten Werten. Provider-Secrets werden nicht an den Build übergeben. Pages benötigt entsprechende Caller-Rechte und das `github-pages`-Environment.

Das API-Image enthält Kundenprofil, Inhalte und referenzierte Assets aus dem Kundencheckout und startet `dist-api/server.js`. Providerwerte kommen beim Start aus der Hosting-Secret-Verwaltung. Der Workflow deployt keine API; Hosting, Provider-Anbindung und Rollback sind im gewählten Staging separat zu prüfen. Frontend und API müssen zusammen mit Kundencommit, Lockfile, Paketversionen und derselben öffentlichen Konfiguration ausgerollt bzw. zurückgesetzt werden. CSP-Pakete und der Workflow müssen vor der Kundenmigration veröffentlicht sein; lokale Tarball-Tests ersetzen keine Registry-Veröffentlichung.

## Optionaler Teams-Support

Entra-/Bot-Registrierung, PostgreSQL, Standard-Channel und Runtime-Secrets sind zusätzlich erforderlich. Ein API-Replikat mit `Recreate`; der PostgreSQL-Lock verhindert parallele Instanzen. `/api/messages` muss per HTTPS für Microsoft erreichbar sein; Gesprächsrouten validieren Entra-API-Tokens. Einrichtung und Live-Abnahme: [Teams-Support](teams-support.md).

## Infrastruktur der eingerichteten Instanzen

Die [Infrastrukturübersicht](infrastructure.md) dokumentiert Hosting, Netzgrenzen, Releasewege und den belegten Live-Stand. Details: [Coolify](infrastructure-coolify.md), [Thinkport und Teams](infrastructure-thinkport.md), [Lieferkette und Wiederherstellung](infrastructure-operations.md).

## MCP Apps im Chat: Sandbox-Seite und CSP

Mit konfigurierten [MCP-Servern](chat-mcp-apps.md) bettet das Portal die Build-Datei `mcp-sandbox.html` per iframe ein. Setzt ein Host oder Gateway eine eigene Content-Security-Policy, braucht er drei Anpassungen: `frame-src 'self'` für die Portal-Seiten; für genau `/mcp-sandbox.html` die Richtlinie `MCP_SANDBOX_HEADER_CSP` aus `@kieksme/csp-sdk` statt der Portal-Richtlinie (andernfalls blockiert `frame-ancestors 'none'` das Einbetten); und Weiterleitung von `POST /api/v1/chat/ui` sowie `POST /api/v1/chat/tool`. Die Portal-Richtlinie selbst (`script-src`, `connect-src`) bleibt unverändert. Mehrere API-Instanzen benötigen dasselbe `CSP_CHAT_MCP_SECRET`.

## Suchmaschinensteuerung

Alle Builds mit `portalBuild` (CLI, Kundentemplate und sämtliche Produktdemos) setzen im initialen HTML `<meta name="robots" content="noindex, nofollow">`. Der Build erzeugt `robots.txt` mit `User-agent: *` und `Disallow: /` sowie `_headers` mit `X-Robots-Tag: noindex, nofollow` für unterstützende Hosts. Dies ist ein fester Build-Default ohne Konfigurationsoption. Entwicklungs-/Preview-Server und die API setzen denselben Header; die API liefert zusätzlich `/robots.txt` als Text. Ältere Kundenpakete können bis zum Paketupgrade `scripts/search-policy.mjs` im Kundenrepo verwenden; der gemeinsame Workflow führt dieses Skript vor der Artefakterstellung aus, wenn es vorhanden ist.

Die `robots.txt` muss am **Domain-Root** unter `https://<domain>/robots.txt` mit HTTP 200 erreichbar sein. Bei `CSP_BASE_PATH=/kundenportal/` liegt sie zunächst im Build-Artefakt: zusätzlich am Domain-Root veröffentlichen. Eine Datei nur unter `/kundenportal/robots.txt` steuert keine Crawler. Bei GitHub Pages auf einer geteilten Organisationsdomain gehört die Root-Datei in das zuständige `<organisation>.github.io`-Repository; sie sperrt dann auch alle anderen Pfade dieser Domain. GitHub Pages unterstützt `_headers` nicht. Hosts ohne `_headers`-Unterstützung benötigen eine entsprechende Server-/Proxy-Regel. Bei eigener Domain am Webroot werden beide Dateien mit `dist/` veröffentlicht.

Suchmaschinensteuerung ersetzt keine Zugriffskontrolle. `Disallow: /` kann verhindern, dass Crawler das `noindex` lesen; bereits indexierte URLs verschwinden dadurch nicht garantiert. Nach Deployment initiales HTML, Root-robots.txt (kein SPA-Fallback), Status und unterstützte Header prüfen. Eine notwendige Entfernung bestehender Suchtreffer separat beim Suchmaschinenbetreiber veranlassen.
