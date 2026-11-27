import { EmbedBuilder } from 'discord.js';
import { CURRENCY_FLAGS, IMPACT_META } from '../config/constants.js';

const MAX_EMBED_FIELDS = 20;
const MAX_FIELD_CHARS = 950;
const PRE_EVENT_COLOR = 0xe67e22;
const RELEASE_NOW_COLOR = 0xe74c3c;

export function getCurrencyBadge(country) {
  const flag = CURRENCY_FLAGS[country] ?? '🏳️';
  return `${flag} ${country}`;
}

export function getImpactMeta(impact) {
  return IMPACT_META[impact] ?? IMPACT_META.Low;
}

export function getHighestImpactMeta(events) {
  let highest = IMPACT_META.Holiday;
  for (const ev of events) {
    const meta = getImpactMeta(ev.impact);
    if (meta.rank > highest.rank) {
      highest = meta;
    }
  }
  return highest;
}

function getUtcOffsetLabel(date, timezone) {
  const raw = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    timeZoneName: 'longOffset',
  })
    .formatToParts(date)
    .find((p) => p.type === 'timeZoneName')?.value;

  if (!raw || raw === 'GMT') return 'UTC+00:00';
  return raw.replace('GMT', 'UTC');
}

export function formatScheduledTime(eventTimeUtc, timezone = 'AUTO', { compact = false } = {}) {
  if (!timezone || timezone === 'AUTO') {
    const discordStyle = compact ? 'f' : 'F';
    return `<t:${eventTimeUtc}:${discordStyle}> (<t:${eventTimeUtc}:R>)`;
  }

  try {
    const date = new Date(eventTimeUtc * 1000);
    const formatted = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      weekday: compact ? undefined : 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(date);
    return `${formatted} (${getUtcOffsetLabel(date, timezone)})`;
  } catch {
    const discordStyle = compact ? 'f' : 'F';
    return `<t:${eventTimeUtc}:${discordStyle}> (<t:${eventTimeUtc}:R>)`;
  }
}

function formatEventDateAndClock(eventTimeUtc, timezone = 'AUTO') {
  if (!timezone || timezone === 'AUTO') {
    return {
      dateLine: `📅 <t:${eventTimeUtc}:d>`,
      clockLine: `🕒 <t:${eventTimeUtc}:t> (<t:${eventTimeUtc}:R>)`,
    };
  }

  try {
    const date = new Date(eventTimeUtc * 1000);
    const dateText = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      month: 'short',
      day: 'numeric',
    }).format(date);
    const timeText = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(date);
    const offsetText = getUtcOffsetLabel(date, timezone);

    return {
      dateLine: `📅 ${dateText}`,
      clockLine: `🕒 ${timeText} (${offsetText})`,
    };
  } catch {
    return {
      dateLine: `📅 <t:${eventTimeUtc}:d>`,
      clockLine: `🕒 <t:${eventTimeUtc}:t> (<t:${eventTimeUtc}:R>)`,
    };
  }
}

function formatDayHeading(eventTimeUtc, timezone = 'AUTO') {
  const resolvedZone = !timezone || timezone === 'AUTO' ? 'UTC' : timezone;
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: resolvedZone,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }).format(new Date(eventTimeUtc * 1000));
  } catch {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC',
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }).format(new Date(eventTimeUtc * 1000));
  }
}

function formatShortClock(eventTimeUtc, timezone = 'AUTO') {
  if (!timezone || timezone === 'AUTO') {
    return `<t:${eventTimeUtc}:t> (<t:${eventTimeUtc}:R>)`;
  }
  try {
    const date = new Date(eventTimeUtc * 1000);
    const timeStr = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(date);
    return `**${timeStr}** (${getUtcOffsetLabel(date, timezone)})`;
  } catch {
    return `<t:${eventTimeUtc}:t> (<t:${eventTimeUtc}:R>)`;
  }
}

function formatMetricPill(value) {
  return value ? `\`${value}\`` : '`—`';
}

function formatAlertFieldValue(ev, timezone) {
  const impactMeta = getImpactMeta(ev.impact);
  const { dateLine, clockLine } = formatEventDateAndClock(ev.eventTimeUtc, timezone);
  const impactLine = `${impactMeta.emoji} ${impactMeta.label.toUpperCase()} impact`;
  const forecast = ev.forecast || '—';
  const previous = ev.previous || '—';
  const statsBox = `\`\`\`\nForecast: ${forecast}\nPrevious: ${previous}\n\`\`\``;

  return `${dateLine}\n${clockLine}\n${impactLine}\n${statsBox}`;
}

export function buildMentionConfig(filter) {
  switch (filter.mentionType) {
    case 'here':
      return { content: '@here', allowedMentions: { parse: ['everyone'] } };
    case 'everyone':
      return { content: '@everyone', allowedMentions: { parse: ['everyone'] } };
    case 'role':
      if (filter.mentionRoleId) {
        return {
          content: `<@&${filter.mentionRoleId}>`,
          allowedMentions: { roles: [filter.mentionRoleId] },
        };
      }
      return { content: undefined, allowedMentions: { parse: [] } };
    case 'none':
    default:
      return { content: undefined, allowedMentions: { parse: [] } };
  }
}

