# Private KI-Provider über Tailscale

Das Chat-Plugin kann Ollama, OpenAI und Azure Responses sowie OpenAI-Transkription über einen internen HTTP-CONNECT-Proxy ansprechen. `CSP_CHAT_PROXY_URL` bindet Node-Fetch ausdrücklich an einen eigenen Undici-Dispatcher je API-Instanz; globale `HTTP_PROXY`-/`HTTPS_PROXY`-Variablen aktivieren diese Integration nicht. Andere Plugins und ihre ausgehenden Verbindungen verwenden weiterhin ihren eigenen Transport. Ohne diese Option bleibt der direkte Transport erhalten.

## Netz und Datenfluss

```mermaid
flowchart LR
  API["CSP API: kundeneigene Konfiguration"] --> Proxy["Interner HTTP-CONNECT-Proxy im Tailscale-Begleitcontainer"]
  Proxy --> Tailnet["Tailnet: Kundenidentität und begrenzter Grant"]
  Tailnet --> Provider["Privater Ollama-/KI-Provider"]
```

Der offizielle Tailscale-Container läuft im Userspace-Modus, ohne Host-Tailscale, `/dev/net/tun` oder privilegierten Modus. Der Proxy löst Zielnamen auf; die API benötigt keinen lokalen MagicDNS-Resolver. Den vollständigen Tailnet-DNS-Namen oder die Tailnet-IP des Providers verwenden. Der Proxy selbst muss per internem DNS oder Loopback erreichbar sein. Ollama-Port und Proxy dürfen keinen öffentlichen Ingress bekommen. HTTPS zu einem Provider behält die normale Zertifikatsprüfung; keine TLS-Prüfung abschalten.

Der Proxy ist unauthentifiziert. In Kubernetes und Container Apps bindet er ausschließlich an `127.0.0.1`; in Compose benötigt er eine eigene, nur mit dieser API geteilte Docker-Netzverbindung ohne veröffentlichten Proxy-Port. Ein anderer Container in diesem Netz könnte den Proxy ebenfalls verwenden. Die Tailnet-Policy muss den Zugriff der Kundenidentität auf die erforderlichen Zielhosts und Ports begrenzen; ein Tag allein ist keine Zugriffsbeschränkung. Keine breiten Grants für alle Tailnet-Geräte und kein Exit-Node als Voraussetzung einführen.

## API-Runtime

```dotenv
CSP_CHAT_PROVIDER=ollama
CSP_CHAT_MODEL=llama3.2
CSP_CHAT_OLLAMA_URL=http://ollama.example-tailnet.ts.net:11434
CSP_CHAT_PROXY_URL=http://127.0.0.1:1055
CSP_CHAT_TIMEOUT_MS=60000
```

