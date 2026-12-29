# Kiwi Bot K770 Community

Kiwi answers questions in WhatsApp groups, recalls discussions, searches the CK catalog and the public web, and prepares weekly AI news. The Hebrew admin panel controls each group. This private source snapshot includes the schema, tests, assets and deployment files. Production records, administrator credentials and linked devices stay on the original installation.

## Run a clean copy

Use Node.js 22.16 or newer on the Node 22 line. Run these commands in the repository root.

```sh
npm ci
npm test
npm run setup
npm start
```

Check [health](http://127.0.0.1:7700/healthz) and open the [panel](http://127.0.0.1:7700/). Setup generates a unique ADMIN_TOKEN in the local .env file. Keep it private. The [README](README.md) explains two-administrator access. Leave WhatsApp disconnected during development. Tests use simulated messaging.

## Code map

| Files under src | Responsibility |
| --- | --- |
| main.js, admin.js, access.js, settings.js, policy.js | Boot, HTTP endpoints, authentication, per-group switches and scheduling |
| connection.js, bot.js, relay.js | Baileys device pairing, incoming messages, routing, delivery and optional relay |
| memory.js, store.js, dialogue.js | Thread ancestry, speaker context, retention, SQLite schema, writing and revision requests |
| personal.js, knowledge.js, web.js | ChatGPT subscription, optional API provider, usage limits, summaries and live search |
| ck.js, site-brain.js | Public CK items, MCP connection lookup, site synchronization and removals |
| news.js, watch.js | Source monitoring, verification and weekly edition |

The public directory holds the Hebrew interface and assets. The ops directory contains setup, password, backup and service utilities. Run test/kiwi.test.js through npm test. For integration details read [site and providers](docs/Integrations.md), [memory](docs/Memory.md), [weekly news](docs/News-Brain.md) and the [admin guide](docs/Kiwi-Admin.pdf). Earlier screenshots and examples illustrate the UI. Check the current source for behavior.

## Configuration and services

- Start from .env.example through setup. ADMIN_HASHES is filled by ops/passwords.js. PORT and BIND control the listener. DATA_DIR defaults to ./data. Local settings.json overrides environment values.
- Pair a separate test number through the panel for integration testing. Enable only a dedicated test group. Never run two copies with the same WhatsApp session.
- Sign in to ChatGPT through the panel and explicitly select the group provider. This version requests gpt-6.1-sol with high effort and checks the resolved model. It requires matching account access. The subscription path has no automatic paid API fallback. DAILY_CALLS limits usage.
- In the panel, web enables search and autoWeb enables automatic lookup with the subscription. TAVILY_KEY is optional for the separate search provider. AI_KEY, AI_BASE, AI_MODEL and voice settings apply to the separate API path.
- Configure the CK catalog origin https://ai.ckdigital360.co.il and CK_SITE_MCP_KEY for live lookup. For push synchronization see [site instructions](docs/Claude-Kiwi.txt). GUIDES_* configures the alternative guide provider. AGENT_*, EVENT_* and RELAY_* are optional integrations.
- The weekly edition runs on Saturday at 22:00 Israel time when enabled. Confirm group selections and schedules before enabling outbound messages.

## Deployment and recovery

The existing environment uses Hostinger, Docker Compose and HTTPS at kiwi.getsystms.com. Hosting, DNS, subscription ownership, costs and access are managed separately. No ownership transfer is included. Git push alone does not deploy this service.

On a new Linux host install Docker with Compose and run bash deploy.sh in a dedicated directory. Keep port 7700 on loopback. Follow the reverse proxy and webhook instructions in README.md. Check docker compose ps and the health endpoint. Do not point a development copy at production DNS.

The app creates kiwi.sqlite and auth.sqlite automatically. Compose uses a persistent state volume. Run docker compose exec kiwi node ops/backup.js after pausing activity. Secure both databases, local settings and environment separately. Stop the app before restoration, preserve the previous volume and verify ownership before restarting. Reauthenticate ChatGPT and WhatsApp as needed. Never commit backups, tokens or device sessions.

## Distribution

See [Logan license](docs/Logan-LICENSE) and the dependency versions in package-lock.json. Third-party licensing and rights to redistribute fonts and branded assets should be checked before public release.
