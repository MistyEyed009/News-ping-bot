import { REST, Routes } from 'discord.js';
import { data as newsData } from './commands/news.js';
import { loadConfig } from './config/env.js';

async function deploy() {
  const config = loadConfig({ requireDiscord: true });
  const commands = [newsData.toJSON()];
  const rest = new REST({ version: '10' }).setToken(config.discordToken);

  if (config.devGuildId) {
    console.log(`Registering ${commands.length} guild slash command to ${config.devGuildId}...`);
    await rest.put(
      Routes.applicationGuildCommands(config.discordClientId, config.devGuildId),
      { body: commands }
    );
    console.log('Guild slash commands registered immediately.');
  } else {
    console.log(`Registering ${commands.length} global slash command...`);
    await rest.put(Routes.applicationCommands(config.discordClientId), {
      body: commands,
    });
    console.log('Global slash commands registered (may take up to 1 hour to appear).');
  }
}

deploy().catch((err) => {
  console.error('Failed to deploy commands:', err);
  process.exitCode = 1;
});
