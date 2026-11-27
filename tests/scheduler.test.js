import assert from 'node:assert/strict';
import test from 'node:test';
import { createDatabase } from '../src/db/database.js';
import { runSchedulerTick } from '../src/services/scheduler.js';

function createMockClient(sentMessages, { shouldFail = false } = {}) {
  const fakeChannel = {
    isTextBased: () => true,
    send: async (payload) => {
      if (shouldFail) throw new Error('Missing Access');
      sentMessages.push(payload);
    },
  };

  return {
    channels: {
      cache: new Map([['chan-1', fakeChannel]]),
      fetch: async (id) => (id === 'chan-1' ? fakeChannel : null),
    },
  };
}

test('scheduler groups simultaneous events, fires pre-event + T-0, and deduplicates across ticks', async () => {
  const db = createDatabase(':memory:');
  try {
    const releaseUnix = 1_800_000_000;
    db.upsertEvents([
      {
        eventId: 'ev-cpi',
        title: 'CPI m/m',
        country: 'USD',
        impact: 'High',
        eventTimeUtc: releaseUnix,
        forecast: '0.3%',
        previous: '0.2%',
      },
      {
        eventId: 'ev-core',
        title: 'Core CPI m/m',
        country: 'USD',
        impact: 'High',
        eventTimeUtc: releaseUnix,
        forecast: '0.3%',
        previous: '0.3%',
      },
      {
        eventId: 'ev-jpy',
        title: 'Retail Sales y/y',
        country: 'JPY',
        impact: 'Low',
        eventTimeUtc: releaseUnix,
        forecast: '1.0%',
        previous: '0.8%',
      },
    ]);

    db.upsertChannelFilter({
      channelId: 'chan-1',
      guildId: 'guild-1',
      currencies: ['USD'],
      impacts: ['High'],
      leadMinutes: [15, 0],
      keywordsInclude: [],
      keywordsExclude: [],
      mentionType: 'none',
      mentionRoleId: null,
      timezone: 'America/New_York',
      enabled: true,
    });
    assert.equal(db.getChannelFilter('chan-1').timezone, 'America/New_York');

    const sent = [];
    const client = createMockClient(sent);

    // 15 minutes before release (plus 10s inside grace window)
    const sentAt15m = await runSchedulerTick({
      db,
      client,
      nowUnix: releaseUnix - 15 * 60 + 10,
      graceWindowSeconds: 90,
    });
    assert.equal(sentAt15m, 1);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].embeds[0].toJSON().fields.length, 2);

    // Re-running 20s later should NOT duplicate
    const sentRepeat = await runSchedulerTick({
      db,
      client,
      nowUnix: releaseUnix - 15 * 60 + 30,
      graceWindowSeconds: 90,
    });
    assert.equal(sentRepeat, 0);
    assert.equal(sent.length, 1);

    // At T-0 release time
    const sentAtZero = await runSchedulerTick({
      db,
      client,
      nowUnix: releaseUnix + 5,
      graceWindowSeconds: 90,
    });
    assert.equal(sentAtZero, 1);
    assert.equal(sent.length, 2);
    assert.match(sent[1].embeds[0].toJSON().title, /DROPPING RIGHT NOW/);
  } finally {
    db.close();
  }
});

test('scheduler skips paused channels and does not mark sent_alerts if Discord send fails', async () => {
  const db = createDatabase(':memory:');
  try {
    const releaseUnix = 1_800_000_000;
    db.upsertEvents([
      {
        eventId: 'ev-nfp',
        title: 'Non-Farm Employment Change',
        country: 'USD',
        impact: 'High',
        eventTimeUtc: releaseUnix,
        forecast: '180K',
        previous: '175K',
      },
    ]);

    db.upsertChannelFilter({
      channelId: 'chan-1',
      guildId: 'guild-1',
      currencies: ['USD'],
      impacts: ['High'],
      leadMinutes: [15],
      enabled: false,
    });

    const sent = [];
    // Paused channel sends nothing
    const pausedSent = await runSchedulerTick({
      db,
      client: createMockClient(sent),
      nowUnix: releaseUnix - 15 * 60,
    });
    assert.equal(pausedSent, 0);

    // Enable channel, simulate transient Discord error -> should not mark sent
    db.setChannelFilterEnabled('chan-1', true);
    const silentLogger = { log: () => {}, warn: () => {}, error: () => {} };
    const failedCount = await runSchedulerTick({
      db,
      client: createMockClient(sent, { shouldFail: true }),
      nowUnix: releaseUnix - 15 * 60,
      logger: silentLogger,
    });
    assert.equal(failedCount, 0);
    assert.equal(db.hasSentAlert('chan-1', 'ev-nfp', 'lead_15'), false);

    // Retry succeeds cleanly
    const retryCount = await runSchedulerTick({
      db,
      client: createMockClient(sent, { shouldFail: false }),
      nowUnix: releaseUnix - 15 * 60 + 30,
      logger: silentLogger,
    });
    assert.equal(retryCount, 1);
    assert.equal(db.hasSentAlert('chan-1', 'ev-nfp', 'lead_15'), true);

    // Prune removes expired records
    const pruned = db.pruneOldRecords(releaseUnix + 100);
    assert.equal(pruned.eventsDeleted, 1);
    assert.equal(pruned.alertsDeleted, 1);
  } finally {
    db.close();
  }
});
