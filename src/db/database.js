import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

function deserializeFilter(row) {
  if (!row) return null;
  return {
    channelId: row.channel_id,
    guildId: row.guild_id,
    currencies: JSON.parse(row.currencies),
    impacts: JSON.parse(row.impacts),
    leadMinutes: JSON.parse(row.lead_minutes),
    keywordsInclude: JSON.parse(row.keywords_include),
    keywordsExclude: JSON.parse(row.keywords_exclude),
    mentionType: row.mention_type,
    mentionRoleId: row.mention_role_id ?? null,
    timezone: row.timezone || 'AUTO',
    enabled: Boolean(row.enabled),
    updatedAt: row.updated_at,
  };
}

function runInTransaction(db, fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/**
 * Opens or initializes the SQLite database and returns typed repository methods.
 */
export function createDatabase(dbPath = './data/bot.db') {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS events (
      event_id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      country TEXT NOT NULL,
      impact TEXT NOT NULL,
      event_time_utc INTEGER NOT NULL,
      forecast TEXT NOT NULL DEFAULT '',
      previous TEXT NOT NULL DEFAULT '',
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_events_time ON events (event_time_utc);

    CREATE TABLE IF NOT EXISTS channel_filters (
      channel_id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      currencies TEXT NOT NULL,
      impacts TEXT NOT NULL,
      lead_minutes TEXT NOT NULL,
      keywords_include TEXT NOT NULL,
      keywords_exclude TEXT NOT NULL,
      mention_type TEXT NOT NULL DEFAULT 'none',
      mention_role_id TEXT,
      timezone TEXT NOT NULL DEFAULT 'AUTO',
      enabled INTEGER NOT NULL DEFAULT 1,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sent_alerts (
      channel_id TEXT NOT NULL,
      event_id TEXT NOT NULL,
      alert_type TEXT NOT NULL,
      sent_at INTEGER NOT NULL,
      PRIMARY KEY (channel_id, event_id, alert_type)
    );
  `);

  // Safe migration for databases created before the timezone column existed.
  const filterColumns = db.prepare(`PRAGMA table_info(channel_filters)`).all();
  if (!filterColumns.some((col) => col.name === 'timezone')) {
    db.exec(`ALTER TABLE channel_filters ADD COLUMN timezone TEXT NOT NULL DEFAULT 'AUTO';`);
  }

  const upsertEventStmt = db.prepare(`
    INSERT INTO events (event_id, title, country, impact, event_time_utc, forecast, previous, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(event_id) DO UPDATE SET
      impact = excluded.impact,
      forecast = excluded.forecast,
      previous = excluded.previous,
      updated_at = excluded.updated_at
  `);

  const getEventsRangeStmt = db.prepare(`
    SELECT event_id AS eventId, title, country, impact, event_time_utc AS eventTimeUtc, forecast, previous, updated_at AS updatedAt
    FROM events
    WHERE event_time_utc >= ? AND event_time_utc <= ?
    ORDER BY event_time_utc ASC, country ASC, title ASC
  `);

  const getFilterStmt = db.prepare(`
    SELECT * FROM channel_filters WHERE channel_id = ?
  `);

  const getEnabledFiltersStmt = db.prepare(`
    SELECT * FROM channel_filters WHERE enabled = 1
  `);

  const upsertFilterStmt = db.prepare(`
    INSERT INTO channel_filters (
      channel_id, guild_id, currencies, impacts, lead_minutes,
      keywords_include, keywords_exclude, mention_type, mention_role_id, timezone, enabled, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(channel_id) DO UPDATE SET
      guild_id = excluded.guild_id,
      currencies = excluded.currencies,
      impacts = excluded.impacts,
      lead_minutes = excluded.lead_minutes,
      keywords_include = excluded.keywords_include,
      keywords_exclude = excluded.keywords_exclude,
      mention_type = excluded.mention_type,
      mention_role_id = excluded.mention_role_id,
      timezone = excluded.timezone,
      enabled = excluded.enabled,
      updated_at = excluded.updated_at
  `);

  const deleteFilterStmt = db.prepare(`DELETE FROM channel_filters WHERE channel_id = ?`);
  const toggleFilterStmt = db.prepare(`UPDATE channel_filters SET enabled = ?, updated_at = ? WHERE channel_id = ?`);
  const hasSentAlertStmt = db.prepare(`
    SELECT 1 FROM sent_alerts WHERE channel_id = ? AND event_id = ? AND alert_type = ?
  `);
  const insertSentAlertStmt = db.prepare(`
    INSERT OR IGNORE INTO sent_alerts (channel_id, event_id, alert_type, sent_at)
    VALUES (?, ?, ?, ?)
  `);
  const pruneEventsStmt = db.prepare(`DELETE FROM events WHERE event_time_utc < ?`);
  const pruneAlertsStmt = db.prepare(`DELETE FROM sent_alerts WHERE sent_at < ?`);

  return {
    upsertEvents(events, nowUnix = Math.floor(Date.now() / 1000)) {
      if (!events.length) return 0;
      return runInTransaction(db, () => {
        for (const ev of events) {
          upsertEventStmt.run(
            ev.eventId,
            ev.title,
            ev.country,
            ev.impact,
            ev.eventTimeUtc,
            ev.forecast ?? '',
            ev.previous ?? '',
            nowUnix
          );
        }
        return events.length;
      });
    },

    getEventsInRange(fromUnix, toUnix) {
      return getEventsRangeStmt.all(fromUnix, toUnix);
    },

    getChannelFilter(channelId) {
      return deserializeFilter(getFilterStmt.get(channelId));
    },

    getEnabledChannelFilters() {
      return getEnabledFiltersStmt.all().map(deserializeFilter);
    },

    upsertChannelFilter(filter, nowUnix = Math.floor(Date.now() / 1000)) {
      upsertFilterStmt.run(
        filter.channelId,
        filter.guildId,
        JSON.stringify(filter.currencies),
        JSON.stringify(filter.impacts),
        JSON.stringify(filter.leadMinutes),
        JSON.stringify(filter.keywordsInclude ?? []),
        JSON.stringify(filter.keywordsExclude ?? []),
        filter.mentionType ?? 'none',
        filter.mentionRoleId ?? null,
        filter.timezone ?? 'AUTO',
        filter.enabled === false ? 0 : 1,
        nowUnix
      );
      return this.getChannelFilter(filter.channelId);
    },

    deleteChannelFilter(channelId) {
      const info = deleteFilterStmt.run(channelId);
      return info.changes > 0;
    },

    setChannelFilterEnabled(channelId, enabled, nowUnix = Math.floor(Date.now() / 1000)) {
      const info = toggleFilterStmt.run(enabled ? 1 : 0, nowUnix, channelId);
      return info.changes > 0;
    },

    hasSentAlert(channelId, eventId, alertType) {
      return Boolean(hasSentAlertStmt.get(channelId, eventId, alertType));
    },

    markAlertsSent(records, nowUnix = Math.floor(Date.now() / 1000)) {
      if (!records.length) return;
      runInTransaction(db, () => {
        for (const rec of records) {
          insertSentAlertStmt.run(rec.channelId, rec.eventId, rec.alertType, rec.sentAt ?? nowUnix);
        }
      });
    },

    pruneOldRecords(olderThanUnix) {
      return runInTransaction(db, () => {
        const eventsInfo = pruneEventsStmt.run(olderThanUnix);
        const alertsInfo = pruneAlertsStmt.run(olderThanUnix);
        return {
          eventsDeleted: eventsInfo.changes,
          alertsDeleted: alertsInfo.changes,
        };
      });
    },

    close() {
      db.close();
    },
  };
}
