import crypto from 'node:crypto';
import { FEED_URL } from '../config/constants.js';

export class FeedFetchError extends Error {
  constructor(message, { isRateLimited = false, status = null } = {}) {
    super(message);
    this.name = 'FeedFetchError';
    this.isRateLimited = isRateLimited;
    this.status = status;
  }
}

export function buildEventId(country, title, eventTimeUtc) {
  return crypto
    .createHash('sha256')
    .update(`${country}|${title}|${eventTimeUtc}`)
    .digest('hex')
    .slice(0, 24);
}

/**
 * Normalizes raw Forex Factory JSON objects into UTC-timestamped event records.
 */
export function parseCalendarFeed(rawItems) {
  if (!Array.isArray(rawItems)) {
    throw new FeedFetchError('Expected Forex Factory calendar feed to be a JSON array.');
  }

  const events = [];
  for (const item of rawItems) {
    if (!item || typeof item !== 'object') continue;

    const title = String(item.title ?? '').trim();
    const country = String(item.country ?? '').trim().toUpperCase();
    const impact = String(item.impact ?? '').trim() || 'Low';
    const parsedMs = Date.parse(String(item.date ?? ''));

    if (!title || !country || Number.isNaN(parsedMs)) {
      continue;
    }

    const eventTimeUtc = Math.floor(parsedMs / 1000);
    events.push({
      eventId: buildEventId(country, title, eventTimeUtc),
      title,
      country,
      impact,
      eventTimeUtc,
      forecast: String(item.forecast ?? '').trim(),
      previous: String(item.previous ?? '').trim(),
    });
  }

  return events;
}

/**
 * Fetches and parses the weekly Forex Factory JSON feed with rate-limit detection.
 */
export async function fetchCalendarEvents({
  url = FEED_URL,
  fetchImpl = fetch,
  timeoutMs = 15_000,
} = {}) {
  const response = await fetchImpl(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'ff-news-ping-discord-bot/1.0',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });

  const bodyText = await response.text();
  const looksRateLimited =
    response.status === 429 ||
    /request denied|exceeded the limit/i.test(bodyText);

  if (looksRateLimited) {
    throw new FeedFetchError(
      'Forex Factory feed rate limit reached. Keeping cached events and retrying on next interval.',
      { isRateLimited: true, status: response.status }
    );
  }

  if (!response.ok) {
    throw new FeedFetchError(
      `Forex Factory feed returned HTTP ${response.status}.`,
      { status: response.status }
    );
  }

  let parsed;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    throw new FeedFetchError('Forex Factory feed returned non-JSON content.');
  }

  return parseCalendarFeed(parsed);
}
