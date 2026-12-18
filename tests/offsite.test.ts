import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { runInNewContext } from 'node:vm';
import { OffsiteMonitor } from '../server/offsite.ts';
import { offerPrice, readFeed, readTelegram } from '../server/offsite-sources.ts';
import { postIdentity, slickdealsWindowHeld } from '../shared/offsite.ts';
import { permissionFor } from '../server/auth.ts';
import { SlickdealsVerification, slickdealsScript, slickdealsSource } from '../server/offsite-slickdeals.ts';

test('original post IDs survive tracking and mobile versions; separate publications remain distinct', () => {
  assert.equal(postIdentity('https://m.facebook.com/permalink.php?id=123&story_fbid=45&fbclid=xy'), postIdentity('https://www.facebook.com/123/posts/45'));
  assert.equal(postIdentity('https://t.me/s/TestFeed/189?single'),postIdentity('https://t.me/testfeed/189'));
  assert.equal(postIdentity('https://slickdeals.net/f/123-old?utm_medium=x'),postIdentity('https://slickdeals.net/f/123-new'));
  assert.notEqual(postIdentity('https://example.com/?p=1'),postIdentity('https://example.com/?p=2'));
  assert.throws(() => postIdentity('javascript:alert(1)'));
});
test('deal prices preserve approximate cents, original currency and exclude code values', () => {
  assert.deepEqual(offerPrice('Only $69.xx (Reg $140)','USD'),{priceText:'$69.xx',currency:'USD',amount:undefined});
  assert.deepEqual(offerPrice('✨Por solo✨ USD$69 Código ABCD $10 Descuento'),{priceText:'USD$69',currency:'USD',amount:69});
  assert.deepEqual(offerPrice('save $60 at checkout'),{});
  assert.deepEqual(offerPrice('Just $59✅'),{priceText:'$59',currency:undefined,amount:59});
});
test('a qualified original offer in the feed takes precedence over the rounded headline', () => {
  const feed = '<rss><channel><item><title>Robot vacuum only $59</title><link>https://example.com/ropvacnic</link><description>Get a ROPVACNIC for just $59.xx with code FGEQOIYR (Reg. $140)! Shipping is free over $35.</description></item></channel></rss>';
  const [entry] = readFeed(feed,'ROPVACNIC','Sample','Sample',true);
  assert.equal(entry.priceText,'$59.xx'); assert.equal(entry.amount,undefined); assert.equal(entry.code,'FGEQOIYR');
});
test('extracts Telegram messages separately with original dates, links and codes', () => {
  const msg = (id: number, brand: string) => `<div data-post="DescuentosTech/${id}" class="tgme_widget_message"><div class="tgme_widget_message_text">Por solo USD$59<br>Código: SAVEDEAL 🏷️ ${brand} S1 👉 https://www.facebook.com/123/posts/45</div><a class="tgme_widget_message_date"><time datetime="2026-08-01T10:00:00+00:00"></time></a></div>`;
  const rows = readTelegram('<section class="tgme_channel_history">' + msg(1,'ROPVACNIC') + msg(2,'Other') + '</section>', 'ROPVACNIC');
  assert.equal(rows.length,1); assert.equal(rows[0].code,'SAVEDEAL'); assert.equal(rows[0].priceText,'USD$59');
  assert.equal(rows[0].publishedAt,'2026-08-01T10:00:00.000Z'); assert.equal(rows[0].url,'https://t.me/DescuentosTech/1');
  assert.throws(() => readTelegram('<html>Unavailable</html>','ROPVACNIC'));
});
test('index dates, store listings and unrelated matches stay out of Facebook search', () => {
  const item = (link: string, title: string) => `<item><title>${title}</title><link>${link}</link><pubDate>Fri, 20 Nov 2026 23:00:00 GMT</pubDate></item>`;
  const feed = '<rss><channel>' + item('https://facebook.com/abc/posts/12','Ropvacnic deal just $75') + item('https://www.amazon.com/dp/123','Ropvacnic deal') + item('https://facebook.com/abc/posts/32','Other brand') + '</channel></rss>';
  const results = readFeed(feed,'ROPVACNIC','Bing · Facebook');
  assert.equal(results.length,1); assert.equal(results[0].platform,'Facebook'); assert.equal(results[0].publishedAt,undefined);
  assert.throws(() => readFeed('unavailable','ROPVACNIC','RSS'));
});
test('repeat scans, cross-posts, failed source and restart preserve evidence and brand isolation', async () => {
  const db = new DatabaseSync(':memory:');
  let item = {url:'https://deals.example.com/post?utm_medium=fb',platform:'Sample',title:'ROPVACNIC deal',evidence:'just $59.99',priceText:'$59.99',currency:'USD',amount:59.99,code:'JPYEM9FK',discovery:'sample'};
  const monitor = new OffsiteMonitor(db,[{name:'sample',collect:async () => [item,{...item,url:'https://deals.example.com/post'}]},{name:'blocked',collect:async () => {throw new Error('HTTP 403');}}]);
  monitor.scan(1); assert.throws(() => monitor.scan(1)); await monitor.idle();
  const view = monitor.view(); assert.equal(view.runs[0].status,'partial'); assert.equal(view.runs[0].details[0].added,1);
  const entry = view.entries.find(r=>r.platform==='Sample')!; assert.equal(entry.related,2); assert.equal(entry.publishedAt,null);
  item = {...item,title:'ROPVACNIC coupon'}; monitor.scan(1); await monitor.idle();
  const again = monitor.view(); assert.equal(again.runs[0].details[0].added,0); assert.equal(again.entries.length,view.entries.length);
  assert.equal(again.entries.find(r=>r.id===entry.id)?.firstSeen,entry.firstSeen);
  const other = monitor.addBrand('Other'); assert.equal(monitor.addBrand('OTHER'),other); assert.equal(monitor.view(other).entries.length,0);
  monitor.setActive(other,false); assert.throws(() => monitor.scan(other)); assert.throws(() => monitor.view(-1));
  assert.equal(new OffsiteMonitor(db).view().entries.length,view.entries.length);
  assert.equal(permissionFor('POST','/api/offsite/scan',{}),'collect'); assert.equal(permissionFor('POST','/api/offsite/entries',{}),'add');
  db.close();
});

