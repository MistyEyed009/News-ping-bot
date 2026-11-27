import { MessageFlags, PermissionFlagsBits } from 'discord.js';

export function isAdminInteraction(interaction) {
  return Boolean(
    interaction.inGuild() &&
      interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
  );
}

export async function requireAdmin(interaction) {
  if (isAdminInteraction(interaction)) {
    return true;
  }

  const payload = {
    content: '⛔ Only server Administrators can use this bot.',
    flags: MessageFlags.Ephemeral,
  };

  if (interaction.replied || interaction.deferred) {
    await interaction.followUp(payload);
  } else {
    await interaction.reply(payload);
  }
  return false;
}
