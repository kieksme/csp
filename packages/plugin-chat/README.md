# @kieksme/csp-plugin-chat

Part of the Customer Service Portal. See the product README and docs/plugin-sdk.md for configuration and usage.

The compact Service Chat header keeps the status and contact guidance visible. In AI-only chat, visitors write to the digital assistant for automated replies. They can call the hotline directly to speak to someone. The assistant stays available between shifts. See [the header contract](../../docs/plugin-sdk.md#persönlicher-header).

For local provider testing, set `CSP_DEMO=true` and `CSP_CHAT_DEMO=false`: portal sources remain synthetic while the configured provider streams real answers. Without `CSP_CHAT_DEMO`, the chat inherits the global demo mode. Model/provider configuration is required for real chat. See [configuration](../../docs/configuration.md#ki-provider).

Langsame lokale Modelle können mit der Runtime-Variable `CSP_CHAT_TIMEOUT_MS` mehr Antwortzeit erhalten (Standard `60000`, Bereich `1000`–`300000` ms).

Send a message with Enter or the send button. Shift + Enter inserts a line break. The hint reads “Enter zum Senden, Shift+Enter für neue Zeile”. The text field, the microphone and the Send button form a single rounded container with one border and sit in one row while the field is empty; the field grows up to 180 px and the buttons stay at the bottom right. The shortcut hint is visually hidden and only available to assistive technology through `aria-describedby`. Send is a round icon-only button with the accessible name “Senden” (support chat) or “Frage senden” (assistant chat). Blank messages and shortcuts during an active reply do not send.

The input starts with one text row and automatically grows with wrapped text or line breaks. It shrinks when text is removed or sent and adjusts when its width changes.

The chat input receives focus automatically when the page loads.

Chat-Antworten sprechen in Ich-Form als digitaler Assistent der aktuellen Bereitschaftsperson; die Beschriftung lautet „Digitaler Assistent von …“. Passende Support-Antworten bieten belegte Kontakte zur Person oder zum Support-Team an, ohne persönliche Handlungen zu behaupten. Ohne bestätigte Bereitschaft antwortet das Service-Team. Dienststatus wird nur für passende Monitore bestätigt; Ticketquellen werden als direkte Links angezeigt. Die Quellen einer Antwort stehen in einem standardmäßig eingeklappten Block „Referenzquellen (n)“. Details: [Chat-Vertrag](../../docs/plugin-sdk.md#persönliche-chat-antworten).

Der Assistent unterscheidet das Unternehmen von seinem Serviceportal: „Serviceportal von Thinkport“ statt „Thinkport ist ein Serviceportal“. Aussagen über Funktionen stammen ausschließlich aus den vorhandenen Portalquellen.

Der System-Prompt begrenzt den Chat auf Support und Portalbedienung. Fachfremde Aufgaben werden kurz zum Support-Zweck zurückgeführt; unklare Anliegen werden durch eine Rückfrage eingeordnet.

Optional persisted conversations and real human support are available through the Teams plugin. The UI uses `chatSupport` from the public profile and identifies real support separately from the digital assistant. See [Teams support](../../docs/teams-support.md).

For portals with an existing same-origin authenticated gateway, set `chatSupport.auth` to `session` to reuse the login without browser tokens. The API still requires a validated delegated access token supplied by the internal gateway. See [Teams support](../../docs/teams-support.md#vorhandene-portal-anmeldung-verwenden).

Signed-in users (`msal`, `session`) get a round avatar in the portal header whose menu holds the theme switch and a sign-out icon button, published via `publishAccount` from `@kieksme/csp-sdk/browser`; for `session`, set `chatSupport.logoutUrl` to enable sign-out. See [Konto-Avatar und Abmelden](../../docs/teams-support.md#konto-avatar-und-abmelden-im-header).

WebMCP tool: `chat_ask` streams one answer from `POST /api/v1/chat` and returns text, responder and sources. It changes no data but uses the chat rate limit and provider quota, so it is not marked read-only. See [WebMCP](../../docs/webmcp.md).

Users can mark a chat **Problem gelöst** and start a new chat afterward. With a support transport this is an authenticated, persisted owner action, interrupting generation and updating the channel card; without a transport it applies to the current browser chat only. A resolved conversation is distinct from an ordinary closure.

The assistant asks one short clarifying question for vague requests (for example “Hallo, meine Email”) before offering tickets. It uses supplied help/status facts and reserves ticket links for escalation or an explicit ticket request. Model behaviour requires a real-provider acceptance test.

Long histories follow new messages while the visitor reads at the bottom; scrolling up preserves the reading position and offers **Neue Nachrichten ↓**. Real OpenAI providers expose editable dictation through the server-only transcription API. With a support transport, the initial hint by the composer explains that sending a message starts with the digital assistant. **Ich möchte mit einer echten Person sprechen** also works with an empty field and stays available during the bot conversation. The request queues a persistent notification and pauses the bot while the team takes over. The waiting status distinguishes pending notification, successful delivery and delayed delivery. The named support status appears after takeover. The header names the configured sharing channel or explains that the support demo does not forward messages. See [chat behaviour and APIs](../../docs/chat.md) and [runtime options](../../docs/configuration.md#spracheingabe-und-supportanfragen).

Both chat modes share a service-chat header and composer. Visitor messages align to the right, assistant and human replies to the left with visible sender labels. Customer theme colours, dark mode and mobile layouts apply throughout. See [chat design](../../docs/chat.md#gestaltung).

Dictation uses an icon-only microphone button with the accessible name and tooltip “Nachricht diktieren”. The microphone sits in the same row as the text field, directly before the round Send button. All composer buttons stay in one row with a 44 × 44 px touch target. Stop and cancel use accessible icons during recording. Its privacy notice stays visible underneath the row, inside the container.

Private providers can use `CSP_CHAT_PROXY_URL` (API runtime only, optional internal HTTP proxy origin). It covers Responses/NDJSON streaming and OpenAI dictation with the existing cancellation/deadline limits. There is no direct fallback when the proxy fails. See [Tailscale networking and deployment examples](../../docs/tailscale.md).