test('the Slickdeals browser script parses as an ES module', () => {
  const check = spawnSync(process.execPath, ['--check','--input-type=module'], {
    input: slickdealsScript('ILIFE','inspect'), encoding:'utf8',
  });
  assert.equal(check.status,0,check.stderr);
});

test('Slickdeals keeps access checks open and reports later brands waiting on the same window', async () => {
  const cases = [
    {title:'Just a moment…', heading:'Verify you are human', verification:true, kept:true, message:'Verify you are human'},
    {title:'Just a moment…', heading:'Checking your browser', verification:false, kept:true, message:'访问检查仍未完成'},
    {title:'请稍候…', heading:'slickdeals.net', verification:false, kept:true, message:'访问检查仍未完成'},
    {title:'請稍候…', heading:'驗證您是人類', verification:true, kept:true, message:'驗證您是人類'},
    {title:'Slickdeals', heading:'Page is temporarily unavailable', verification:false, kept:false, message:'Page is temporarily unavailable'},
  ];
  for (const example of cases) {
    let ownership = 'agent';
    let requests = 0;
    let output = '';
    const page = {
      goto:async () => { requests++; },
      waitForFunction:async () => { throw new Error('timed out'); },
      evaluate:async (read: () => unknown) => read(),
    };
    const task = {
      spaceId:42,
      pages:async () => [page],
      handOff:async () => { ownership = 'agentDelegatedToUser'; },
      finish:async () => { ownership = 'closed'; },
    };
    const context = {
      console:{log:(line: string) => { output = line; }},
      location:{hostname:'slickdeals.net'},
      document:{title:example.title,querySelectorAll:() => [{textContent:example.heading}]},
      listTaskSpaces:async () => [{id:42, name:'星图站外推广 · Slickdeals', ownership}],
      taskSpace:async () => task,
    };
    const collect = async (brand: string) => {
      await runInNewContext('(async () => {' + slickdealsScript(brand,'collect') + '})()',context);
      return JSON.parse(output.replace('__STARMAP_EGO__',''));
    };
    const result = await collect('ILIFE');
    assert.equal(Boolean(result.needsVerification),example.verification);
    assert.ok((result.pageDetail || result.error).includes(example.message));
    assert.equal(ownership,example.kept ? 'agentDelegatedToUser' : 'closed');
    if (example.kept) assert.deepEqual(await collect('EASINE'),{error:slickdealsWindowHeld});
    assert.equal(requests,1);
  }
});

