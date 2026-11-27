import assert from 'node:assert/strict';
import test from 'node:test';
import { matchesChannelFilter, parseKeywordList } from '../src/services/filterMatcher.js';

const sampleEvent = {
  eventId: 'ev1',
  title: 'Core CPI m/m',
  country: 'USD',
  impact: 'High',
  eventTimeUtc: 1781613000,
  forecast: '0.3%',
  previous: '0.2%',
};

test('parseKeywordList trims, lowercases, and deduplicates', () => {
  assert.deepEqual(parseKeywordList(' CPI , nfp, cpi , , Speaks '), ['cpi', 'nfp', 'speaks']);
  assert.deepEqual(parseKeywordList(''), []);
});

test('matchesChannelFilter supports ALL currency wildcard and impact filters', () => {
  assert.equal(
    matchesChannelFilter(sampleEvent, {
      currencies: ['ALL'],
      impacts: ['High', 'Medium'],
    }),
    true
  );

  assert.equal(
    matchesChannelFilter(sampleEvent, {
      currencies: ['EUR', 'GBP'],
      impacts: ['High'],
    }),
    false
  );
});

test('matchesChannelFilter applies include and exclude keywords case-insensitively', () => {
  assert.equal(
    matchesChannelFilter(sampleEvent, {
      currencies: ['USD'],
      impacts: ['High'],
      keywordsInclude: ['cpi', 'fomc'],
      keywordsExclude: ['speaks'],
    }),
    true
  );

  assert.equal(
    matchesChannelFilter(sampleEvent, {
      currencies: ['USD'],
      impacts: ['High'],
      keywordsInclude: ['nfp'],
      keywordsExclude: [],
    }),
    false
  );

  assert.equal(
    matchesChannelFilter(sampleEvent, {
      currencies: ['USD'],
      impacts: ['High'],
      keywordsInclude: [],
      keywordsExclude: ['core'],
    }),
    false
  );
});
