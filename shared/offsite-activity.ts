export interface OffsiteEngagement {
  at: string;
  views: string | null;
  votes: string | null;
  comments: string | null;
}

export interface OffsiteActivity {
  featured: 'Frontpage' | 'Popular' | null;
  deadline: string | null;
  status: 'expired' | 'scheduled' | 'unknown';
}

const usDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function offsiteActivity(platform: string, evidence: string, now = new Date()): OffsiteActivity {
  const badges = platform === 'Slickdeals' ? evidence.split(' · ').slice(1) : [];
  const featured = badges.includes('Frontpage') ? 'Frontpage' : badges.includes('Popular') ? 'Popular' : null;
  const english = evidence.match(/\b(?:expires(?: on)?|valid until)\s+([A-Za-z]+) (\d{1,2}), (\d{4})\b/i);
  const months = 'January February March April May June July August September October November December'.toLowerCase().split(' ');
  const month = english ? months.indexOf(english[1].toLowerCase()) + 1 : 0;
  const date = evidence.match(/(?:\b(?:expires(?: on)?|valid until)\s*[:：]?\s*|(?:有效期至|截止(?:日期)?)[：:\s]*)(\d{4}-\d\d-\d\d)(?![\d-])/i)?.[1]
    ?? evidence.match(/(\d{4}-\d\d-\d\d)\s*(?:为截止日期|截止)/)?.[1]
    ?? (english && month ? `${english[3]}-${String(month).padStart(2,'0')}-${english[2].padStart(2,'0')}` : null);
  const parsed = date ? new Date(date) : null;
  const deadline = parsed && Number.isFinite(+parsed) && parsed.toISOString().slice(0,10) === date ? date! : null;
  const expired = badges.includes('Expired') || /页面已标记过期|(?:^|[.!?。]\s*)this deal has expired\b/i.test(evidence);
  const status = expired || (deadline && usDate.format(now) > deadline) ? 'expired' : deadline ? 'scheduled' : 'unknown';
  return { featured, deadline, status };
}
