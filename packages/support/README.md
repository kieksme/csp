# @kieksme/csp-support

Server library for the support chat. It is not a plugin and has no browser entry point.

It shares authenticated conversation ownership (Entra login or anonymous sessions), persistence (Postgres or memory), streaming and human takeover between the support transports `@kieksme/csp-plugin-teams`, `@kieksme/csp-plugin-slack` and `@kieksme/csp-plugin-telegram`. Exactly one transport is active per instance. The runtime offers the capability `chat-auth` through `ctx.capabilities`.

See [Slack support](../../docs/slack-support.md), [Teams support](../../docs/teams-support.md) and [Telegram support](../../docs/telegram-support.md).
