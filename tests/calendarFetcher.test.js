import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FeedFetchError,
  fetchCalendarEvents,
  parseCalendarFeed,
} from '../src/services/calendarFetcher.js';

test('parseCalendarFeed normalizes valid entries and converts timezone offsets to UTC unix', () => {
  const events = parseCalendarFeed([
    {
      title: 'Retail Sales m/m',
      country: 'usd',
      date: '2026-06-16T08:30:00-04:00',
      impact: 'High',
      forecast: '7.4%',
      previous: '-16.4%',
    },
    {
      title: 'Bank Holiday',
      country: 'AUD',
      date: '2026-01-26T21:00:00-05:00',
      impact: 'Holiday',
      forecast: '',
      previous: '',
    },
    {
      title: '',
      country: 'EUR',
      date: '2026-06-16T08:30:00Z',
    },
    {
      title: 'Bad Date',
      country: 'GBP',
      date: 'not-a-date',
    },
  ]);

  assert.equal(events.length, 2);
  assert.equal(events[0].country, 'USD');
  assert.equal(events[0].eventTimeUtc, Math.floor(Date.parse('2026-06-16T12:30:00Z') / 1000));
  assert.equal(events[0].forecast, '7.4%');
  assert.equal(events[0].previous, '-16.4%');
  assert.equal(events[0].eventId.length, 24);
  assert.equal(events[1].impact, 'Holiday');
});

test('fetchCalendarEvents throws rate-limit FeedFetchError on Request Denied HTML', async () => {
  const mockFetch = async () => ({
    ok: false,
    status: 200,
    text: async () => "<html><body>You've exceeded the limit for Calendar Export requests. Request Denied</body></html>",
  });

  await assert.rejects(
    () => fetchCalendarEvents({ fetchImpl: mockFetch }),
    (err) => err instanceof FeedFetchError && err.isRateLimited === true
  );
});

test('fetchCalendarEvents throws FeedFetchError on HTTP error', async () => {
  const mockFetch = async () => ({
    ok: false,
    status: 503,
    text: async () => 'Service Unavailable',
  });

  await assert.rejects(
    () => fetchCalendarEvents({ fetchImpl: mockFetch }),
    (err) => err instanceof FeedFetchError && err.status === 503 && !err.isRateLimited
  );
});