test('Slickdeals verification is actionable and a successful retry preserves other sources and the full scan schedule', async () => {
  const db = new DatabaseSync(':memory:');
  let requireVerification = true;
  let otherCalls = 0;
  const monitor = new OffsiteMonitor(db,[
    {name:slickdealsSource,collect:async (_brand,_signal,resume)=>{
      assert.equal(resume,!requireVerification);
      if (requireVerification) throw new SlickdealsVerification();
      return [];
    }},
    {name:'Another source',collect:async ()=>{otherCalls++; throw new Error('HTTP 503');}},
  ]);
  try {
    monitor.scan(1);
    await monitor.idle();
    assert.equal(monitor.view(1).slickdealsIssue?.needsVerification,true);
    const before = monitor.brief('tester',1).coverage[0];
    assert.equal(before.slickdealsIssue?.needsVerification,true);

    requireVerification = false;
    monitor.scan(1,true);
    await monitor.idle();
    const view = monitor.view(1);
    assert.equal(otherCalls,1);
    assert.equal(view.slickdealsIssue,null);
    assert.deepEqual(view.runs[0].details.map(source=>source.source),[slickdealsSource]);
    assert.equal(view.runs[0].source,slickdealsSource);
    assert.equal(view.runs[1].details[0].needsVerification,true);
    const after = monitor.brief('tester',1).coverage[0];
    assert.equal(after.at,before.at);
    assert.deepEqual(after.failed,['Another source']);
    assert.equal(after.status,'partial');

    db.exec("UPDATE offsite_runs SET startedAt='2000-01-01T00:00:00.000Z' WHERE source IS NULL");
    requireVerification = true;
    monitor.start();
    await monitor.idle();
    assert.equal(otherCalls,2);
    assert.equal(permissionFor('POST','/api/offsite/slickdeals/inspect',{}),'collect');
  } finally {await monitor.stop(); db.close();}
});

test('Slickdeals matches the requested brand, prefers title cents, and stores the original zoned publication time', async () => {
  const { parseSlickdeals } = await import('../server/offsite-slickdeals.ts');
  const card = { id:'20234280',url:'/f/20234280-ropvacnic-robot?src=SDSearch',title:'ROPVACNIC Robot Vacuum $59.99',price:'$60',
    posted:'Oct 31, 2026 6:54 AM', iso:'2026-10-30T15:54:35-07:00', badge:'Expired',votes:'+4',comments:'1' };
  const brand = 'ROPVACNIC';
  const heading = 'Results for "ROPVACNIC" (2)';
  const {rows} = parseSlickdeals({heading,cards:[card,{...card,id:'44',url:'/f/44-other',title:'Other brand'}]},brand);
  assert.equal(rows.length,1); assert.equal(rows[0].amount,59.99); assert.equal(rows[0].publishedAt,'2026-10-30T22:54:35.000Z');
  assert.equal(rows[0].discovery,slickdealsSource); assert.equal(rows[0].votes,'+4'); assert.equal(rows[0].comments,'1');
  assert.throws(()=>parseSlickdeals({heading:'Just a moment',cards:[]},brand));
  assert.throws(()=>parseSlickdeals({heading,cards:[]},brand));
  assert.equal(parseSlickdeals({heading:'Results for "ROPVACNIC" (0)',cards:[]},brand).rows.length,0);
  const db = new DatabaseSync(':memory:');
  try {
    const monitor = new OffsiteMonitor(db);
    assert.equal(monitor.record(1,rows[0]),false);
    const saved = monitor.view(1).entries.find(e=>e.platform==='Slickdeals')!;
    assert.equal(saved.publishedAt,rows[0].publishedAt); assert.equal(saved.code,'JPYEM9FK'); assert.equal(saved.asin,'B0GDXV2KJ4');
  } finally {db.close();}
});

test('expiry comes from explicit labels and valid deadlines without assuming an unknown offer is active', async()=>{
  const { offsiteActivity } = await import('../shared/offsite-activity.ts');
  const before = new Date('2026-11-05T23:00:00Z');
  const after = new Date('2026-11-06T09:00:00Z');
  assert.equal(offsiteActivity('DealCatcher','Expires November 5, 2026.',before).status,'scheduled');
  assert.equal(offsiteActivity('DealCatcher','2026-11-05 为截止日期。',after).status,'expired');
  assert.equal(offsiteActivity('DealCatcher','This deal has expired.',before).status,'expired');
  assert.equal(offsiteActivity('Slickdeals','Previously expired. Back today.',after).status,'unknown');
  assert.equal(offsiteActivity('Blog','Expires 2026-02-30',after).status,'unknown');
});
