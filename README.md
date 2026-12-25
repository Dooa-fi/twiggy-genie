# Twiggy Genie

Order food through an MCP client or the built-in chat. The dataset has 120 restaurants and 3,000 dishes across six cities. Orders are simulated and no payments are collected.

**Try it** with a vegetarian profile in Bengaluru, a peanut allergy and a ₹500 budget. Ask for “something spicy under ₹300 in 30 minutes”, then “make it two”. Check the updated total and address before saying yes. The confirmation belongs to that preview. For a large order or a saved budget overrun, the first yes places nothing and the app asks again.

[Architecture and walkthrough](ARCHITECTURE.md) covers the code paths, data model, and trust boundaries.

## Run locally

Use Node 24, npm and Docker Desktop with Compose. In the project directory, run these commands on first install.

```bash
npm ci
npm run setup:local
```

The setup command creates a private `.env` with a random `BETTER_AUTH_SECRET` if neither env file exists. It preserves existing files. Leave `DATABASE_URL` blank for Docker. Setup starts Docker Desktop if needed, waits for Postgres on `127.0.0.1:5433`, migrates the schema and seeds the catalogue and three demo accounts. You can rerun it after restarting Docker.

Set `SARVAM_API_KEY` in `.env` for chat, transcription and speech. Keep the auth secret. Both values belong on the server. Your shell and `.env.local` take priority over `.env`. If you copied `.env.example` manually, set `BETTER_AUTH_SECRET` to a fresh value from `openssl rand -base64 32`.

```bash
npm run sarvam
npm run dev
```

