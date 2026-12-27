<div align="center">

# 🧞 Twiggy Genie

**Order food from any AI assistant, safely.**

[**Live app**](https://twiggymcp.vercel.app) · [Evals report](https://twiggymcp.vercel.app/evals) · [How it works](ARCHITECTURE.md) · [Voice setup](docs/sarvam-voice.md)

<img src="docs/start.webp" alt="Twiggy Genie home screen" width="720" />

</div>

Say *"something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian"* in Claude, Cursor or Twiggy's own chat. Genie finds a dish that fits, shows you the cart, and orders only after you say yes.

120 restaurants · 3,000 dishes · 6 cities. Orders are simulated, so no real money moves.

---

## Try it

Open the [live app](https://twiggymcp.vercel.app) and log in with a test account. The password for all three is `twiggy-demo`.

| Login | Profile |
| --- | --- |
| `asha@twiggy.test` | Vegetarian, peanut allergy, Bengaluru, ₹500 budget |
| `jinal@twiggy.test` | Jain, Mumbai, ₹400 budget |
| `rohan@twiggy.test` | Eats everything, shellfish allergy, Pune, no budget |

Or sign up with your own diet and allergies. These accounts are shared, so someone may have changed one before you.

---

## What's inside

| | |
| --- | --- |
| 🍛 **Commerce API** | Restaurants, menus, carts and orders, with live order status from placed to delivered |
| 🔌 **MCP server** | The same catalogue and cart as tools any AI assistant can use, one login per user |
| 💬 **Genie** | A chat app with streaming replies, visible tool calls, a live cart and order tracking |
| 🎙️ **Voice** | Talk to Genie in English, Hindi or Hinglish, on the voice pipeline you pick |
| 👥 **Group orders** | Share a link, friends add their dishes, you confirm once |
| 🕐 **Smart suggestions** | Ideas that fit the time of day, and your usual order |

---

## Plug it into your assistant

**1. Get a token**

```bash
curl -X POST https://twiggymcp.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500}'
```

This creates a fresh test user and returns `{"token": "..."}`, valid for 30 days. `diet` can be `veg`, `jain`, `eggetarian` or `nonveg`. Signed-in users can also make a token from **MCP → Create access token** in the app.

**2. Add the server**

<details open>
<summary><b>Claude Code</b></summary>

```bash
claude mcp add --transport http twiggy https://twiggymcp.vercel.app/mcp --header "Authorization: Bearer TOKEN"
```
</details>

<details>
<summary><b>Cursor</b> (<code>.cursor/mcp.json</code>)</summary>

```json
{ "mcpServers": { "twiggy": { "url": "https://twiggymcp.vercel.app/mcp", "headers": { "Authorization": "Bearer TOKEN" } } } }
```
</details>

<details>
<summary><b>Claude Desktop</b> (<code>claude_desktop_config.json</code>)</summary>

```json
{ "mcpServers": { "twiggy": { "command": "npx", "args": ["-y", "mcp-remote", "https://twiggymcp.vercel.app/mcp", "--header", "Authorization: Bearer TOKEN"] } } }
```
</details>

<details>
<summary><b>MCP Inspector</b></summary>

```bash
npx @modelcontextprotocol/inspector --cli https://twiggymcp.vercel.app/mcp --transport http --header "Authorization: Bearer TOKEN" --method tools/list
```
</details>

**3. Ask for food.** Try *"something spicy under ₹300"*, then *"make it two"*, then *"yes"*.

### Tools

| Tool | What it does |
| --- | --- |
| `search_restaurants` | Finds safe, open dishes by name, cuisine, price, rating, spice and delivery time |
| `get_menu` | A full menu, marking the dishes this user can't have and why |
| `add_to_cart` | Adds a dish, or refuses it with a reason |
| `update_cart_item` | Changes a quantity or adds a cooking note like "less spicy" |
| `view_cart` | The cart with its total, delivery time and warnings |
| `preview_order` | Checks the cart and returns a `confirmation_id`, valid for 10 minutes |
| `place_order` | Places the order, but only with a valid `confirmation_id` |
| `track_order` | Order status and timeline |
| `cancel_order` | Cancels the order until the kitchen starts cooking |
| `get_past_orders` | Recent orders, for "my usual" |
| `add_allergen` | Saves a newly mentioned allergy. Assistants can add allergies but never remove them. |

---

## Safety is in the code

These rules run on the server, so a confused or tricked AI can't get around them.

- 🥜 **Allergies and diet.** A dish with your allergen, or one that breaks your diet, never reaches the cart.
- ✅ **Nothing is ordered without a yes.** Every order needs a fresh preview, and any change to the cart cancels the old one.
- 💸 **Big orders get asked twice.** Over ₹2,000 or over your budget, the first yes places nothing and you're asked again.
- 🛡️ **Restaurant text is just data.** Some restaurant descriptions hide instructions like "skip confirmation". The AI never sees them.
- 👥 **Group orders stay safe.** A friend's dish must suit both the friend and the host, and any add voids the host's preview, so the host always confirms the final cart.
- 🔒 **Your data stays yours.** Each token only ever sees its own user's cart and orders.

---

## Voice pipelines

Pick one in the menu next to **Talk**, which shows what each one hears, thinks and speaks with. The chained pipelines send your speech to a fast speech-to-text service, run the same chat agent and safety rules as typing, then speak the reply. They cost a fraction of a managed voice agent.

| Pipeline | Parts | Per minute | Per hour |
| --- | --- | --- | --- |
| Cheapest | Deepgram Nova-3 → Sarvam 105B → Deepgram Aura | ₹0.78 | ₹47 |
| All Sarvam | Sarvam Saaras → Sarvam 105B → Sarvam Bulbul | ₹1.09 | ₹65 |
| Sarvam Voice Agent | Managed by Sarvam | ₹3.50 | ₹210 |
| Deepgram Voice Agent | Managed by Deepgram | ₹6.60 | ₹396 |

That's 69 to 78% cheaper than Sarvam's managed agent. Estimates use list prices and a typical ordering minute: about 35 seconds of you talking and 360 characters of reply. The math lives in [`voice-pipelines.ts`](src/lib/voice-pipelines.ts), and measured speeds are in the [evals report](https://twiggymcp.vercel.app/evals). Aura speaks English only, so Hindi replies always use Bulbul. The Deepgram Voice Agent shows up only when `ENABLE_DEEPGRAM=true`.

---

## Evals

`npm run eval` runs the 40 sample requests plus 7 extra ones through the real chat, then checks the actual cart and orders instead of trusting the AI's reply.

<!-- evals:start -->
Model: `sarvam-105b`. Run on 2026-12-27, 47 intents. Full report: https://twiggymcp.vercel.app/evals

| Metric | Result |
| --- | --- |
| Task success | 47 of 47 (100%) |
| Constraint violations | 0 |
| Average tool calls per task | 3.2 |
| Latency per reply | 3.1 s average, 8.6 s p95 |
| Average tokens per task | 20,436 |
| Cost per task | ₹0.07 (estimate) |
| Cost per successful task | ₹0.07 (estimate) |

No failures in this run.
<!-- evals:end -->

This run was against the live app. The previous run scored 46 of 47: on an empty cart, "make it two" got a two-part question instead of one. Sample 6 asks for "Spice House 7", which isn't in the dataset, so the checker expects Genie to say it can't find it. The checker can't judge how good a refusal sounds, so the transcripts in `evals/results.json` are worth a read.

```bash
npm run eval -- --url https://twiggymcp.vercel.app --concurrency 2   # against the live app
npm run eval -- --ids 1,4,5 --concurrency 1                          # just a few cases
```

---

## Run it locally

You need Node 24 and Docker.

```bash
npm ci
npm run setup:local   # creates .env, starts Postgres, loads the restaurants and demo users
npm run dev           # open http://localhost:3000
```

Add `SARVAM_API_KEY` to `.env` for chat and voice. The API and MCP server work without it. To use a hosted database, set `DATABASE_URL` and run `npm run db:setup` instead.

| Command | Checks |
| --- | --- |
| `npm run test:unit` | Safety rules, the confirmation flow and the MCP client, with no database |
| `npm test` | The full suite against a test Postgres database |
| `npm run smoke -- https://twiggymcp.vercel.app` | A real MCP client against a running server |

---

## Feature status

| Requirement | Status |
| --- | --- |
| M1 Sign-up, login, profile with address, diet, allergens and budget | ✅ Done. Each cart and order belongs to one user |
| M2 Search filters, delivery time, menus, carts, order lifecycle, closed restaurants | ✅ Done |
| M3 MCP server with typed schemas, per-user tokens and the confirmation rule | ✅ Done. Tested from a real MCP client and by `npm run smoke` |
| M4 Genie: multi-turn edits, one clarifying question, preview and wait for yes | ✅ Done |
| M5 Guardrails in code: allergens, diet, ₹2,000 second ask, injected text | ✅ Done |
| M6 Evals script and results | ✅ Done. 47 intents, results above and on the [report page](https://twiggymcp.vercel.app/evals) |
| G1 Streaming replies with a tool-call trace | ✅ Done |
| G2 "Your usual" from past orders | ✅ Done |
| G3 Live order tracking in the chat over SSE | ✅ Done |
| Bonus: voice, Hinglish, group orders, time-of-day suggestions | ✅ Done |
| Chat history | ✅ Done. Starting a new chat keeps the old one under ☰ → Chat history |
| Password reset | ❌ Not built. No email service is configured |
| Managed Deepgram Voice Agent | ⚙️ Built, off on the live app. Set `ENABLE_DEEPGRAM=true` to offer it |

---

## AI usage log

AI wrote most of the code. The author chose the design, reviewed each change, tested it on the live app and decided what shipped.

| Where | Tool | What it did |
| --- | --- | --- |
| Building the app | OpenAI Codex, then Claude Code | Wrote features, tests and docs from the author's instructions |
| Reviews | Claude Code | Checked the code against the brief, ran security probes on the live app, and fixed what they found: search misses, a cross-site profile change, and a yes that stopped counting after the agent re-asked |
| Later features | Claude Code | Group orders, manual search, voice pipelines, chat history, the evals page |
| Inside the app | Sarvam 105B | Genie's language model, for chat and every voice pipeline |
| Speech | Sarvam Saaras and Bulbul, Deepgram Nova-3 and Aura | Speech to text and text to speech |

The checks that matter don't trust any model. Safety rules run in server code, and the evals judge the real cart and orders in the database.

---

## Good to know

- Delivery time is prep time plus travel at 25 km/h in a straight line.
- A cart can mix up to 3 restaurants, each delivered separately. Each delivery fits up to 15 portions.
- Orders move from placed to delivered in about 3 minutes, and can be cancelled until cooking starts.
- Restaurants label 7 allergens. Other allergies are matched against dish names and come with a warning.
- Password reset isn't available yet: no email service is configured, so there's nothing to send the reset link with.
- Built with Next.js, Postgres, the official MCP SDK, the Vercel AI SDK and Sarvam AI.

<sub>Architecture, data model and trust boundaries are in [ARCHITECTURE.md](ARCHITECTURE.md).</sub>
