import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  RoleSelectMenuBuilder,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
} from 'discord.js';
import {
  CURRENCIES,
  CURRENCY_FLAGS,
  DEFAULT_CHANNEL_FILTER,
  IMPACTS,
  IMPACT_META,
  LEAD_MINUTE_OPTIONS,
  TIMEZONE_OPTIONS,
} from '../config/constants.js';
import { buildAlertPayload, buildUpcomingEmbed } from '../services/alertFormatter.js';
import { matchesChannelFilter, parseKeywordList } from '../services/filterMatcher.js';
import { requireAdmin } from '../utils/permissions.js';

export const NEWS_COMPONENT_PREFIX = 'news_setup:';

// Holds in-progress setup drafts per (channelId:userId) until Confirm is clicked.
const setupDrafts = new Map();

function getDraftKey(channelId, userId) {
  return `${channelId}:${userId}`;
}

function cloneFilter(filter) {
  return {
    ...filter,
    currencies: [...(filter.currencies ?? [])],
    impacts: [...(filter.impacts ?? [])],
    leadMinutes: [...(filter.leadMinutes ?? [])],
    keywordsInclude: [...(filter.keywordsInclude ?? [])],
    keywordsExclude: [...(filter.keywordsExclude ?? [])],
  };
}

function isValidTimezone(tz) {
  if (!tz) return false;
  if (tz === 'AUTO') return true;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function formatTimezoneLabel(tz) {
  if (!tz || tz === 'AUTO') return 'Auto (Discord Local Time)';
  const preset = TIMEZONE_OPTIONS.find((opt) => opt.value === tz);
  return preset ? preset.label : tz;
}

function formatFilterSummary(filter, { isDraft = false, savedBanner = false } = {}) {
  const status = filter.enabled ? '🟢 Active' : '⏸️ Paused';
  const currencies = filter.currencies.includes('ALL')
    ? 'All Currencies'
    : filter.currencies.map((c) => `${CURRENCY_FLAGS[c] ?? ''} ${c}`.trim()).join(', ');
  const impacts = filter.impacts
    .map((imp) => `${IMPACT_META[imp]?.emoji ?? ''} ${imp}`.trim())
    .join(', ');
  const leads = [...filter.leadMinutes]
    .sort((a, b) => b - a)
    .map((m) => (m === 0 ? 'At Release (T-0)' : `${m}m before`))
    .join(', ');

  let mention = 'None (Silent)';
  if (filter.mentionType === 'here') mention = '@here';
  else if (filter.mentionType === 'everyone') mention = '@everyone';
  else if (filter.mentionType === 'role' && filter.mentionRoleId) {
    mention = `<@&${filter.mentionRoleId}>`;
  }

  const include = filter.keywordsInclude?.length
    ? filter.keywordsInclude.join(', ')
    : 'Any';
  const exclude = filter.keywordsExclude?.length
    ? filter.keywordsExclude.join(', ')
    : 'None';

  let title = '⚙️ Channel News Alert Configuration';
  let color = filter.enabled ? 0x2ecc71 : 0x95a5a6;
  let footerText = 'Use /news setup to edit or /news test to preview.';

  if (isDraft) {
    title = '📝 Channel News Alert Setup (Draft)';
    color = 0xf39c12;
    footerText = 'Adjust options below, then click Confirm & Save to apply.';
  } else if (savedBanner) {
    title = '✅ Channel News Alert Confirmed & Saved';
    color = 0x2ecc71;
    footerText = 'Alerts will fire automatically based on these settings.';
  }

  return new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .setDescription(`Settings for <#${filter.channelId}>`)
    .addFields(
      { name: 'Status', value: status, inline: true },
      { name: 'Ping Target', value: mention, inline: true },
      { name: 'Display Timezone', value: formatTimezoneLabel(filter.timezone), inline: true },
      { name: 'Currencies', value: currencies || 'None', inline: false },
      { name: 'Impact Levels', value: impacts || 'None', inline: false },
      { name: 'Alert Timing', value: leads || 'None', inline: false },
      { name: 'Include Keywords', value: include, inline: true },
      { name: 'Exclude Keywords', value: exclude, inline: true }
    )
    .setFooter({ text: footerText });
}

function buildMainSetupComponents(filter) {
  const currencyMenu = new StringSelectMenuBuilder()
    .setCustomId(`${NEWS_COMPONENT_PREFIX}currencies:${filter.channelId}`)
    .setPlaceholder('Select Currencies')
    .setMinValues(1)
    .setMaxValues(CURRENCIES.length + 1)
    .addOptions(
      {
        label: 'All Currencies',
        value: 'ALL',
        emoji: '🌐',
        default: filter.currencies.includes('ALL'),
      },
      ...CURRENCIES.map((code) => ({
        label: code,
        value: code,
        emoji: CURRENCY_FLAGS[code],
        default: !filter.currencies.includes('ALL') && filter.currencies.includes(code),
      }))
    );

  const impactMenu = new StringSelectMenuBuilder()
    .setCustomId(`${NEWS_COMPONENT_PREFIX}impacts:${filter.channelId}`)
    .setPlaceholder('Select Impact Levels')
    .setMinValues(1)
    .setMaxValues(IMPACTS.length)
    .addOptions(
      IMPACTS.map((imp) => ({
        label: imp,
        value: imp,
        emoji: IMPACT_META[imp].emoji,
        default: filter.impacts.includes(imp),
      }))
    );

  const leadMenu = new StringSelectMenuBuilder()
    .setCustomId(`${NEWS_COMPONENT_PREFIX}leads:${filter.channelId}`)
    .setPlaceholder('Select Alert Timing')
    .setMinValues(1)
    .setMaxValues(LEAD_MINUTE_OPTIONS.length)
    .addOptions(
      LEAD_MINUTE_OPTIONS.map((opt) => ({
        label: opt.label,
        value: String(opt.value),
        description: opt.description,
        default: filter.leadMinutes.includes(opt.value),
      }))
    );

  const timezoneKnown = TIMEZONE_OPTIONS.some((opt) => opt.value === filter.timezone);
  const tzOptions = TIMEZONE_OPTIONS.map((opt) => ({
    label: opt.label,
    value: opt.value,
    description: opt.description,
    default: (filter.timezone || 'AUTO') === opt.value,
  }));
  if (filter.timezone && !timezoneKnown) {
    tzOptions.push({
      label: filter.timezone,
      value: filter.timezone,
      description: 'Custom IANA timezone',
      default: true,
    });
  }

  const timezoneMenu = new StringSelectMenuBuilder()
    .setCustomId(`${NEWS_COMPONENT_PREFIX}timezone:${filter.channelId}`)
    .setPlaceholder('Select Display Timezone')
    .setMinValues(1)
    .setMaxValues(1)
    .addOptions(tzOptions);

  const actionButtons = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`${NEWS_COMPONENT_PREFIX}confirm:${filter.channelId}`)
      .setLabel('Confirm & Save')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`${NEWS_COMPONENT_PREFIX}view_ping:${filter.channelId}`)
      .setLabel('Ping Target / Role')
      .setEmoji('🔔')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`${NEWS_COMPONENT_PREFIX}save_test:${filter.channelId}`)
      .setLabel('Save & Test')
      .setEmoji('🧪')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`${NEWS_COMPONENT_PREFIX}cancel:${filter.channelId}`)
      .setLabel('Cancel')
      .setStyle(ButtonStyle.Danger)
  );

  return [
    new ActionRowBuilder().addComponents(currencyMenu),
    new ActionRowBuilder().addComponents(impactMenu),
    new ActionRowBuilder().addComponents(leadMenu),
    new ActionRowBuilder().addComponents(timezoneMenu),
    actionButtons,
  ];
}

