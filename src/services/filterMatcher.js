/**
 * Parses a comma-separated keyword string into a normalized lowercase array.
 */
export function parseKeywordList(raw) {
  if (!raw || typeof raw !== 'string') return [];
  const seen = new Set();
  const result = [];

  for (const part of raw.split(',')) {
    const cleaned = part.trim().toLowerCase();
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      result.push(cleaned);
    }
  }
  return result;
}

/**
 * Evaluates whether a calendar event satisfies a channel's filter rules.
 */
export function matchesChannelFilter(event, filter) {
  const currencies = filter.currencies ?? [];
  const impacts = filter.impacts ?? [];
  const include = filter.keywordsInclude ?? [];
  const exclude = filter.keywordsExclude ?? [];

  const currencyOk = currencies.includes('ALL') || currencies.includes(event.country);
  if (!currencyOk) return false;

  const impactOk = impacts.includes(event.impact);
  if (!impactOk) return false;

  const titleLower = event.title.toLowerCase();

  if (include.length > 0) {
    const hasInclude = include.some((kw) => titleLower.includes(kw.toLowerCase()));
    if (!hasInclude) return false;
  }

  if (exclude.length > 0) {
    const hasExclude = exclude.some((kw) => titleLower.includes(kw.toLowerCase()));
    if (hasExclude) return false;
  }

  return true;
}