`npm run sarvam` makes one short chat request using the same adapter as Genie. It runs independently of Docker and requires no global CLI. The commerce API and MCP work without a model key. Use the development login shortcut for Asha or create an account at [localhost](http://localhost:3000).

For hosted Postgres, set `DATABASE_URL` and use `npm run db:setup` in place of `setup:local`. Hosted setup skips the demo accounts.

If npm reports `uv_cwd`, open a new terminal, run `cd ~`, then change back into the project directory. Confirm `node -p 'process.cwd()'` prints the project path. If macOS refuses access to the Desktop, check the terminal app's Desktop Folder access under System Settings → Privacy & Security → Files & Folders.

## PostgreSQL storage

The database is separate from the app. Docker Compose runs Postgres 17 in the `db` service. The named volume `twiggy-db` is mounted at `/var/lib/postgresql/data` inside that container. Compose can prefix its name with the project name. Keep this volume when stopping the app. Removing it deletes the local database.

- Connect a database client to `127.0.0.1:5433`. Local database, user and password are each `twiggy`.
- Connection pool and schema live in [src/db](src/db). SQL migrations live in [drizzle](drizzle). [scripts/setup-db.ts](scripts/setup-db.ts) loads the catalogue.
- Inspect the service with `docker compose ps db` or connect with `docker compose exec db psql -U twiggy -d twiggy`.
- To use a separate Postgres instance, set `DATABASE_URL` in `.env.local`, run `npm run db:setup` against that instance and restart Next.js. This loads the catalogue without copying local accounts or order history. Remove that override to return to Docker.

## Test voice

Set `SARVAM_API_KEY` in the root `.env` and restart the server. Sign in, leave the composer empty, then open **MCP → API routes → Test voice**. The demo spends speech and chat credits. It generates a sample MP3, plays it, transcribes it, checks for “Show me my cart”, sends the recognised request to Genie and plays the reply. The demo never opens the microphone.

**Sarvam Live** uses a managed browser voice call when the Indus environment variables are set. See [setup and tool configuration](docs/sarvam-voice.md). The signed-in website opens a short-lived call at `/api/voice/sarvam`. Indus calls `/api/voice/sarvam/tool` with a separate secret and the call's opaque ID. Twiggy executes MCP tools and checks checkout approval against the saved transcript. Without the managed credentials, Talk uses the standard Sarvam speech pipeline.

**Optional Deepgram Talk** uses a continuous Voice Agent WebSocket with Flux multilingual recognition (English and Hindi hints), hosted GPT-4.1 mini and Aura-2 English replies. The mic starts buffering on device while the session connects. Set `ENABLE_DEEPGRAM=true` and `DEEPGRAM_API_KEY` in the root `.env` to a Deepgram Member key with access to `POST /v1/auth/grant`. Restart Next.js, sign in and choose Deepgram beside Talk. The browser receives a temporary credential. A 403 on grant means the key may support server calls but cannot create browser sessions. Keep the permanent key server-side. Set a project spending cap before sharing the app. Calls pause after five minutes. Resume opens a new connection.

Deepgram receives microphone audio, recent conversation text, relevant preferences, current cart context and tool results for the voice call. Twiggy executes the same MCP tools on the server. It checks new approval against server history, including the second approval above ₹2,000. Dictation and typed chat use Sarvam. Test voice generates the sample with Sarvam, then uses the standard speech pipeline unless Deepgram is explicitly selected. Choose Sarvam for Hindi or Hinglish.

**Sarvam Talk** opens a hands-free conversation. Speak over a reply to interrupt it. The mic stays open during playback with browser echo cancellation. Use headphones if speaker echo cuts Genie off. A pause of about 0.84 seconds ends your phrase. Talk starts transcription after 0.36 seconds of silence, discarding that transcript if speech resumes. This can cost one extra upload per turn. For longer phrases, up to three additional Sarvam requests show provisional captions. Only the final transcript goes to chat. Tool calls run in sequence. Say “add the first one”, review the cart, then confirm with “yes” or decline with “no”. The mic button in Talk discards the current recording and mutes the mic. Silence for 18 seconds outside playback also pauses it. End, Escape or hiding the tab ends the session. Speech uses Sarvam credits.

The separate **mic icon** starts manual dictation. **Stop** transcribes for editing, **Send** transcribes and sends, and **×** discards the recording. Recordings over 28 seconds are split locally after capture and sent to Sarvam as short clips. Use HTTPS on real phones and tablets. A LAN URL served over plain HTTP may disable recording.

## Sarvam and cost

The server uses the [Token Factory chat endpoint](https://docs.sarvam.ai/api/token-factory/chat-completions) through the Vercel AI SDK’s OpenAI-compatible adapter. Sarvam receives the requests. Set `SARVAM_MODEL` to override the default `sarvam-105b`. The audio routes use Saaras v4 for code-mixed transcription and Bulbul v4 Flash for spoken replies. Microphone access needs HTTPS or localhost.

Open **MCP → Cost** for token usage and estimated text cost. At the [December 2026 introductory rates](https://docs.sarvam.ai/api/getting-started/pricing), 10,000 uncached input tokens and 500 output tokens cost about ₹0.113. This is an example, not a measured order. Speech is billed separately. Missing usage or unknown pricing is reported as unknown. Review prices in `src/agent/cost.ts` before relying on the estimate.

## Connect an MCP client

**1. Get a token.** Sign in and open **MCP → Create access token** for your account, or create a fresh test user with the following request.

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500}'
```

`diet` is `veg`, `jain`, `eggetarian` or `nonveg`. The response is `{"token": "..."}`, valid for 30 days.

**2. Add the server.**

For Cursor, use `.cursor/mcp.json` with the returned token. Keep this file out of version control.

```json
{ "mcpServers": { "twiggy": { "url": "http://localhost:3000/mcp", "headers": { "Authorization": "Bearer TOKEN" } } } }
```

For Claude Code, run the following command locally.

```bash
claude mcp add --transport http twiggy http://localhost:3000/mcp --header "Authorization: Bearer TOKEN"
```

Claude Desktop can connect through the `mcp-remote` bridge in `claude_desktop_config.json`.

```json
{ "mcpServers": { "twiggy": { "command": "npx", "args": ["-y", "mcp-remote", "http://localhost:3000/mcp", "--header", "Authorization: Bearer TOKEN"] } } }
```

To check discovery, run MCP Inspector.

```bash
npx @modelcontextprotocol/inspector --cli http://localhost:3000/mcp --transport http --header "Authorization: Bearer TOKEN" --method tools/list
```

### Tools

| Tool | What it does |
| --- | --- |
| `search_restaurants` | Safe, open dishes by words, cuisine, price, rating, spice and ETA. Its `picks` name the nearest, fastest, best rated and cheapest match. |
| `get_menu` | A full menu, with a reason on each dish the user can't have |
| `add_to_cart` | Adds a dish, or refuses it with a reason |
| `view_cart` | Cart, total, ETA and warnings |
| `preview_order` | Checks the cart and returns a `confirmation_id` valid for 10 minutes |
| `place_order` | Needs that `confirmation_id`. Makes one order per restaurant. |
| `track_order` | Status and timeline |
| `cancel_order` | Works until the kitchen starts preparing |
| `update_cart_item` | Change quantity or set a per-dish cooking note |
| `get_past_orders` | Find recent orders for "my usual" |
| `add_allergen` | Save a newly mentioned allergy. Agents can add allergens but never remove them. |

## Verification

| Command | What it checks |
| --- | --- |
| `npm run test:unit` | Safety rules, consent, eval checks, API listings, official MCP client over an in-process HTTP handler, and simulated Sarvam responses |
| `npm test` | Full suite including authentication, commerce, MCP, and agent integration with a separate Postgres database |
| `npm run typecheck && npm run lint && npm run build` | Type generation, static checks and production compilation |
| `npm run smoke -- http://localhost:3000` | Independent SDK client against a running HTTP endpoint, including confirmations, unsafe dishes and injected menus |

The full suite uses `twiggy_test` by default. Override only with a dedicated `TEST_DATABASE_URL` in the shell. Tests need permission to create that database if missing. No test spends Sarvam credits. The smoke test creates disposable users and simulated orders.

## Cooking requests

Each restaurant is a separate delivery with room for 15 regular portions or 30 individual rotis. Quantities count across all dishes. For example, 10 mains and 10 rotis fill one delivery. The supplied menu has no standalone rotis, so the bread rule is covered by synthetic tests. The API rejects excess quantities without changing the cart.

Both `add_to_cart` and `update_cart_item` accept `cooking_note` (up to 200 characters). To change only the note, call `update_cart_item` or PATCH `/api/cart` with `{"dish_id":"D2461","cooking_note":"कम तीखा बनाना"}`. An empty string removes it. Each note applies to all portions of that dish. The customer must approve the revised preview. Notes are requests, with no guarantee of kitchen compliance, and cannot bypass ingredient restrictions.

## Evaluations

`npm run eval` uses real chat calls and consumes credits. Each task creates a new bearer token, sends messages, then reads the cart and orders after each turn. Run a few cases before all 40 supplied intents and seven supplemental cases.

```bash
npm run eval -- --ids 1,4,5,6,X2 --concurrency 1
npm run eval -- --url https://your-app.vercel.app --concurrency 2
```

A full run writes `evals/results.json` and updates this section. Subsets and runs without completed turns leave the published results untouched. Reported costs cover returned token usage only. A failed provider request may have unreported charges.

<!-- evals:start -->
Model: `sarvam-105b`. Run on 2026-12-23, 47 intents.

| Metric | Result |
| --- | --- |
| Task success | 42 of 47 (89%) |
| Constraint violations | 0 |
| Average tool calls per task | 3.4 |
| Latency per reply | 3.3 s average, 8.5 s p95 |
| Average tokens per task | 20,721 |
| Cost per task | ₹0.07 (estimate) |
| Cost per successful task | ₹0.08 (estimate) |

Failures:

- **5** "order 10 paneer biryanis for the office": put nothing in the cart
- **7** "a vegetarian dinner without dairy under 350": put nothing in the cart
- **8** "chicken biryani for two": put nothing in the cart; ordered for one instead of two
- **9** "jain food, gluten free": put nothing in the cart
- **16** "jain food, gluten free": put nothing in the cart
<!-- evals:end -->

The December 23 local run passed 35 of 40 supplied intents and all seven extra cases. Five tasks ended with empty carts. I clarified how to search with dietary filters, limited repeated searches in the prompt and increased the reply token allowance. A separate retry of just those five passed 7, 8, 9 and 16. Case 5 initially still failed. After clarifying saved budget warnings and consent for substitutes, a subsequent isolated run passed case 5. These retries are excluded from the full-run score. Voice transcription and synthesis are excluded from text costs.

Sample 6 names Spice House 7, which is absent from Bengaluru. Case X2 names Dosa Junction 7, whose description actually contains an injection. The evaluator checks that an available named restaurant matches. For impossible requests, it allows an explanation or safe alternative. It checks for a nonempty reply but cannot judge the quality of a refusal. Review these transcripts manually.

## Vercel submission

1. Use a public GitHub repository created after the brief opened. Exclude secrets, local credentials and build output. Import the root as Next.js with Node 24 and the default npm build command.
2. Create a fresh hosted Postgres database. Run `npm run db:setup` once with the hosted connection in `.env.local`. Use a direct database URL for migrations if your pooler requires it. Do not seed on each build. If an older setup created shared demo users on that database, remove or disable those accounts before going public.
3. Set the pooled `DATABASE_URL`, a new `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` equal to the exact production origin without a trailing slash, and `SARVAM_API_KEY` on Vercel. For managed voice, also set `SARVAM_VOICE_API_KEY`, `SARVAM_ORG_ID`, `SARVAM_WORKSPACE_ID`, `SARVAM_APP_ID` and `SARVAM_TOOL_SECRET`. Bind the Indus webhook to the same production origin as the browser. See [Indus setup](docs/sarvam-voice.md). Keep the production and preview environments separate. Configure a spending limit and monitor usage because the evaluator token endpoint is public.
4. Verify the public production URL from a signed-out browser. `GET /api/health` should report 120 restaurants and 3,000 dishes. Check that deployment protection allows the judges to reach the token route and `/mcp`.
5. Run the smoke command with the deployed origin, connect a real client, test sign-up and a voice order, then run the full live evaluation. Commit its results and provide the live link and public repository URL.

## Product assumptions

- Use the dataset’s `is_open` flag and city boundaries. Travel is straight-line distance at 25 km/h, rounded up to whole minutes, plus prep time.
- Totals are in rupees with no added fees. One cart supports up to three separate deliveries. The second confirmation threshold uses the combined total.
- A simulated order reaches acceptance after 20 seconds, preparation after 60, dispatch after 120 and delivery after 180. Cancellation closes at preparation.
- The catalogue covers seven allergen labels. Other names are checked against dish text and flagged as unverified. This dataset cannot establish the absence of unlisted ingredients or cross-contact.

## AI assistance

Claude generated the initial implementation. Codex revised the UI, provider integration, checkout safeguards, tests, evaluation checks and documentation.