function buildPingSetupComponents(filter) {
  const mentionMenu = new StringSelectMenuBuilder()
    .setCustomId(`${NEWS_COMPONENT_PREFIX}mention:${filter.channelId}`)
    .setPlaceholder('Select Ping Mode')
    .setMinValues(1)
    .setMaxValues(1)
    .addOptions([
      {
        label: 'No Ping (Embed Only)',
        value: 'none',
        default: filter.mentionType === 'none',
      },
      {
        label: 'Ping @here',
        value: 'here',
        default: filter.mentionType === 'here',
      },
      {
        label: 'Ping @everyone',
        value: 'everyone',
        default: filter.mentionType === 'everyone',
      },
      {
        label: 'Ping Selected Role (pick below)',
        value: 'role',
        default: filter.mentionType === 'role',
      },
    ]);

  const roleMenu = new RoleSelectMenuBuilder()
    .setCustomId(`${NEWS_COMPONENT_PREFIX}role:${filter.channelId}`)
    .setPlaceholder('Pick a @Role to ping for this channel')
    .setMinValues(1)
    .setMaxValues(1);

  const actionButtons = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`${NEWS_COMPONENT_PREFIX}view_main:${filter.channelId}`)
      .setLabel('Back to Filters')
      .setEmoji('⬅️')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`${NEWS_COMPONENT_PREFIX}confirm:${filter.channelId}`)
      .setLabel('Confirm & Save')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`${NEWS_COMPONENT_PREFIX}save_test:${filter.channelId}`)
      .setLabel('Save & Test')
      .setEmoji('🧪')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`${NEWS_COMPONENT_PREFIX}cancel:${filter.channelId}`)
      .setLabel('Cancel')
      .setStyle(ButtonStyle.Danger)
  );

  return [
    new ActionRowBuilder().addComponents(mentionMenu),
    new ActionRowBuilder().addComponents(roleMenu),
    actionButtons,
  ];
}

