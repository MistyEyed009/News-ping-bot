import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAlertPayload,
  buildUpcomingEmbed,
  formatScheduledTime,
} from '../src/services/alertFormatter.js';

test('buildAlertPayload groups simultaneous events side-by-side with code blocks', () => {
  const payload = buildAlertPayload({
    events: [
      {
        eventId: 'e1',
        title: 'Unemployment Claims',
        country: 'USD',
        impact: 'Medium',
        eventTimeUtc: 1781613000,
        forecast: '215K',
        previous: '210K',
      },
      {
        eventId: 'e2',
        title: 'Core CPI m/m',
        country: 'USD',
        impact: 'High',
        eventTimeUtc: 1781613000,
        forecast: '0.3%',
        previous: '',
      },
    ],
    leadMinutes: 5,
    filter: {
      mentionType: 'role',
      mentionRoleId: '123456789',
      timezone: 'America/New_York',
    },
  });

  assert.equal(payload.content, '<@&123456789>');
  assert.deepEqual(payload.allowedMentions, { roles: ['123456789'] });

  const json = payload.embeds[0].toJSON();
  assert.equal(json.color, 0xe67e22);
  assert.equal(json.title, '🔔 NEWS IN 5 MINUTES');
  assert.equal(json.footer.text, 'Powered by ForexFactory');
  assert.equal(json.fields.length, 2);
  assert.equal(json.fields[0].inline, true);
  // High impact event should be sorted first
  assert.match(json.fields[0].name, /🇺🇸 USD - Core CPI m\/m/);
  assert.match(json.fields[0].value, /📅 Jun 16/);
  assert.match(json.fields[0].value, /🕒 8:30 AM \(UTC-04:00\)/);
  assert.match(json.fields[0].value, /🔴 HIGH impact/);
  assert.match(json.fields[0].value, /```\nForecast: 0\.3%\nPrevious: —\n```/);
});

test('buildAlertPayload formats T-0 release card with red border and @here mention', () => {
  const payload = buildAlertPayload({
    events: [
      {
        eventId: 'e1',
        title: 'ECB Press Conference',
        country: 'EUR',
        impact: 'High',
        eventTimeUtc: 1781613000,
        forecast: '',
        previous: '',
      },
    ],
    leadMinutes: 0,
    filter: { mentionType: 'here', mentionRoleId: null, timezone: 'AUTO' },
  });

  assert.equal(payload.content, '@here');
  assert.deepEqual(payload.allowedMentions, { parse: ['everyone'] });

  const json = payload.embeds[0].toJSON();
  assert.equal(json.color, 0xe74c3c);
  assert.equal(json.title, '🚨 NEWS DROPPING RIGHT NOW');
  assert.equal(json.fields.length, 1);
  assert.equal(json.fields[0].inline, true);
  assert.match(json.fields[0].value, /📅 <t:1781613000:d>/);
  assert.match(json.fields[0].value, /🔴 HIGH impact/);
});

test('buildUpcomingEmbed handles empty and day-grouped populated lists', () => {
  const emptyEmbed = buildUpcomingEmbed({ events: [], hoursAhead: 24, filterSummary: 'USD' }).toJSON();
  assert.equal(emptyEmbed.fields[0].name, 'No matching events');

  const populated = buildUpcomingEmbed({
    events: [
      {
        eventId: 'e1',
        title: 'GDP q/q',
        country: 'GBP',
        impact: 'High',
        eventTimeUtc: 1781613000,
        forecast: '0.4%',
        previous: '0.2%',
      },
    ],
    hoursAhead: 24,
    timezone: 'Asia/Kolkata',
  }).toJSON();
  assert.equal(populated.fields.length, 1);
  assert.match(populated.fields[0].name, /📆/);
  assert.match(populated.fields[0].value, /GDP q\/q/);
  assert.match(populated.fields[0].value, /Forecast: `0\.4%`/);
  assert.match(populated.fields[0].value, /UTC\+05:30/);
});

test('formatScheduledTime renders explicit IANA timezone and falls back safely for AUTO or invalid', () => {
  const unix = 1781613000; // 2026-06-16T12:30:00Z
  assert.equal(formatScheduledTime(unix, 'AUTO'), `<t:${unix}:F> (<t:${unix}:R>)`);
  assert.match(formatScheduledTime(unix, 'America/New_York'), /8:30 AM \(UTC-04:00\)/);
  assert.equal(formatScheduledTime(unix, 'Not/A_Timezone'), `<t:${unix}:F> (<t:${unix}:R>)`);
});
