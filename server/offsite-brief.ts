import type { DatabaseSync } from 'node:sqlite';
import type { BriefCoverage, BriefOffer, BriefPost, MorningBrief } from '../shared/offsite-brief.ts';
import { offsiteActivity } from '../shared/offsite-activity.ts';
import { recentReach } from './offsite-reach.ts';
import { slickdealsSource, type SourceResult } from '../shared/offsite.ts';

const day = 86_400_000;
const usSites = new Set(['slickdeals.net','dealcatcher.com','freestufffinder.com','thefreebieguy.com','hip2save.com','9to5toys.com']);

export function latestSlickdeals(db: DatabaseSync, brandId: number) {
  const row = db.prepare(`SELECT r.id, s.value FROM offsite_runs r, json_each(r.details) s
    WHERE r.brandId=? AND r.finishedAt IS NOT NULL AND json_extract(s.value,'$.source')=? ORDER BY r.id DESC LIMIT 1`).get(brandId,slickdealsSource);
  return row ? { runId:Number(row.id), result:JSON.parse(String(row.value)) as SourceResult } : null;
}

function market(p: BriefPost) {
  const text = p.title + ' ' + p.evidence;
  const foreign = /\bamazon\.(?:com\.(?:mx|au|br)|co\.(?:uk|jp)|ca|de|fr|es|it|in)\b|\bAmazon (?:Canada|Australia|UK|México)\b/i.test(text)
    || (p.currency && p.currency !== 'USD');
  if (foreign) return 'other';
  const host = new URL(p.url).hostname.toLowerCase().replace(/^www\./,'');
  return usSites.has(host) || /\bamazon\.com\b(?!\.)|\b(?:US only|USA only|ships? (?:only )?to (?:the )?(?:US|USA|United States))\b/i.test(text) ? 'US' : 'unknown';
}

function identity(p: BriefPost) {
  const asin = p.asin || (p.title + ' ' + p.evidence).match(/\b(?:asin\s*[:：]?\s*|amazon\.com\/(?:dp|gp\/product)\/)(B[A-Z0-9]{9})\b/i)?.[1]?.toUpperCase();
  // Keep variant suffixes. A suction rating alone cannot identify a product.
  const models: Record<string, RegExp> = {
    ropvacnic: /\b(?:S1|A1)(?:\s+Pro)?\b/i,
    lefant: /\bM\d{1,3}[A-Z]?(?:[ -](?:Pro|Plus|Max|Ultra))*(?:\+)?(?![\w+])/i,
    roborock: /\b(?:Qrevo[ -](?:Edge|Curv|S|Master|Slim|Pro|MaxV|\d+)|Saros[ -](?:Z?\d+R?)|[QSH]\d+[A-Z]?)(?:[ -](?:[LS]\d+|Edge|Curv|Pro|MaxV?|Plus|Ultra|Flow|Hub|[23]))*(?:-[A-Z])?\+?(?![\w+])/i,
    ilife: /\b(?:[AVWX]\d{1,4}[a-z]?)(?:[ -](?:Max|Plus|Pro))*\b/i,
  };
  const model = models[p.brand.toLowerCase()]?.exec(p.title)?.[0];
  const id = asin ? 'asin:' + asin : model ? 'model:' + model.toUpperCase() : '';
  return { id, model:model?.toUpperCase(), label: model ? p.brand + ' ' + model : p.title, asin };
}

function terms(p: BriefPost) {
  const text = p.title + ' ' + p.evidence;
  return [p.code ? '折扣码 ' + p.code : /\b(?:promo code|with code|use code)\b/i.test(text) ? '需用码' : '',
    /\b(?:coupon|clip the coupon|cupón)\b|优惠券/i.test(text) ? 'Coupon' : '',
    /\b(?:Prime[ -](?:only|exclusive)|Prime members?(?=\s*[:：])|Prime members? only|(?:price|deal|discount|offer) (?:only )?for Prime members?|with Prime membership)\b/i.test(text) ? '限 Prime' : '',
    /\b(?:refurbished|renewed|open.box|used)\b/i.test(text) ? '非全新品' : '',
    /\b(?:bundle|multipack|\d+.pack)\b/i.test(text) ? '组合装' : ''].filter(Boolean).join(' · ');
}