function getOrCreateChannelFilter(db, channelId, guildId) {
  return (
    db.getChannelFilter(channelId) ?? {
      channelId,
      guildId,
      ...cloneFilter(DEFAULT_CHANNEL_FILTER),
    }
  );
}

function resolveCurrencySelection(previousCurrencies, selectedValues) {
  if (!selectedValues.includes('ALL')) {
    return selectedValues;
  }
  if (selectedValues.length === 1) {
    return ['ALL'];
  }
  if (previousCurrencies.includes('ALL')) {
    return selectedValues.filter((v) => v !== 'ALL');
  }
  return ['ALL'];
}

function getMissingChannelPermissions(interaction, filter) {
  const me = interaction.guild?.members?.me;
  const channel = interaction.channel;
  if (!me || !channel || !channel.permissionsFor) return [];

  const perms = channel.permissionsFor(me);
  if (!perms) return [];

  const missing = [];
  if (!perms.has(PermissionFlagsBits.ViewChannel)) missing.push('View Channel');
  const sendFlag = channel.isThread?.()
    ? PermissionFlagsBits.SendMessagesInThreads
    : PermissionFlagsBits.SendMessages;
  if (!perms.has(sendFlag)) {
    missing.push(channel.isThread?.() ? 'Send Messages in Threads' : 'Send Messages');
  }
  if (!perms.has(PermissionFlagsBits.EmbedLinks)) missing.push('Embed Links');
  if (
    (filter?.mentionType === 'here' || filter?.mentionType === 'everyone') &&
    !perms.has(PermissionFlagsBits.MentionEveryone)
  ) {
    missing.push('Mention Everyone');
  }
  return missing;
}

function formatPermissionWarning(missing, channelId) {
  const list = missing.length
    ? missing.map((p) => `**${p}**`).join(', ')
    : '**View Channel**, **Send Messages**, **Embed Links**';
  return `⚠️ I don't have permission to post in <#${channelId}>. Grant me ${list} in that channel's permissions (or my bot role).`;
}

function createSampleTestPayloads(filter, mode = 'both') {
  const sampleTime = Math.floor(Date.now() / 1000) + 15 * 60;
  const sampleEvents = [
    {
      eventId: 'sample_cpi',
      title: 'CPI m/m',
      country: 'USD',
      impact: 'High',
      eventTimeUtc: sampleTime,
      forecast: '0.3%',
      previous: '0.2%',
    },
    {
      eventId: 'sample_core_cpi',
      title: 'Core CPI m/m',
      country: 'USD',
      impact: 'High',
      eventTimeUtc: sampleTime,
      forecast: '0.3%',
      previous: '0.3%',
    },
  ];

  const preLead = (filter.leadMinutes ?? []).find((m) => m > 0) ?? 15;
  const payloads = [];

  if (mode === 'pre' || mode === 'both') {
    payloads.push(
      buildAlertPayload({
        events: sampleEvents,
        leadMinutes: preLead,
        filter,
        isTest: true,
      })
    );
  }

  if (mode === 'drop' || mode === 'both') {
    payloads.push(
      buildAlertPayload({
        events: sampleEvents,
        leadMinutes: 0,
        filter,
        isTest: true,
      })
    );
  }

  return payloads;
}

