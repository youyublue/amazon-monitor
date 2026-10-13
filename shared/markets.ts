import type { Currency, Market } from './types.ts';

// One entry per Amazon marketplace. Every marketplace-specific rule lives here so
// collectors, parsers, exports and the UI never branch on market codes directly.
export interface MarketConfig {
  code: Market; label: string; shortLabel: string;
  host: string; currency: Currency; fractionDigits: 0 | 2;
  language: string | null; locale: string; timezoneId: string;
  profileDir: string; requiresVisible: boolean;
  defaultZip: string; zipPattern: RegExp; zipHint: string;
  cookieRejectLabel: string | null;
  roboticCategories: string[];
}
export const markets: readonly Market[] = ['US', 'DE', 'JP', 'MX'];
export const marketConfig: Record<Market, MarketConfig> = {
  US: { code: 'US', label: '美国站', shortLabel: '美国', host: 'www.amazon.com', currency: 'USD', fractionDigits: 2, language: 'en_US', locale: 'en-US', timezoneId: 'America/New_York', profileDir: 'browser-profile', requiresVisible: false, defaultZip: '10001', zipPattern: /^\d{5}$/, zipHint: '5 位数字，如 90003', cookieRejectLabel: null, roboticCategories: ['Robotic Vacuums'] },
  DE: { code: 'DE', label: '德国站', shortLabel: '德国', host: 'www.amazon.de', currency: 'EUR', fractionDigits: 2, language: null, locale: 'de-DE', timezoneId: 'Europe/Berlin', profileDir: 'browser-profile-de', requiresVisible: true, defaultZip: '10115', zipPattern: /^\d{5}$/, zipHint: '5 位数字，如 10115', cookieRejectLabel: 'Ablehnen', roboticCategories: ['Staubsaugroboter', 'Saugroboter', 'Staubsauger-Roboter'] },
  JP: { code: 'JP', label: '日本站', shortLabel: '日本', host: 'www.amazon.co.jp', currency: 'JPY', fractionDigits: 0, language: 'ja_JP', locale: 'ja-JP', timezoneId: 'Asia/Tokyo', profileDir: 'browser-profile-jp', requiresVisible: false, defaultZip: '100-0001', zipPattern: /^\d{3}-\d{4}$/, zipHint: '7 位数字带连字符，如 100-0001', cookieRejectLabel: null, roboticCategories: ['ロボット型クリーナー', 'ロボット掃除機'] },
  MX: { code: 'MX', label: '墨西哥站', shortLabel: '墨西哥', host: 'www.amazon.com.mx', currency: 'MXN', fractionDigits: 2, language: 'es_MX', locale: 'es-MX', timezoneId: 'America/Mexico_City', profileDir: 'browser-profile-mx', requiresVisible: false, defaultZip: '06600', zipPattern: /^\d{5}$/, zipHint: '5 位数字，如 06600', cookieRejectLabel: null, roboticCategories: ['Robots Aspiradores', 'Aspiradoras Robot'] },
};
export function marketFromHost(host: string): Market | null {
  const bare = host.toLowerCase().replace(/^www\./, '');
  return markets.find(m => marketConfig[m].host.replace(/^www\./, '') === bare) ?? null;
}
export function productUrl(market: Market, asin: string): string {
  const config = marketConfig[market];
  return `https://${config.host}/dp/${asin}${config.language ? `?language=${config.language}` : ''}`;
}
export const isMarket = (value: unknown): value is Market => typeof value === 'string' && (markets as readonly string[]).includes(value);