/**
 * Formats one or more simultaneous events into compact side-by-side Discord embed cards.
 */
export function buildAlertPayload({ events, leadMinutes, filter, isTest = false }) {
  const sorted = [...events].sort((a, b) => {
    const rankDiff = getImpactMeta(b.impact).rank - getImpactMeta(a.impact).rank;
    if (rankDiff !== 0) return rankDiff;
    return a.country.localeCompare(b.country) || a.title.localeCompare(b.title);
  });

  const highestImpact = getHighestImpactMeta(sorted);
  const prefix = isTest ? '[TEST] ' : '';
  const title =
    leadMinutes === 0
      ? `${prefix}🚨 NEWS DROPPING RIGHT NOW`
      : `${prefix}🔔 NEWS IN ${leadMinutes} ${leadMinutes === 1 ? 'MINUTE' : 'MINUTES'}`;

  let color = leadMinutes === 0 ? RELEASE_NOW_COLOR : PRE_EVENT_COLOR;
  if (highestImpact.label === 'Holiday') {
    color = IMPACT_META.Holiday.color;
  }

  const embed = new EmbedBuilder().setColor(color).setTitle(title);

  const visibleEvents = sorted.slice(0, MAX_EMBED_FIELDS);
  for (const ev of visibleEvents) {
    embed.addFields({
      name: `${getCurrencyBadge(ev.country)} - ${ev.title}`,
      value: formatAlertFieldValue(ev, filter?.timezone),
      inline: true,
    });
  }

  const remaining = Math.max(0, sorted.length - visibleEvents.length);
  const footerParts = ['Powered by ForexFactory'];
  if (remaining > 0) footerParts.push(`+${remaining} more event(s)`);
  if (isTest) footerParts.push('Test Preview');
  embed.setFooter({ text: footerParts.join(' • ') });

  const mention = buildMentionConfig(filter);
  return {
    ...(mention.content ? { content: mention.content } : {}),
    embeds: [embed],
    allowedMentions: mention.allowedMentions,
  };
}

/**
 * Formats a filtered list of upcoming calendar events grouped by day for /calendar upcoming.
 */
export function buildUpcomingEmbed({ events, hoursAhead, filterSummary, timezone = 'AUTO' }) {
  const embed = new EmbedBuilder()
    .setColor(0x3498db)
    .setAuthor({ name: 'Forex Factory • Upcoming Schedule' })
    .setTitle(`📅 Economic Calendar — Next ${hoursAhead}h`)
    .setTimestamp(new Date());

  if (filterSummary) {
    embed.setDescription(filterSummary);
  }

  if (!events.length) {
    embed.addFields({
      name: 'No matching events',
      value: 'No upcoming events matched your filter within this window.',
      inline: false,
    });
    return embed;
  }

  const visible = events.slice(0, 20);
  const groupedByDay = new Map();

  for (const ev of visible) {
    const dayLabel = formatDayHeading(ev.eventTimeUtc, timezone);
    if (!groupedByDay.has(dayLabel)) {
      groupedByDay.set(dayLabel, []);
    }
    const impactMeta = getImpactMeta(ev.impact);
    const clock = formatShortClock(ev.eventTimeUtc, timezone);
    const headerLine = `${impactMeta.emoji} ${getCurrencyBadge(ev.country)} **${ev.title}** — ${clock}`;
    const metrics =
      ev.forecast || ev.previous
        ? `\n> Forecast: ${formatMetricPill(ev.forecast)} • Prev: ${formatMetricPill(ev.previous)}`
        : '';
    groupedByDay.get(dayLabel).push(`${headerLine}${metrics}`);
  }

  for (const [dayLabel, lines] of groupedByDay.entries()) {
    let chunk = '';
    let part = 1;

    for (const line of lines) {
      const candidate = chunk ? `${chunk}\n${line}` : line;
      if (candidate.length > MAX_FIELD_CHARS && chunk) {
        embed.addFields({
          name: part === 1 ? `📆 ${dayLabel}` : `📆 ${dayLabel} (cont.)`,
          value: chunk,
          inline: false,
        });
        chunk = line;
        part += 1;
      } else {
        chunk = candidate;
      }
    }

    if (chunk) {
      embed.addFields({
        name: part === 1 ? `📆 ${dayLabel}` : `📆 ${dayLabel} (cont.)`,
        value: chunk,
        inline: false,
      });
    }
  }

  if (events.length > visible.length) {
    embed.setFooter({ text: `Showing ${visible.length} of ${events.length} matching events` });
  } else {
    embed.setFooter({ text: `Powered by ForexFactory • ${events.length} event(s)` });
  }

  return embed;
}
