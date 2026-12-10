# Kundeninstanz

Kopiere `.env.example` nach `.env`, konfiguriere Branding und Provider, dann `pnpm install`, `pnpm build` und `pnpm start:api`. `pnpm dev` startet das Frontend. Die mitgelieferte Entwicklungskonfiguration ist eine synthetische Demo. Die Demo-App enthält das Admin-Plugin und startet deshalb nur mit `CSP_DEMO=true` (synthetischer Demo-Login, nie in Produktion) oder mit vollständiger `CSP_ADMIN_OIDC_*`-Konfiguration (siehe `.env.example` und [Admin-Plugin](../../docs/admin.md)). Für Produktivbetrieb gilt `CSP_DEMO=false` mit OIDC-Konfiguration. Die Admin-Oberfläche liegt im API-Prozess unter `/admin` (nach `pnpm build`, lokal `http://localhost:3001/admin`). Weitere Plugins: `pnpm dlx @kieksme/csp-cli plugin add @kieksme/csp-plugin-signl4`.

Die lokale Entwicklungs-API stellt `/mcp` über Streamable HTTP bereit. [Nutzeranleitung](../../docs/mcp-client.md).
