# Changelog

## [2.0.2](https://github.com/kieksme/csp/compare/v2.0.1...v2.0.2) (2026-12-24)


### Bug Fixes

* **cli:** curl im API-Image optional (INSTALL_CURL=false) ([#181](https://github.com/kieksme/csp/issues/181)) ([17d22ab](https://github.com/kieksme/csp/commit/17d22ab3652da5674bb6538daabbc1ca5fc4e63d))

## [2.0.1](https://github.com/kieksme/csp/compare/v2.0.0...v2.0.1) (2026-12-24)


### Bug Fixes

* **release:** Tarball-Check gegen workspace-Bereiche, Erstpublish per pnpm dokumentieren ([#179](https://github.com/kieksme/csp/issues/179)) ([acfe4d9](https://github.com/kieksme/csp/commit/acfe4d9fa0cb2773bf7b55714be6366037bca853))

## [2.0.0](https://github.com/kieksme/csp/compare/v1.7.0...v2.0.0) (2026-12-24)


### ⚠ BREAKING CHANGES

* **admin:** CSP_ADMIN_REQUIRED_ROLE und CSP_ADMIN_ALLOWED_SUBJECTS entfallen ersatzlos; CSP_ADMIN_ROLE_MAP ist Pflicht außerhalb des Demo-Modus.
* **mcp:** /mcp gibt es nur noch mit installiertem Plugin @kieksme/csp-plugin-mcp; CSP_MCP_ENABLED wird nicht mehr gelesen.
* **support:** @kieksme/csp-core/support wurde entfernt; Importe wechseln auf @kieksme/csp-support.
* **sdk:** ctx.onDuty, ctx.tickets und ctx.authenticateChat wurden entfernt; Plugins verwenden ctx.capabilities.
* **sdk:** Externe Plugins müssen kind, provides und egress in cspPlugin ergänzen, sonst lehnt die CLI sie ab.

### Features

* **admin:** Rollen viewer, configurator und operator aus Gruppen abbilden ([#178](https://github.com/kieksme/csp/issues/178)) ([5a132d1](https://github.com/kieksme/csp/commit/5a132d1cfd41ac5a16650bf914576d106030a531))
* **docs:** README-Paketliste aus package.json erzeugen ([#172](https://github.com/kieksme/csp/issues/172)) ([0cb37d8](https://github.com/kieksme/csp/commit/0cb37d894756f6079e55fa072e48b90b8925e320))
* **mcp:** /mcp als Plugin @kieksme/csp-plugin-mcp, Werkzeuge deklarieren die Plugins ([#177](https://github.com/kieksme/csp/issues/177)) ([be8c870](https://github.com/kieksme/csp/commit/be8c8701f87d538930c3f552fcaee7538eae453d))
* **sdk:** Fähigkeiten-Registry ctx.capabilities statt Sonderfeldern ([#175](https://github.com/kieksme/csp/issues/175)) ([6ed0340](https://github.com/kieksme/csp/commit/6ed034066a8473af5ca786a1a59c75bc3ac7ee46))
* **sdk:** verbindliche Plugin-Manifestfelder kind, provides und egress ([#174](https://github.com/kieksme/csp/issues/174)) ([dfa3ef6](https://github.com/kieksme/csp/commit/dfa3ef6ec8491efc0dd4239998d686173a91e4e0))
* **support:** Support-Laufzeit als eigenes Paket @kieksme/csp-support ([#176](https://github.com/kieksme/csp/issues/176)) ([3e52797](https://github.com/kieksme/csp/commit/3e52797e66db9b07cc2eeae33178144197a4d959))

## [1.7.0](https://github.com/kieksme/csp/compare/v1.6.1...v1.7.0) (2026-12-23)


### Features

* **faq:** FAQ-Pflege mit Payload CMS einrichten ([#163](https://github.com/kieksme/csp/issues/163)) ([521307c](https://github.com/kieksme/csp/commit/521307c38796c98028d227b4966615795322b8a6))


### Bug Fixes

* **plugin-signl4:** leere Teamnamen abfangen und Avatar-Fallback ergänzen ([#170](https://github.com/kieksme/csp/issues/170)) ([642a9bf](https://github.com/kieksme/csp/commit/642a9bfbacaaba827f41edd4b809e426119ffb23))

## [1.6.1](https://github.com/kieksme/csp/compare/v1.6.0...v1.6.1) (2026-12-23)


### Bug Fixes

* **plugin-signl4:** userId bei Alert-Abfrage mitsenden und SIGNL4-Fehler loggen ([#169](https://github.com/kieksme/csp/issues/169)) ([cb00af1](https://github.com/kieksme/csp/commit/cb00af14b22c3e747f937c50a366f02de1ac5d32))
* **plugin-teams:** supportsChannelFeatures tier1 in Manifest-Vorlage ([#167](https://github.com/kieksme/csp/issues/167)) ([e2186a1](https://github.com/kieksme/csp/commit/e2186a1b74511750b546d698e6ee1e22de914cc0))

## [1.6.0](https://github.com/kieksme/csp/compare/v1.5.0...v1.6.0) (2026-12-17)


### Features

* **chat:** Service-Chat kompakter gestalten und direkten Support erklären ([#162](https://github.com/kieksme/csp/issues/162)) ([bcb33fe](https://github.com/kieksme/csp/commit/bcb33fece60b66465907e0585ac465d7ffa4b6f1))


### Bug Fixes

* **contact:** Telefonnummer auf der Hotline-Karte hervorheben ([#164](https://github.com/kieksme/csp/issues/164)) ([bdf5283](https://github.com/kieksme/csp/commit/bdf52835612361fe40958410966b453f354a1dee))

## [1.5.0](https://github.com/kieksme/csp/compare/v1.4.0...v1.5.0) (2026-12-15)


### Features

* **chat:** Chat-Eingabebereich als ein einziges abgerundetes Feld ([#144](https://github.com/kieksme/csp/issues/144)) ([deb68bf](https://github.com/kieksme/csp/commit/deb68bfca04d7494269150258171615187c09ff4))
* **chat:** Chat-Eingabefeld kompakter gestalten ([#149](https://github.com/kieksme/csp/issues/149)) ([ff2454d](https://github.com/kieksme/csp/commit/ff2454d84d5f08e31d1277c441bdf66c51f197b9))
* **chat:** Chat-Verlauf scrollt weich ans Ende ([#151](https://github.com/kieksme/csp/issues/151)) ([8e3fa2d](https://github.com/kieksme/csp/commit/8e3fa2daf4a04b9e7fef327da8732fe2234e2004))
* **kuma:** 24-Stunden-Verlauf für die Demo-Monitore im Statusbereich ([#153](https://github.com/kieksme/csp/issues/153)) ([434eafe](https://github.com/kieksme/csp/commit/434eafe18aed800d966d1893185b46a259eaf954))
* **kuma:** 90-Tage-Verlaufsband je Monitor ([#148](https://github.com/kieksme/csp/issues/148)) ([126a64d](https://github.com/kieksme/csp/commit/126a64d8e5b957e998234e0f0a7b6a2b63c17257))
* **kuma:** Tooltip mit Details an den Verlaufs-Datenpunkten ([#155](https://github.com/kieksme/csp/issues/155)) ([dfdfa7a](https://github.com/kieksme/csp/commit/dfdfa7a3806c6ae4d8b582eedcae18cccd85715a))


### Bug Fixes

* **test:** Composer-Browsertests in chat-design.spec.ts ([#157](https://github.com/kieksme/csp/issues/157)) ([7da6c0a](https://github.com/kieksme/csp/commit/7da6c0ab19883fcd823aa585badd05fe98eec9c1))

## [1.4.0](https://github.com/kieksme/csp/compare/v1.3.0...v1.4.0) (2026-12-13)


### Features

* **admin-chats:** Lesende Chats-Ansicht mit Live-Aktualisierung ([#137](https://github.com/kieksme/csp/issues/137)) ([4feb7e4](https://github.com/kieksme/csp/commit/4feb7e4e6ffbf3f810281962848779a93f9094c6))


### Bug Fixes

* **release:** npmjs-Pakete einzeln veröffentlichen, damit ein Fehler die übrigen nicht blockiert ([#142](https://github.com/kieksme/csp/issues/142)) ([92fbbcc](https://github.com/kieksme/csp/commit/92fbbcc0850d6b785432f3de5c3ac575a939630b))
* **release:** Versions-Pin in admin-topics-Test entfernen, der den Publish-Lauf blockiert ([#139](https://github.com/kieksme/csp/issues/139)) ([bd21504](https://github.com/kieksme/csp/commit/bd215045e74c56f20ce7d97790ced80e62d97440))

## [1.3.0](https://github.com/kieksme/csp/compare/v1.2.0...v1.3.0) (2026-12-13)


### Features

* **admin:** Browser-Modulvertrag – AdminBrowserPlugin, Export ./admin und Bundle-Trennung ([#128](https://github.com/kieksme/csp/issues/128)) ([b34dada](https://github.com/kieksme/csp/commit/b34dadaba84f2159fbb5c75a0d2f1c09dc93ad1a))
* **admin:** Plugin csp-plugin-admin-chats – Chats und KI-Anfragen persistieren, Admin-API ([#129](https://github.com/kieksme/csp/issues/129)) ([2ba088c](https://github.com/kieksme/csp/commit/2ba088c82e35669aebf432c9d58fe88d03aca59e))
* **admin:** Plugin csp-plugin-admin-tickets mit Provider-Schnittstelle und SIGNL4-Provider ([#134](https://github.com/kieksme/csp/issues/134)) ([5b96dcc](https://github.com/kieksme/csp/commit/5b96dcc033508ed155a0619979cd09eed5499289))
* **admin:** Plugin csp-plugin-admin-topics – trendende Themen per LLM-Klassifikation ([#135](https://github.com/kieksme/csp/issues/135)) ([fe144a3](https://github.com/kieksme/csp/commit/fe144a3a68308a3c3bd7eb48a80ab76ea0818844))
* **core:** add account menu, organization and demo user messages ([#136](https://github.com/kieksme/csp/issues/136)) ([69749ec](https://github.com/kieksme/csp/commit/69749ec19f3c29ffe9bace1618afc6a04f731c83))
* **kuma:** Admin-Teil im Plugin csp-plugin-kuma – Statusmonitor live im Admin-Portal ([#133](https://github.com/kieksme/csp/issues/133)) ([81897f9](https://github.com/kieksme/csp/commit/81897f906bb2dff576f6edce3951418bf94eabcb))

## [1.2.0](https://github.com/kieksme/csp/compare/v1.1.0...v1.2.0) (2026-12-10)


### Features

* **admin:** Admin-SPA unter /admin mit OIDC-Login (Code Flow + PKCE) und minimaler Shell ([#126](https://github.com/kieksme/csp/issues/126)) ([f25f3d2](https://github.com/kieksme/csp/commit/f25f3d2ed18c082822be560bd69021ff15e486c5))
* **admin:** AdminContext-Datenbank mit PostgreSQL-Pool und Migrationsrunner ([#124](https://github.com/kieksme/csp/issues/124)) ([f3d3d92](https://github.com/kieksme/csp/commit/f3d3d92c4ce933ff74e3de3bffdf3b26e8eafc4f))
* **admin:** Plugin admin-realtime mit WebSocket-Hub unter /admin/ws ([#127](https://github.com/kieksme/csp/issues/127)) ([aec9688](https://github.com/kieksme/csp/commit/aec96881b92a2139cd1338d20d649a67857ffaa3))
* **admin:** Plugin csp-plugin-admin mit geschützter API unter /admin/api/v1 ([#120](https://github.com/kieksme/csp/issues/120)) ([4a805ab](https://github.com/kieksme/csp/commit/4a805ab066c6520155f4313a732bb0a0c6b4b460))

## [1.1.0](https://github.com/kieksme/csp/compare/v1.0.0...v1.1.0) (2026-12-09)


### Features

* **chat:** MCP-Server-Tools und MCP Apps im KI-Chat ([#102](https://github.com/kieksme/csp/issues/102)) ([5a24ef5](https://github.com/kieksme/csp/commit/5a24ef5a1bc5a626e898be742d4afbc9973f1668))
* **chat:** Referenzquellen standardmäßig einklappen ([#103](https://github.com/kieksme/csp/issues/103)) ([d1c3194](https://github.com/kieksme/csp/commit/d1c3194db58d32442cee8ba4f7049fd3ed3de1b8))
* **cli:** Web-Port von csp dev per CSP_WEB_PORT konfigurierbar ([#104](https://github.com/kieksme/csp/issues/104)) ([#105](https://github.com/kieksme/csp/issues/105)) ([557abba](https://github.com/kieksme/csp/commit/557abbaaf86ff81b411279428e6c61ae04568b8d))
* **core:** Abmelden als Icon-Button neben dem Theme-Schalter im Konto-Menü ([#100](https://github.com/kieksme/csp/issues/100)) ([4572672](https://github.com/kieksme/csp/commit/4572672b24e3627561544b03a2f5b73efc8d5508))

## [1.0.0](https://github.com/kieksme/csp/compare/v0.21.0...v1.0.0) (2026-12-09)


### ⚠ BREAKING CHANGES

* relicense from MIT to GPL-3.0-only ([#99](https://github.com/kieksme/csp/issues/99))

### Reverts

* **release:** npmjs-Releases per Trusted Publishing (OIDC) zurücknehmen ([#97](https://github.com/kieksme/csp/issues/97)) ([8ed1c82](https://github.com/kieksme/csp/commit/8ed1c82d656ebd2d8e7919ba7c6af5c996a348da))


### Miscellaneous Chores

* relicense from MIT to GPL-3.0-only ([#99](https://github.com/kieksme/csp/issues/99)) ([26dcb7b](https://github.com/kieksme/csp/commit/26dcb7b426207a5455b64f3f99bc7f03f6594729))

## [0.21.0](https://github.com/kieksme/csp/compare/v0.20.0...v0.21.0) (2026-12-09)


### Features

* **cli:** CLI-README und farbige Terminal-Ausgabe mit CSP-ASCII-Logo ([#93](https://github.com/kieksme/csp/issues/93)) ([eef0f73](https://github.com/kieksme/csp/commit/eef0f73e5f62f93880596075300ab90893f1e940))
* **release:** npmjs-Releases per Trusted Publishing (OIDC) ([#96](https://github.com/kieksme/csp/issues/96)) ([d5ffecb](https://github.com/kieksme/csp/commit/d5ffecbf48491339c9c8c18c4621796bfa9babcd))


### Bug Fixes

* **release:** Diagnose npm publishing authentication failures ([#94](https://github.com/kieksme/csp/issues/94)) ([4595e6d](https://github.com/kieksme/csp/commit/4595e6dafdadd273d477f2363f69d3765e0eaf46))

## [0.20.0](https://github.com/kieksme/csp/compare/v0.19.0...v0.20.0) (2026-12-09)


### Features

* **chat:** Enter sendet, Shift+Enter bricht um ([#88](https://github.com/kieksme/csp/issues/88)) ([77c785d](https://github.com/kieksme/csp/commit/77c785d2576fd7eae75cb483a19809ce9a23df04))
* **chat:** support private providers through an instance proxy ([#84](https://github.com/kieksme/csp/issues/84)) ([ecaa279](https://github.com/kieksme/csp/commit/ecaa2794314c34696518e025eaac425d828e5b69))
* **sdk:** Mehrsprachigkeit de-Sie, de-Du, en in allen Modulen ([#89](https://github.com/kieksme/csp/issues/89)) ([2a778fb](https://github.com/kieksme/csp/commit/2a778fb9a380f13afe9b115f912a24e472bc75de))

## [0.19.0](https://github.com/kieksme/csp/compare/v0.18.0...v0.19.0) (2026-11-30)


### Features

* **apm:** add OpenTelemetry OTLP instrumentation for CSP APIs ([#79](https://github.com/kieksme/csp/issues/79)) ([355479f](https://github.com/kieksme/csp/commit/355479f53c8b85bcb5d5195d6718009e2d766053))

## [0.18.0](https://github.com/kieksme/csp/compare/v0.17.0...v0.18.0) (2026-11-16)


### Features

* **portal:** show round account avatar with sign-out in the header ([#80](https://github.com/kieksme/csp/issues/80)) ([1ae624e](https://github.com/kieksme/csp/commit/1ae624ebbde2dad918d970019a6b55f633ae5679))

## [0.17.0](https://github.com/kieksme/csp/compare/v0.16.0...v0.17.0) (2026-10-31)


### Features

* **datadog:** WebMCP-Tools für Bereitschaft, Monitore, SLOs und Cases ([#75](https://github.com/kieksme/csp/issues/75)) ([7bd0a41](https://github.com/kieksme/csp/commit/7bd0a419ebc8883ed39c64a26f8d67ebd8d6e725))
* **mcp:** expose public backend capabilities to external agents ([#74](https://github.com/kieksme/csp/issues/74)) ([8da6ea1](https://github.com/kieksme/csp/commit/8da6ea16b1c7912e9be8e56fce2e42f910025684))

## [0.16.0](https://github.com/kieksme/csp/compare/v0.15.1...v0.16.0) (2026-10-27)


### Features

* **security:** disable search indexing across portal builds ([#76](https://github.com/kieksme/csp/issues/76)) ([cebb49c](https://github.com/kieksme/csp/commit/cebb49ccf1a69d2e28a66e64e907011f2b51716d))

## [0.15.1](https://github.com/kieksme/csp/compare/v0.15.0...v0.15.1) (2026-10-16)


### Bug Fixes

* **swetrix:** count repeated portal visits ([#72](https://github.com/kieksme/csp/issues/72)) ([a9346e3](https://github.com/kieksme/csp/commit/a9346e3d9f6d9292d268ff33045da63ee83694da))

## [0.15.0](https://github.com/kieksme/csp/compare/v0.14.1...v0.15.0) (2026-10-16)


### Features

* **swetrix:** add anonymous portal analytics plugin ([#70](https://github.com/kieksme/csp/issues/70)) ([2d71d00](https://github.com/kieksme/csp/commit/2d71d00e787e8035993b05d645e9b4656977160d))

## [0.14.1](https://github.com/kieksme/csp/compare/v0.14.0...v0.14.1) (2026-10-16)


### Bug Fixes

* **datadog:** accept live API responses and one-based pages ([#68](https://github.com/kieksme/csp/issues/68)) ([067d9ac](https://github.com/kieksme/csp/commit/067d9ac6c3c8224323eac43f35491b3b00078383))

## [0.14.0](https://github.com/kieksme/csp/compare/v0.13.4...v0.14.0) (2026-10-15)


### Features

* **datadog:** add cases health SLOs and on-call plugin ([#65](https://github.com/kieksme/csp/issues/65)) ([7cc8977](https://github.com/kieksme/csp/commit/7cc897710c3bbdb7431d0598a0d43c908b024733))

## [0.13.4](https://github.com/kieksme/csp/compare/v0.13.3...v0.13.4) (2026-10-12)


### Bug Fixes

* **support:** use robot emoji for channel assistant replies ([#63](https://github.com/kieksme/csp/issues/63)) ([5f89426](https://github.com/kieksme/csp/commit/5f89426437e8fb2b2d1cc98faa10491dfa45602e))

## [0.13.3](https://github.com/kieksme/csp/compare/v0.13.2...v0.13.3) (2026-10-12)


### Bug Fixes

* **chat:** compact composer and align input controls ([#61](https://github.com/kieksme/csp/issues/61)) ([f5649d2](https://github.com/kieksme/csp/commit/f5649d2e38e7f24602aa38e21b13064fc75445be))

## [0.13.2](https://github.com/kieksme/csp/compare/v0.13.1...v0.13.2) (2026-10-12)


### Bug Fixes

* **chat:** place microphone beside send in composer toolbar ([#59](https://github.com/kieksme/csp/issues/59)) ([98be419](https://github.com/kieksme/csp/commit/98be4197038f8a864392101f027359c6f1082678))

## [0.13.1](https://github.com/kieksme/csp/compare/v0.13.0...v0.13.1) (2026-10-12)


### Bug Fixes

* **chat:** compact dictation and support controls ([#57](https://github.com/kieksme/csp/issues/57)) ([4d444c5](https://github.com/kieksme/csp/commit/4d444c5e77078655f1198b1b4804536c69eb3ad7))

## [0.13.0](https://github.com/kieksme/csp/compare/v0.12.1...v0.13.0) (2026-10-12)


### Features

* **chat:** refine service chat layout and speaker hierarchy ([#55](https://github.com/kieksme/csp/issues/55)) ([d219e5f](https://github.com/kieksme/csp/commit/d219e5f390a34bdae71582f4c1875409af393b3f))

## [0.12.1](https://github.com/kieksme/csp/compare/v0.12.0...v0.12.1) (2026-10-12)


### Bug Fixes

* **support:** refresh request notifications after takeover and closure ([#53](https://github.com/kieksme/csp/issues/53)) ([8fba2d0](https://github.com/kieksme/csp/commit/8fba2d0a827f936fe3f8e8ce81e865cd989fa987))

## [0.12.0](https://github.com/kieksme/csp/compare/v0.11.0...v0.12.0) (2026-10-12)


### Features

* **chat:** add dictation, scrolling and human support requests ([#51](https://github.com/kieksme/csp/issues/51)) ([3ae98fa](https://github.com/kieksme/csp/commit/3ae98fa10e1553869c5377c536b02633f60afd4f))

## [0.11.0](https://github.com/kieksme/csp/compare/v0.10.1...v0.11.0) (2026-10-12)


### Features

* **support:** add problem resolution, clarification and bot avatars ([#50](https://github.com/kieksme/csp/issues/50)) ([5941337](https://github.com/kieksme/csp/commit/59413370e0fb8a7a4da1df2aa8f376c58172f561))
* **telegram:** add persistent portal support transport ([#39](https://github.com/kieksme/csp/issues/39)) ([d89a483](https://github.com/kieksme/csp/commit/d89a483c1b30f18e736bbed31bc4dcf62c135125))

## [0.10.1](https://github.com/kieksme/csp/compare/v0.10.0...v0.10.1) (2026-10-11)


### Bug Fixes

* **slack:** validate real API responses and read requests ([#37](https://github.com/kieksme/csp/issues/37)) ([0863fcc](https://github.com/kieksme/csp/commit/0863fccc5706e9c8179b52f5f01500da20fdaf5d))

## [0.10.0](https://github.com/kieksme/csp/compare/v0.9.0...v0.10.0) (2026-10-11)


### Features

* **slack:** support anonymous portal conversations ([#35](https://github.com/kieksme/csp/issues/35)) ([622a150](https://github.com/kieksme/csp/commit/622a150915e57b25e41ea6568a8acf2d56415ec9))

## [0.9.0](https://github.com/kieksme/csp/compare/v0.8.0...v0.9.0) (2026-10-11)


### Features

* **slack:** add channel-based human support ([#33](https://github.com/kieksme/csp/issues/33)) ([38ad2dc](https://github.com/kieksme/csp/commit/38ad2dc5222e03b053e8c19e41d97d6b642663b3))
* WebMCP-Tools für Browser-Agenten pro Plugin ([#26](https://github.com/kieksme/csp/issues/26)) ([b6b59f9](https://github.com/kieksme/csp/commit/b6b59f920061f6b70bfca505cdadefb7cd690d24))


### Bug Fixes

* **slack:** align test fixture with current SDK version ([#34](https://github.com/kieksme/csp/issues/34)) ([a4ca615](https://github.com/kieksme/csp/commit/a4ca615b92ac0229e4f0d89a24b19471a9539322))

## [0.8.0](https://github.com/kieksme/csp/compare/v0.7.0...v0.8.0) (2026-10-10)


### Features

* **teams:** reuse portal login and authorize support with team-scoped consent ([#29](https://github.com/kieksme/csp/issues/29)) ([da4be89](https://github.com/kieksme/csp/commit/da4be89eff21a7a2009b644647580d1e3301411a))


### Bug Fixes

* **cli:** support HTTP healthchecks in customer API images ([#25](https://github.com/kieksme/csp/issues/25)) ([1f75546](https://github.com/kieksme/csp/commit/1f755464d4c2c2475585178605db19e4a400b50f))

## [0.7.0](https://github.com/kieksme/csp/compare/v0.6.1...v0.7.0) (2026-10-10)


### Features

* **chat:** answer as the current on-duty responder ([784a3a3](https://github.com/kieksme/csp/commit/784a3a373ee29ef03579be22b8ddaf48cef030d7))
* **portal:** refine service header and chat interaction ([9dc2ebe](https://github.com/kieksme/csp/commit/9dc2ebef91dba3544013f53542ee0ce584dd6711))
* **teams:** add portal monitoring and human support handoff ([2131cae](https://github.com/kieksme/csp/commit/2131cae6d4d135d9ef54797fa14b3cbf54206ce8))


### Bug Fixes

* **chat:** clarify assistant identity and support scope ([#27](https://github.com/kieksme/csp/issues/27)) ([07f9633](https://github.com/kieksme/csp/commit/07f9633edff1c7b0641f83ea26f5b7c368971ba9))

## [0.6.1](https://github.com/kieksme/csp/compare/v0.6.0...v0.6.1) (2026-10-08)


### Bug Fixes

* **portal:** preserve customer identity beside compact duty greeting ([#19](https://github.com/kieksme/csp/issues/19)) ([e4de198](https://github.com/kieksme/csp/commit/e4de19849b3d0b48dafd9f804b9291c310d57d99))

## [0.6.0](https://github.com/kieksme/csp/compare/v0.5.0...v0.6.0) (2026-10-08)


### Features

* **portal:** show on-duty person and next shift in service header ([#17](https://github.com/kieksme/csp/issues/17)) ([13e8f5c](https://github.com/kieksme/csp/commit/13e8f5cdf01210359c00bf418cb7419144e82aec))

## [0.5.0](https://github.com/kieksme/csp/compare/v0.4.0...v0.5.0) (2026-10-07)


### Features

* migrate portal styles to Tailwind with instance design tokens ([59feef3](https://github.com/kieksme/csp/commit/59feef3dad0fcf7d383643e1dec533f21e4f6194))
* use Tailwind utility classes directly in portal and plugin JSX ([9cda257](https://github.com/kieksme/csp/commit/9cda25756bf6d2a4a8c2e0a6e2b345ab3f2976ec))

## [0.4.0](https://github.com/kieksme/csp/compare/v0.3.0...v0.4.0) (2026-10-07)


### Features

* configure customer instances through shared CSP runtime ([f67b7ef](https://github.com/kieksme/csp/commit/f67b7efe8522a984e8973a2d2c8ca623c257607d))
* configure customer instances through shared CSP runtime ([02d4c28](https://github.com/kieksme/csp/commit/02d4c283d583d712e06be8c378ae405b277d33d9))
* **docs:** document project and mirror releases to wiki ([6bda7fb](https://github.com/kieksme/csp/commit/6bda7fba0cc3ae164e5d4b8e72ea98a03e46ad4b))
* **docs:** Projektdokumentation und Wiki-Spiegelung nach Releases ([86c708b](https://github.com/kieksme/csp/commit/86c708b08ff5d80e45c5c7c6d3e654bd79da3b1e))


### Bug Fixes

* build the template API image through the shared CLI ([a701725](https://github.com/kieksme/csp/commit/a701725ba90f61083289ea215388208e3c18482c))
* **docs:** use automatic GitHub token for wiki sync ([9aa7528](https://github.com/kieksme/csp/commit/9aa75284d89b36f1440c4888c1afed5f35796e11))
* keep API package imports intact in workspace production builds ([a5b16d3](https://github.com/kieksme/csp/commit/a5b16d3aed0e54cbb9024d1181485be648fd1d71))
* **release:** link published packages and show build status ([21f1ccf](https://github.com/kieksme/csp/commit/21f1ccfe3bf661cdcb0d03fb70c703b776714a5a))
* **release:** link published packages and show build status ([6a76d82](https://github.com/kieksme/csp/commit/6a76d82f748dd07a28b2373418591940fa388ab8))

## [0.3.0](https://github.com/kieksme/csp/compare/v0.2.1...v0.3.0) (2026-10-06)


### Features

* **release:** publish @kieksme/csp-* to npmjs and GitHub Packages ([eb59fb2](https://github.com/kieksme/csp/commit/eb59fb2495d140a21bd23a9ec100c3d3070cfb0a))
* **release:** publish packages to GitHub Packages and npmjs ([e0d6d72](https://github.com/kieksme/csp/commit/e0d6d72d0ec58fc90f732f12137402857a48649c))


### Bug Fixes

* **release:** use repository secret NPM_AUTH_TOKEN ([dc4fe87](https://github.com/kieksme/csp/commit/dc4fe87b76161a41a68c64f00db7229363fab443))

## [0.2.1](https://github.com/kieksme/csp/compare/v0.2.0...v0.2.1) (2026-10-06)


### Bug Fixes

* **release:** unblock npm publishing under @kieksme/csp- ([724364c](https://github.com/kieksme/csp/commit/724364ce18f86484118f536660fd97e1fd71a87d))
* **release:** unblock npm publishing under kieksme scope ([5be748a](https://github.com/kieksme/csp/commit/5be748a2f724e998803f693575953b02b7ddd47a))

## [0.2.0](https://github.com/kieksme/customer-service-portal/compare/v0.1.0...v0.2.0) (2026-10-06)


### Features

* **portal:** add generic customer service platform and plugin SDK ([b2643e5](https://github.com/kieksme/customer-service-portal/commit/b2643e5a61e4365f12095fab360040f4003ca673))
* **portal:** generic customer service platform with plugin SDK ([a4301ff](https://github.com/kieksme/customer-service-portal/commit/a4301ff06460718aa06c47422768fa972ff6d57a))
* **release:** publish all packages with Release Please ([9516f11](https://github.com/kieksme/customer-service-portal/commit/9516f114e0cfd2414c3d270dd7c7398262a7407b))
* **release:** publish all packages with Release Please ([8b35877](https://github.com/kieksme/customer-service-portal/commit/8b358772bb176e57815681545d64756b6ab49c26))
