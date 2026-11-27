export const FEED_URL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'CHF', 'NZD', 'CNY'];

export const CURRENCY_FLAGS = {
  USD: '🇺🇸',
  EUR: '🇪🇺',
  GBP: '🇬🇧',
  JPY: '🇯🇵',
  AUD: '🇦🇺',
  CAD: '🇨🇦',
  CHF: '🇨🇭',
  NZD: '🇳🇿',
  CNY: '🇨🇳',
};

export const IMPACTS = ['High', 'Medium', 'Low', 'Holiday'];

export const IMPACT_META = {
  High: { rank: 4, color: 0xe74c3c, emoji: '🔴', label: 'High' },
  Medium: { rank: 3, color: 0xe67e22, emoji: '🟠', label: 'Medium' },
  Low: { rank: 2, color: 0xf1c40f, emoji: '🟡', label: 'Low' },
  Holiday: { rank: 1, color: 0x95a5a6, emoji: '⚪', label: 'Holiday' },
};

export const LEAD_MINUTE_OPTIONS = [
  { value: 60, label: '60m before', description: 'Ping 1 hour before release' },
  { value: 30, label: '30m before', description: 'Ping 30 minutes before release' },
  { value: 15, label: '15m before', description: 'Ping 15 minutes before release' },
  { value: 5, label: '5m before', description: 'Ping 5 minutes before release' },
  { value: 0, label: 'At release (T-0)', description: 'Ping right at the scheduled release time' },
];

export const MENTION_TYPES = ['none', 'here', 'everyone', 'role'];

export const TIMEZONE_OPTIONS = [
  { value: 'AUTO', label: 'Auto (Discord Local Time)', description: 'Each user sees their own local clock' },
  { value: 'UTC', label: 'UTC', description: 'Coordinated Universal Time' },
  { value: 'America/New_York', label: 'New York (ET)', description: 'US Eastern / Forex Factory default' },
  { value: 'America/Chicago', label: 'Chicago (CT)', description: 'US Central / CME futures time' },
  { value: 'Europe/London', label: 'London (GMT/BST)', description: 'UK / London session' },
  { value: 'Europe/Berlin', label: 'Frankfurt / Berlin (CET)', description: 'Eurozone session' },
  { value: 'Asia/Dubai', label: 'Dubai (GST)', description: 'Gulf Standard Time (UTC+4)' },
  { value: 'Asia/Kolkata', label: 'India (IST)', description: 'Indian Standard Time (UTC+5:30)' },
  { value: 'Asia/Singapore', label: 'Singapore (SGT)', description: 'Singapore / HK (UTC+8)' },
  { value: 'Asia/Tokyo', label: 'Tokyo (JST)', description: 'Japan Standard Time (UTC+9)' },
  { value: 'Australia/Sydney', label: 'Sydney (AET)', description: 'Australian Eastern Time' },
];

export const DEFAULT_CHANNEL_FILTER = {
  currencies: ['ALL'],
  impacts: ['High'],
  leadMinutes: [15, 0],
  keywordsInclude: [],
  keywordsExclude: [],
  mentionType: 'none',
  mentionRoleId: null,
  timezone: 'AUTO',
  enabled: true,
};
