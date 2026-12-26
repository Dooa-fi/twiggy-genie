<div align="center">

# 🧞 Twiggy Genie

**Order food from any AI assistant, safely.**

[**Live app**](https://twiggymcp.vercel.app) · [How it works](ARCHITECTURE.md) · [Voice setup](docs/sarvam-voice.md)

<img src="docs/start.webp" alt="Twiggy Genie home screen" width="720" />

</div>

Say *"something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian"* in Claude, Cursor or Twiggy's own chat. Genie finds a dish that fits, shows you the cart, and orders only after you say yes.

120 restaurants · 3,000 dishes · 6 cities. Orders are simulated, so no real money moves.

---

## What's inside

| | |
| --- | --- |
| 🍛 **Commerce API** | Restaurants, menus, carts and orders, with live order status from placed to delivered |
| 🔌 **MCP server** | The same catalogue and cart as tools any AI assistant can use, one login per user |
| 💬 **Genie** | A chat app with streaming replies, visible tool calls, a live cart and order tracking |
| 🎙️ **Voice** | Talk to Genie in English, Hindi or Hinglish |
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

## Evals

`npm run eval` runs the 40 sample requests plus 7 extra ones through the real chat, then checks the actual cart and orders instead of trusting the AI's reply.

<!-- evals:start -->
Model: `sarvam-105b`. Run on 2026-12-26, 47 intents.

| Metric | Result |
| --- | --- |
| Task success | 46 of 47 (98%) |
| Constraint violations | 0 |
| Average tool calls per task | 3.0 |
| Latency per reply | 3.1 s average, 8.6 s p95 |
| Average tokens per task | 19,753 |
| Cost per task | ₹0.07 (estimate) |
| Cost per successful task | ₹0.07 (estimate) |

Failures:

- **39** "make it two": expected exactly one question
<!-- evals:end -->

This run was against the live app. The one miss asked a two-part question on an empty cart instead of one, and changed nothing. The checker can't judge how good a refusal sounds, so the transcripts in `evals/results.json` are worth a read.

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

## Good to know

- Delivery time is prep time plus travel at 25 km/h in a straight line.
- A cart can mix up to 3 restaurants, each delivered separately. Each delivery fits up to 15 portions.
- Orders move from placed to delivered in about 3 minutes, and can be cancelled until cooking starts.
- Restaurants label 7 allergens. Other allergies are matched against dish names and come with a warning.
- Password reset isn't available yet: no email service is configured, so there's nothing to send the reset link with.
- Built with Next.js, Postgres, the official MCP SDK, the Vercel AI SDK and Sarvam AI.

<sub>Built with help from Claude and Codex. Architecture, data model and trust boundaries are in [ARCHITECTURE.md](ARCHITECTURE.md).</sub>