Die optionale Proxy-URL hat keinen Standard und akzeptiert ausschließlich einen `http://`-Origin mit Host und optionalem Port, ohne Benutzername, Passwort, Pfad, Query oder Fragment. Sie wird beim API-Start auch im Demo-Modus validiert, aber die Demo baut keine Providerverbindung auf. Sie gehört ausschließlich in die API-Runtime, niemals in `public`, `VITE_*` oder den Frontend-Build. Das Profilschema benötigt keine neue öffentliche Option. Alle Provideranfragen dieses Chat-Plugins, einschließlich Audiodateien für OpenAI-Diktat, nehmen denselben Proxy; bei verschiedenen Vertrauenszonen getrennte Instanzen einsetzen. [Vollständige Konfiguration](configuration.md#ki-provider).

Das bestehende `CSP_CHAT_TIMEOUT_MS` begrenzt Antworten und Transkription einschließlich Verbindungsaufbau und Streaming. Benutzerabbruch und Supportübernahme brechen auch die proxied Anfrage ab. Ein nicht erreichbarer Proxy oder Provider führt zum vorhandenen Chatfehler; es gibt keinen direkten Fallback und keine Veröffentlichung des privaten Providers. Neue Anfragen können nach Rückkehr des Proxys wieder verbinden. `/health` bleibt ein Prozesscheck und bestätigt keine Tailnet- oder Modellverbindung.

## Betriebsbeispiele

Die [Beispieldateien](https://github.com/kieksme/csp/tree/main/examples/tailscale) sind Vorlagen, keine bereits ausgerollten Kundeninstanzen. Vor Einsatz API- und Tailscale-Images auf geprüfte Digests setzen und vorhandene Kundenkonfiguration, Authentifizierung, Probes und Registry-Zugänge ergänzen. Das CSP-API-Image bleibt auf allen Plattformen identisch.

- **Coolify / Compose:** `compose.yaml` startet API und Begleitcontainer in einem eigenen Netz. `CSP_API_IMAGE`, `TAILSCALE_IMAGE`, private Provider-URL, eindeutigen `TS_HOSTNAME` und `TS_AUTHKEY` im Runtime-Secret-Store setzen. Der lokale API-Port ist ein Entwicklungsbeispiel; für Coolify nur die API an den bestehenden HTTPS-Reverse-Proxy anschließen. Das Named Volume bewahrt die Tailscale-Identität über Containerneustarts. `depends_on` garantiert noch keine Anmeldung; Providerfehler bis zur Verbindung sind möglich.
- **Kubernetes:** `kubernetes.yaml` zeigt einen Pod mit zwei Containern und Loopback-Proxy. Das existierende Secret `csp-tailscale` wird außerhalb von Git, etwa per External Secrets, bereitgestellt. `TS_KUBE_SECRET` ist leer, sodass kein ServiceAccount-Token oder Schreibrecht für Kubernetes-Secrets benötigt wird. `emptyDir` bewahrt den Zustand nur über Containerneustarts im selben Pod. Für Pod-Ersatz einen wiederverwendbaren, vorab genehmigten ephemeren Auth-Key nutzen; alternativ ein dediziertes Zustands-PVC mit einem Replikat und `Recreate` vorsehen. Änderungen am Thinkport-Cluster erfolgen im zuständigen GitOps-Repo.
- **Azure Container Apps:** `container-apps.yaml` ist ein Merge-Ausschnitt für eine bestehende App. Das Secret `tailscale-authkey` zuerst im zuständigen Runtime-Secret-Store bereitstellen und vorhandene Ingress-/Registry-/Identitätskonfiguration erhalten. Der Proxy ist nur innerhalb derselben Replica erreichbar. `EmptyDir` verliert seinen Zustand bei Replica-Ersatz; für dieses Beispiel einen wiederverwendbaren ephemeren Auth-Key mit eingeschränktem Kundentag verwenden. Die Vorlage begrenzt sich auf ein Replikat. Sie ist nicht in Azure live abgenommen.

Jede Kundeninstanz erhält eine eigene Node-Identität und eigene Provider-Zugangsdaten. Persistenten Zustand niemals zwischen Kunden oder gleichzeitig laufenden Replikaten teilen. Bei horizontaler Skalierung benötigt jede Replica eine eigene ephemere Identität; die übrigen CSP-Supportgrenzen für Einzelprozess/Persistenz gelten weiterhin. Auth-Keys oder OAuth-Client-Secrets ausschließlich im Runtime-Secret-Store halten und Erneuerung sowie Node-Widerruf dem zuständigen Betrieb zuordnen. Workload Identity Federation ist eine mögliche separate Anmeldung für unterstützte Umgebungen; diese Vorlagen richten sie nicht ein.

## Prüfung vor Kundenfreigabe

Lokal decken Socket-Tests HTTP CONNECT, proxieseitige DNS-Auflösung, Ollama-NDJSON, OpenAI-/Azure-SSE, Abbruch, Fristablauf, getrennte Dispatcher und Wiederverbindung ab. Das ist kein Nachweis einer realen Tailnet-Verbindung oder eines Cloud-Rollouts.

Vor Live-Freigabe je Instanz den Zielnamen im Tailnet und den erlaubten Port prüfen, eine echte gestreamte Modellantwort senden und abbrechen, Start ohne Proxyverbindung sowie Wiederverbindung testen. Den Proxy aus einer fremden Instanz und von außen auf Unerreichbarkeit prüfen. Nach Neustart die richtige Node-Identität und Kundenabgrenzung belegen; Ablauf/Widerruf des Auth-Keys separat testen. Dabei weder Secrets noch Gesprächsinhalte protokollieren.

Quellen: [Tailscale Userspace Networking](https://tailscale.com/docs/concepts/userspace-networking), [Containerparameter](https://tailscale.com/docs/features/containers/docker/docker-params), [Workload Identity Federation](https://tailscale.com/docs/features/workload-identity-federation).
