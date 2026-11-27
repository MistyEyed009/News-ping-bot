import { buildAlertPayload } from './alertFormatter.js';
import { fetchCalendarEvents } from './calendarFetcher.js';
import { matchesChannelFilter } from './filterMatcher.js';

const FOURTEEN_DAYS_SECONDS = 14 * 24 * 60 * 60;

/**
 * Computes grouped unsent alert batches due at `nowUnix` across all enabled channel filters.
 */
export function collectDueAlertBatches({ db, nowUnix, graceWindowSeconds = 90 }) {
  const filters = db.getEnabledChannelFilters();
  if (!filters.length) return [];

  let maxLeadMinutes = 0;
  for (const filter of filters) {
    for (const mins of filter.leadMinutes ?? []) {
      if (mins > maxLeadMinutes) maxLeadMinutes = mins;
    }
  }

  const minEventTime = nowUnix - graceWindowSeconds;
  const maxEventTime = nowUnix + maxLeadMinutes * 60 + graceWindowSeconds;
  const candidateEvents = db.getEventsInRange(minEventTime, maxEventTime);
  if (!candidateEvents.length) return [];

  const batches = new Map();

  for (const filter of filters) {
    const leadList = [...new Set(filter.leadMinutes ?? [])].sort((a, b) => b - a);
    for (const ev of candidateEvents) {
      if (!matchesChannelFilter(ev, filter)) continue;

      for (const leadMinutes of leadList) {
        const triggerAt = ev.eventTimeUtc - leadMinutes * 60;
        const delta = nowUnix - triggerAt;
        if (delta < 0 || delta > graceWindowSeconds) continue;

        const alertType = `lead_${leadMinutes}`;
        if (db.hasSentAlert(filter.channelId, ev.eventId, alertType)) continue;

        const batchKey = `${filter.channelId}|${leadMinutes}|${ev.eventTimeUtc}`;
        if (!batches.has(batchKey)) {
          batches.set(batchKey, {
            channelId: filter.channelId,
            filter,
            leadMinutes,
            alertType,
            eventTimeUtc: ev.eventTimeUtc,
            events: [],
          });
        }
        batches.get(batchKey).events.push(ev);
      }
    }
  }

  return [...batches.values()].sort(
    (a, b) => a.eventTimeUtc - b.eventTimeUtc || b.leadMinutes - a.leadMinutes
  );
}

/**
 * Dispatches all due grouped alert batches and records sent alerts atomically per batch.
 */
export async function runSchedulerTick({
  db,
  client,
  nowUnix = Math.floor(Date.now() / 1000),
  graceWindowSeconds = 90,
  logger = console,
}) {
  const batches = collectDueAlertBatches({ db, nowUnix, graceWindowSeconds });
  let sentBatches = 0;

  for (const batch of batches) {
    try {
      const channel =
        client.channels.cache.get(batch.channelId) ??
        (await client.channels.fetch(batch.channelId));

      if (!channel || !channel.isTextBased()) {
        logger.warn(`[scheduler] Channel ${batch.channelId} not found or not text-based.`);
        continue;
      }

      const payload = buildAlertPayload({
        events: batch.events,
        leadMinutes: batch.leadMinutes,
        filter: batch.filter,
      });

      await channel.send(payload);
      db.markAlertsSent(
        batch.events.map((ev) => ({
          channelId: batch.channelId,
          eventId: ev.eventId,
          alertType: batch.alertType,
          sentAt: nowUnix,
        })),
        nowUnix
      );
      sentBatches += 1;
    } catch (err) {
      logger.error(
        `[scheduler] Failed sending alert to channel ${batch.channelId}:`,
        err?.message ?? err
      );
    }
  }

  return sentBatches;
}

/**
 * Starts automatic background feed polling and alert scheduling loops.
 */
export function startBackgroundLoops({ db, client, config, logger = console }) {
  let syncing = false;
  let ticking = false;

  async function syncFeed() {
    if (syncing) return;
    syncing = true;
    try {
      const events = await fetchCalendarEvents();
      const count = db.upsertEvents(events);
      const pruned = db.pruneOldRecords(Math.floor(Date.now() / 1000) - FOURTEEN_DAYS_SECONDS);
      logger.log(
        `[feed] Synced ${count} events from Forex Factory (pruned ${pruned.eventsDeleted} old events).`
      );
    } catch (err) {
      if (err?.isRateLimited) {
        logger.warn(`[feed] ${err.message}`);
      } else {
        logger.error('[feed] Sync failed:', err?.message ?? err);
      }
    } finally {
      syncing = false;
    }
  }

  async function tickAlerts() {
    if (ticking) return;
    ticking = true;
    try {
      await runSchedulerTick({
        db,
        client,
        graceWindowSeconds: config.graceWindowSeconds,
        logger,
      });
    } catch (err) {
      logger.error('[scheduler] Tick error:', err?.message ?? err);
    } finally {
      ticking = false;
    }
  }

  // Initial sync immediately on boot
  syncFeed();

  const pollTimer = setInterval(syncFeed, config.pollIntervalMinutes * 60_000);
  const tickTimer = setInterval(tickAlerts, config.schedulerIntervalSeconds * 1000);

  return {
    syncFeed,
    tickAlerts,
    stop() {
      clearInterval(pollTimer);
      clearInterval(tickTimer);
    },
  };
}
