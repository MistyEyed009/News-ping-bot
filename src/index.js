import { Client, Events, GatewayIntentBits, MessageFlags } from 'discord.js';
import * as newsCommand from './commands/news.js';
import { loadConfig } from './config/env.js';
import { createDatabase } from './db/database.js';
import { startBackgroundLoops } from './services/scheduler.js';

const config = loadConfig({ requireDiscord: true });
const db = createDatabase(config.dbPath);

const commands = new Map([[newsCommand.data.name, newsCommand]]);

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

let loops = null;

client.once(Events.ClientReady, (readyClient) => {
  console.log(`Logged in as ${readyClient.user.tag}`);
  loops = startBackgroundLoops({ db, client: readyClient, config });
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      const command = commands.get(interaction.commandName);
      if (!command) return;
      await command.execute(interaction, { db, config });
      return;
    }

    if (interaction.isAnySelectMenu() || interaction.isButton()) {
      await newsCommand.handleComponent(interaction, { db });
    }
  } catch (err) {
    console.error('[interaction] Error handling interaction:', err);
    const errorReply = {
      content: 'Something went wrong while processing that command.',
      flags: MessageFlags.Ephemeral,
    };
    if (interaction.replied || interaction.deferred) {
      await interaction.followUp(errorReply).catch(() => { });
    } else if (interaction.isRepliable()) {
      await interaction.reply(errorReply).catch(() => { });
    }
  }
});

function shutdown(signal) {
  console.log(`\nReceived ${signal}. Shutting down cleanly...`);
  loops?.stop();
  client.destroy();
  db.close();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

client.login(config.discordToken).catch((err) => {
  console.error('Failed to login to Discord:', err);
  db.close();
  process.exit(1);
});