export function initBrief(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS offsite_offer_events (
    eventId INTEGER PRIMARY KEY, entryId INTEGER NOT NULL REFERENCES offsite_entries(id), observedAt TEXT NOT NULL,
    revision INTEGER NOT NULL, priceText TEXT, amount REAL, currency TEXT, code TEXT, title TEXT NOT NULL, evidence TEXT NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS offsite_first_offer ON offsite_offer_events(entryId) WHERE revision=0;
    CREATE TABLE IF NOT EXISTS offsite_brief_reads (username TEXT PRIMARY KEY, cursor INTEGER NOT NULL, seenAt TEXT NOT NULL, startCursor INTEGER, startAt TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS offsite_reach (entryId INTEGER NOT NULL REFERENCES offsite_entries(id), at TEXT NOT NULL, views TEXT, votes TEXT, comments TEXT,
      PRIMARY KEY(entryId,at));
    CREATE TRIGGER IF NOT EXISTS offsite_new_offer AFTER INSERT ON offsite_entries BEGIN
      INSERT INTO offsite_offer_events(entryId,observedAt,revision,priceText,amount,currency,code,title,evidence)
      VALUES(NEW.id,NEW.firstSeen,0,NEW.priceText,NEW.amount,NEW.currency,NEW.code,NEW.title,NEW.evidence); END;
    CREATE TRIGGER IF NOT EXISTS offsite_changed_offer AFTER UPDATE ON offsite_entries
      WHEN NEW.priceText IS NOT NULL AND (NEW.amount IS NOT OLD.amount OR NEW.currency IS NOT OLD.currency OR NEW.code IS NOT OLD.code
        OR (NEW.amount IS NULL AND NEW.priceText IS NOT OLD.priceText))
      BEGIN INSERT INTO offsite_offer_events(entryId,observedAt,revision,priceText,amount,currency,code,title,evidence)
      VALUES(NEW.id,NEW.lastSeen,1,NEW.priceText,NEW.amount,NEW.currency,NEW.code,NEW.title,NEW.evidence); END;
    INSERT OR IGNORE INTO offsite_offer_events(entryId,observedAt,revision,priceText,amount,currency,code,title,evidence)
      SELECT id,firstSeen,0,priceText,amount,currency,code,title,evidence FROM offsite_entries ORDER BY firstSeen,id;`);
}

function postTime(p: BriefPost) {
  if (p.revision || !p.publishedAt) return p.observedAt;
  return p.publishedAt.length === 10 ? p.publishedAt + 'T00:00:00.000Z' : new Date(p.publishedAt).toISOString();
}

const beijingDay = (iso:string) => new Date(Date.parse(iso)+8*3_600_000).toISOString().slice(0,10);

function readWindow(db: DatabaseSync, username: string, until: string, days?: number) {
  const read = db.prepare('SELECT * FROM offsite_brief_reads WHERE username=?').get(username);
  if (!days && read) {
    // Reopen the same morning report during the Beijing workday. On the next
    // day start after the last delivered event, even after a long weekend.
    if (beijingDay(String(read.seenAt)) === beijingDay(until)) {
      return {since:String(read.startAt), after:read.startCursor === null ? null : Number(read.startCursor)};
    }
    return {since:String(read.seenAt), after:Number(read.cursor)};
  }
  return {since:new Date(Date.parse(until)-(days || 1)*day).toISOString(),after:null};
}

export function morningBrief(db: DatabaseSync, username: string, days?: number, now = new Date()): MorningBrief {
  const until = now.toISOString();
  const {since,after} = readWindow(db, username, until, days);
  const cursor = Number(db.prepare('SELECT MAX(eventId) AS n FROM offsite_offer_events').get()?.n || 0);
  const rows = db.prepare(`SELECT e.*,a.url,a.platform,a.asin,a.publishedAt,a.firstSeen,b.name brand,
    a.evidence AS currentEvidence, ${recentReach} AS reach
    FROM offsite_offer_events e JOIN offsite_entries a ON a.id=e.entryId JOIN offsite_brands b ON b.id=a.brandId
    WHERE b.active=1 ORDER BY e.eventId`).all() as unknown as (BriefPost & {reach: string; currentEvidence: string})[];
  const offers: BriefOffer[] = [];
  const groups = new Map<string, BriefOffer>();
  const lows = new Map<string,number>();
  const comparableOffers = new Map<BriefOffer,string>();
  const history = new Map<string, {time:string; amount:number}[]>();
  const unassigned = new Set<number>();
  for (const {reach,currentEvidence,...p} of rows.sort((a,b) => postTime(a).localeCompare(postTime(b)) || a.eventId-b.eventId)) {
    const inWindow = after !== null ? p.eventId > after : p.observedAt >= since;
    const region = market(p);
    if (region !== 'US') { if (inWindow && region === 'unknown') unassigned.add(p.entryId); continue; }
    const product = identity(p);
    if (product.asin) p.asin = product.asin;
    const conditions = terms(p);
    const time = postTime(p);
    const publishedDayOnly = p.publishedAt?.length === 10;
    const recent = publishedDayOnly ? p.publishedAt! >= beijingDay(since) : time >= since;
    const kind = p.revision ? 'updated' : !p.publishedAt ? 'discovered' : recent ? 'published' : 'older';
    // Match only exact comparable prices. Unknown variants, bundles and used offers stand alone.
    const comparable = p.currency === 'USD' && p.amount !== null && !/组合装|非全新品/.test(conditions)
      ? [p.brand,product.id || 'post:'+p.entryId,conditions.replace(/折扣码 \S+/, '需用码')].join('|') : '';
    const prior = comparable ? history.get(comparable) : undefined;
    if (inWindow) {
      p.engagement = JSON.parse(reach);
      p.activity = offsiteActivity(p.platform,currentEvidence,now);
      const price = p.amount !== null && p.currency === 'USD' ? '$' + p.amount.toFixed(2) : p.priceText;
      const strongCode = p.code && /^(?=.*\d)(?=.*[A-Z])[A-Z0-9]{7,}$/.test(p.code) ? p.code : '';
      const key = [p.brand,kind,conditions,price,p.currency, strongCode || product.id || p.entryId].join('|');
      let group = groups.get(key);
      const conflicting = group?.posts.some(other => {
        const known = identity(other);
        return (product.asin && known.asin && product.asin !== known.asin)
          || (product.model && known.model && product.model !== known.model);
      });
      if (!group || conflicting || !price || (!strongCode && !comparable) || Date.parse(time)-Date.parse(postTime(group.posts[0])) > 3*day) {
        const previous = prior?.findLast(h=>h.time < time)?.amount ?? null;
        group = {brand:p.brand,product:product.label,price,conditions,kind,time,previous,windowLow:null,posts:[]};
        groups.set(key,group); offers.push(group);
      }
      if (comparable && (kind === 'published' || kind === 'updated')) {
        lows.set(comparable,Math.min(lows.get(comparable) ?? Infinity,p.amount!));
        comparableOffers.set(group,comparable);
      }
      group.posts.push(p); group.time = time;
    }
    if (comparable && (p.publishedAt || p.revision)) {
      if (!prior) history.set(comparable,[]);
      history.get(comparable)!.push({time,amount:p.amount!});
    }
  }
  for (const [offer,key] of comparableOffers) offer.windowLow = lows.get(key)!;
  const coverage = db.prepare(`SELECT b.id brandId,b.name brand,r.id runId,r.finishedAt at,r.status,r.details
    FROM offsite_brands b LEFT JOIN offsite_runs r ON r.id=(SELECT MAX(id) FROM offsite_runs WHERE brandId=b.id AND source IS NULL AND finishedAt IS NOT NULL)
    WHERE b.active=1 ORDER BY b.id`).all().map(r=>{
    const brandId = Number(r.brandId);
    const slickdeals = latestSlickdeals(db,brandId);
    const details = JSON.parse(String(r.details||'[]')) as SourceResult[];
    if (slickdeals && slickdeals.runId > Number(r.runId)) {
      const index = details.findIndex(s=>s.source===slickdealsSource);
      if (index < 0) details.push(slickdeals.result);
      else details[index] = slickdeals.result;
    }
    const failed = details.filter(s=>s.error).map(s=>s.source);
    let status = String(r.status||'pending');
    if (status==='completed' || status==='partial' || (status==='failed' && details.length)) {
      status = !failed.length ? 'completed' : failed.length===details.length ? 'failed' : 'partial';
    }
    return {brandId,brand:String(r.brand),at:r.at as string|null,status,failed,
      slickdealsIssue:slickdeals?.result.error ? slickdeals.result : null};
  }) satisfies BriefCoverage[];
  return {since,until,cursor,offers:offers.sort((a,b)=>b.time.localeCompare(a.time)),coverage,unassigned:unassigned.size};
}

export function markBriefRead(db: DatabaseSync, username:string, cursor: number, until:string) {
  if (!Number.isSafeInteger(cursor) || cursor < 0 || cursor > Number(db.prepare('SELECT COALESCE(MAX(eventId),0) n FROM offsite_offer_events').get()!.n)
    || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(until) || !Number.isFinite(Date.parse(until)) || Date.parse(until)>Date.now()) throw new Error('晨报阅读位置无效');
  const window = readWindow(db,username,until);
  db.prepare(`INSERT INTO offsite_brief_reads VALUES(?,?,?,?,?) ON CONFLICT(username) DO UPDATE SET cursor=excluded.cursor,seenAt=excluded.seenAt,
    startCursor=excluded.startCursor,startAt=excluded.startAt
    WHERE excluded.cursor>=cursor AND excluded.seenAt>=seenAt`).run(username,cursor,until,window.after,window.since);
}