async function trySendTestPayloads(interaction, filter, mode) {
  const missing = getMissingChannelPermissions(interaction, filter);
  if (missing.length) {
    return { ok: false, warning: formatPermissionWarning(missing, interaction.channelId) };
  }
  try {
    for (const payload of createSampleTestPayloads(filter, mode)) {
      await interaction.channel.send(payload);
    }
    return { ok: true, warning: null };
  } catch (err) {
    if (err?.code === 50013 || err?.code === 50001) {
      return { ok: false, warning: formatPermissionWarning([], interaction.channelId) };
    }
    throw err;
  }
}

export const data = new SlashCommandBuilder()
  .setName('news')
  .setDescription('Forex Factory economic news alerts & schedule (Admin only)')
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .setContexts(InteractionContextType.Guild)
  .addSubcommand((sub) =>
    sub
      .setName('setup')
      .setDescription('Configure currencies, impact, timing, timezone, and ping role for this channel')
  )
  .addSubcommand((sub) =>
    sub
      .setName('upcoming')
      .setDescription('Show upcoming economic news events for this channel')
      .addIntegerOption((opt) =>
        opt
          .setName('hours')
          .setDescription('How many hours ahead to look (default: 24, max: 168)')
          .setMinValue(1)
          .setMaxValue(168)
      )
      .addStringOption((opt) =>
        opt
          .setName('currency')
          .setDescription('Optional currency override')
          .addChoices(
            { name: 'All Currencies', value: 'ALL' },
            ...CURRENCIES.map((c) => ({ name: c, value: c }))
          )
      )
      .addStringOption((opt) =>
        opt
          .setName('impact')
          .setDescription('Optional impact override')
          .addChoices(...IMPACTS.map((i) => ({ name: i, value: i })))
      )
  )
  .addSubcommand((sub) =>
    sub.setName('status').setDescription('View the active news alert settings for this channel')
  )
  .addSubcommand((sub) =>
    sub
      .setName('test')
      .setDescription('Send sample news alert card(s) to preview this channel setup')
      .addStringOption((opt) =>
        opt
          .setName('type')
          .setDescription('Which alert style to preview (default: both)')
          .addChoices(
            { name: 'Both (Pre-Event + News Drop Now)', value: 'both' },
            { name: 'Pre-Event Countdown Only', value: 'pre' },
            { name: 'News Drop Now (T-0) Only', value: 'drop' }
          )
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName('timezone')
      .setDescription('Set the display timezone for news alerts in this channel')
      .addStringOption((opt) =>
        opt
          .setName('zone')
          .setDescription('Enter AUTO or any IANA timezone (e.g. America/New_York, Asia/Kolkata, UTC)')
          .setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName('keywords')
      .setDescription('Set optional keyword include/exclude filters (comma-separated)')
      .addStringOption((opt) =>
        opt
          .setName('include')
          .setDescription('Only match titles containing any of these (e.g. "CPI, NFP"). Use "clear" to remove.')
      )
      .addStringOption((opt) =>
        opt
          .setName('exclude')
          .setDescription('Skip titles containing any of these (e.g. "Speaks, Bond"). Use "clear" to remove.')
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName('toggle')
      .setDescription('Pause or resume news pings in this channel')
      .addBooleanOption((opt) =>
        opt.setName('enabled').setDescription('True to enable, false to pause')
      )
  )
  .addSubcommand((sub) =>
    sub.setName('clear').setDescription('Remove all news alert settings from this channel')
  );

export async function execute(interaction, { db }) {
  if (!(await requireAdmin(interaction))) return;

  const sub = interaction.options.getSubcommand();
  const channelId = interaction.channelId;
  const guildId = interaction.guildId;

  if (sub === 'setup') {
    const draft = cloneFilter(getOrCreateChannelFilter(db, channelId, guildId));
    setupDrafts.set(getDraftKey(channelId, interaction.user.id), draft);

    await interaction.reply({
      embeds: [formatFilterSummary(draft, { isDraft: true })],
      components: buildMainSetupComponents(draft),
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'upcoming') {
    const hoursAhead = interaction.options.getInteger('hours') ?? 24;
    const currencyOverride = interaction.options.getString('currency');
    const impactOverride = interaction.options.getString('impact');

    const channelFilter = db.getChannelFilter(channelId);
    const effectiveFilter = {
      currencies: currencyOverride
        ? [currencyOverride]
        : channelFilter?.currencies ?? ['ALL'],
      impacts: impactOverride
        ? [impactOverride]
        : channelFilter?.impacts ?? ['High', 'Medium'],
      keywordsInclude: channelFilter?.keywordsInclude ?? [],
      keywordsExclude: channelFilter?.keywordsExclude ?? [],
    };

    const nowUnix = Math.floor(Date.now() / 1000);
    const events = db
      .getEventsInRange(nowUnix, nowUnix + hoursAhead * 3600)
      .filter((ev) => matchesChannelFilter(ev, effectiveFilter));

    const filterSummary = `Filter: **${effectiveFilter.currencies.join(', ')}** • **${effectiveFilter.impacts.join(', ')}**`;
    const embed = buildUpcomingEmbed({
      events,
      hoursAhead,
      filterSummary,
      timezone: channelFilter?.timezone ?? 'AUTO',
    });

    await interaction.reply({
      embeds: [embed],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'status') {
    const filter = db.getChannelFilter(channelId);
    if (!filter) {
      await interaction.reply({
        content: 'No news alerts configured for this channel yet. Run `/news setup` to create one.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    await interaction.reply({
      embeds: [formatFilterSummary(filter)],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'timezone') {
    const rawZone = interaction.options.getString('zone', true).trim();
    const normalizedZone = rawZone.toUpperCase() === 'AUTO' ? 'AUTO' : rawZone;

    if (!isValidTimezone(normalizedZone)) {
      await interaction.reply({
        content: `Invalid timezone \`${rawZone}\`. Use \`AUTO\` or a valid IANA timezone like \`America/New_York\`, \`Europe/London\`, \`Asia/Kolkata\`, or \`UTC\`.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const current = getOrCreateChannelFilter(db, channelId, guildId);
    const saved = db.upsertChannelFilter({ ...current, timezone: normalizedZone });
    await interaction.reply({
      embeds: [formatFilterSummary(saved, { savedBanner: true })],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'keywords') {
    const includeRaw = interaction.options.getString('include');
    const excludeRaw = interaction.options.getString('exclude');

    if (includeRaw === null && excludeRaw === null) {
      await interaction.reply({
        content: 'Provide `include` and/or `exclude` keywords, or pass `clear` to wipe existing ones.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const current = getOrCreateChannelFilter(db, channelId, guildId);
    const next = { ...current };

    if (includeRaw !== null) {
      next.keywordsInclude =
        includeRaw.trim().toLowerCase() === 'clear' ? [] : parseKeywordList(includeRaw);
    }
    if (excludeRaw !== null) {
      next.keywordsExclude =
        excludeRaw.trim().toLowerCase() === 'clear' ? [] : parseKeywordList(excludeRaw);
    }

    const saved = db.upsertChannelFilter(next);
    await interaction.reply({
      embeds: [formatFilterSummary(saved, { savedBanner: true })],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'toggle') {
    const current = db.getChannelFilter(channelId);
    if (!current) {
      await interaction.reply({
        content: 'No alerts configured for this channel yet. Run `/news setup` first.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const requested = interaction.options.getBoolean('enabled');
    const nextEnabled = requested ?? !current.enabled;
    db.setChannelFilterEnabled(channelId, nextEnabled);
    const updated = db.getChannelFilter(channelId);

    await interaction.reply({
      content: nextEnabled
        ? '▶️ News alerts **enabled** for this channel.'
        : '⏸️ News alerts **paused** for this channel.',
      embeds: [formatFilterSummary(updated)],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'clear') {
    setupDrafts.delete(getDraftKey(channelId, interaction.user.id));
    const deleted = db.deleteChannelFilter(channelId);
    await interaction.reply({
      content: deleted
        ? '🗑️ Cleared all news alert settings for this channel.'
        : 'This channel did not have any alerts configured.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'test') {
    const filter = getOrCreateChannelFilter(db, channelId, guildId);
    const mode = interaction.options.getString('type') ?? 'both';
    const result = await trySendTestPayloads(interaction, filter, mode);

    await interaction.reply({
      content: result.ok
        ? mode === 'both'
          ? '✅ Sent test Pre-Event and News Drop (T-0) alerts to this channel.'
          : '✅ Sent a test news alert to this channel.'
        : result.warning,
      flags: MessageFlags.Ephemeral,
    });
  }
}

export async function handleComponent(interaction, { db }) {
  if (!interaction.customId.startsWith(NEWS_COMPONENT_PREFIX)) return false;
  if (!(await requireAdmin(interaction))) return true;

  const rest = interaction.customId.slice(NEWS_COMPONENT_PREFIX.length);
  const [action, channelId] = rest.split(':');
  const draftKey = getDraftKey(channelId, interaction.user.id);
  const draft =
    setupDrafts.get(draftKey) ??
    cloneFilter(getOrCreateChannelFilter(db, channelId, interaction.guildId));
  setupDrafts.set(draftKey, draft);

  if (action === 'cancel') {
    setupDrafts.delete(draftKey);
    await interaction.update({
      content: '❌ Setup cancelled. No changes were saved.',
      embeds: [],
      components: [],
    });
    return true;
  }

  if (action === 'confirm' || action === 'save_test') {
    const saved = db.upsertChannelFilter(draft);
    setupDrafts.delete(draftKey);

    let statusMessage = null;
    if (action === 'save_test') {
      const hasPre = (saved.leadMinutes ?? []).some((m) => m > 0);
      const hasDrop = (saved.leadMinutes ?? []).includes(0);
      const mode = hasPre && hasDrop ? 'both' : hasDrop ? 'drop' : 'pre';
      const result = await trySendTestPayloads(interaction, saved, mode);
      statusMessage = result.ok
        ? '✅ Alert settings confirmed, saved, and test alert posted to this channel.'
        : `✅ Settings saved, but test send failed: ${result.warning}`;
    } else {
      const missing = getMissingChannelPermissions(interaction, saved);
      if (missing.length) {
        statusMessage = `✅ Settings saved. ${formatPermissionWarning(missing, channelId)}`;
      }
    }

    await interaction.update({
      content: statusMessage,
      embeds: [formatFilterSummary(saved, { savedBanner: true })],
      components: [],
    });
    return true;
  }

  if (action === 'view_ping') {
    await interaction.update({
      embeds: [formatFilterSummary(draft, { isDraft: true })],
      components: buildPingSetupComponents(draft),
    });
    return true;
  }

  if (action === 'view_main') {
    await interaction.update({
      embeds: [formatFilterSummary(draft, { isDraft: true })],
      components: buildMainSetupComponents(draft),
    });
    return true;
  }

  let stayOnPingView = false;

  if (action === 'currencies') {
    draft.currencies = resolveCurrencySelection(draft.currencies, interaction.values);
  } else if (action === 'impacts') {
    draft.impacts = interaction.values;
  } else if (action === 'leads') {
    draft.leadMinutes = interaction.values
      .map((v) => Number.parseInt(v, 10))
      .filter((n) => !Number.isNaN(n))
      .sort((a, b) => b - a);
  } else if (action === 'timezone') {
    const selectedTz = interaction.values[0];
    if (isValidTimezone(selectedTz)) {
      draft.timezone = selectedTz;
    }
  } else if (action === 'mention') {
    stayOnPingView = true;
    const selected = interaction.values[0];
    draft.mentionType = selected;
    if (selected !== 'role') {
      draft.mentionRoleId = null;
    }
  } else if (action === 'role') {
    stayOnPingView = true;
    const roleId = interaction.values[0] ?? null;
    draft.mentionType = roleId ? 'role' : 'none';
    draft.mentionRoleId = roleId;
  } else {
    return false;
  }

  await interaction.update({
    embeds: [formatFilterSummary(draft, { isDraft: true })],
    components: stayOnPingView
      ? buildPingSetupComponents(draft)
      : buildMainSetupComponents(draft),
  });
  return true;
}
