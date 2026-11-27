# Forex Factory News Ping Discord Bot

Channel-level Discord bot (`discord.js` v14) that monitors Forex Factory's economic calendar feed and sends grouped, color-coded pre-event and release-time alerts with **Forecast vs. Previous** values.

## Features
- **Administrator-Only Commands:** All `/news` subcommands are guild-only and restricted to server Administrators.
- **Per-Channel Filtering:** Configure currencies (`USD`, `EUR`, `GBP`, `JPY`, etc. or `ALL`), impact levels (`High`, `Medium`, `Low`, `Holiday`), alert timings (`60m`, `30m`, `15m`, `5m`, `0m / At Release`), display timezone, include/exclude keywords, and ping targets (`None`, `@here`, `@everyone`, or `@Role`).
- **Grouped Side-by-Side Embeds:** Simultaneous releases at the same timestamp are batched into side-by-side cards with a clean Forecast/Previous box.
- **Automatic Polling & Deduplication:** Polls Forex Factory every 30 minutes (respecting their rate limit), caches events in Node 24's built-in SQLite (`node:sqlite`), and prevents duplicate pings across restarts.

## Setup

1. **Install dependencies** (requires Node.js >= 24):
   ```bash
   npm install
   ```

2. **Create `.env`** from `.env.example`:
   ```bash
   copy .env.example .env
   ```
   Fill in `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, and optionally `DEV_GUILD_ID` (your test server ID for instant slash command registration).

3. **Register slash commands**:
   ```bash
   npm run deploy-commands
   ```

4. **Start the bot**:
   ```bash
   npm start
   ```

## Admin Commands
- `/news setup` — Interactive menus to configure currencies, impacts, lead times, display timezone, and ping target, with a Confirm & Save flow.
- `/news upcoming` — View upcoming filtered events (`hours`, `currency`, `impact` options).
- `/news status` — Inspect the current channel's active alert configuration.
- `/news test` — Preview pre-event and/or drop-now (`T-0`) alert cards in the channel.
- `/news timezone` — Set a display timezone (`AUTO` or any IANA timezone like `America/New_York`, `Asia/Kolkata`, `UTC`).
- `/news keywords` — Set comma-separated `include` or `exclude` title keywords (pass `clear` to reset).
- `/news toggle` — Pause or resume alerts in the current channel.
- `/news clear` — Remove all alert configuration from the current channel.

## Tests
```bash
npm test
```
