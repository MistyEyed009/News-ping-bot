import dotenv from 'dotenv';

dotenv.config({ quiet: true });

function parsePositiveInt(raw, fallback, min = 1) {
  const parsed = Number.parseInt(raw ?? '', 10);
  if (Number.isNaN(parsed) || parsed < min) {
    return fallback;
  }
  return parsed;
}

/**
 * Loads runtime configuration from environment variables.
 * Set `requireDiscord` to true for bot startup and command deployment.
 */
export function loadConfig({ requireDiscord = true } = {}) {
  const discordToken = process.env.DISCORD_TOKEN?.trim() || '';
  const discordClientId = process.env.DISCORD_CLIENT_ID?.trim() || '';

  if (requireDiscord) {
    if (!discordToken) {
      throw new Error('Missing DISCORD_TOKEN in environment (.env).');
    }
    if (!discordClientId) {
      throw new Error('Missing DISCORD_CLIENT_ID in environment (.env).');
    }
  }

  return {
    discordToken,
    discordClientId,
    devGuildId: process.env.DEV_GUILD_ID?.trim() || null,
    // Respect Forex Factory's rate limit (2 requests per 5 min); enforce >= 5m floor.
    pollIntervalMinutes: parsePositiveInt(process.env.POLL_INTERVAL_MINUTES, 30, 5),
    schedulerIntervalSeconds: 30,
    graceWindowSeconds: 90,
    dbPath: process.env.DB_PATH?.trim() || './data/bot.db',
  };
}
