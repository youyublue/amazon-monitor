import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { OffsiteMonitor } from '../server/offsite.ts';
import { morningBrief, markBriefRead, initBrief } from '../server/offsite-brief.ts';
import { readTelegram } from '../server/offsite-sources.ts';
import { permissionFor } from '../server/auth.ts';
import type { OffsiteInput } from '../shared/offsite.ts';

test('US morning report groups matching sources, compares promotions and keeps uncertain and historical posts apart',()=>{
  const db=new DatabaseSync(':memory:');
  try {
    const m = new OffsiteMonitor(db,[]);
    m.setActive(1,false);
    const id=m.addBrand('Lefant');
    const now=new Date();
    const at=(hours:number)=>new Date(+now-hours*3600000).toISOString();
    const item:OffsiteInput={url:'https://slickdeals.net/f/333-a',title:'Lefant M210 Pro',platform:'Slickdeals',evidence:'only $69. Free shipping for Prime members.',amount:69,priceText:'$69',currency:'USD',code:'OLD3CODE',publishedAt:at(72)};
    m.record(id,item);
    const sale={...item,url:'https://slickdeals.net/f/334-a',amount:59,priceText:'$59',code:'NEW3CODE',publishedAt:at(2)};
    m.record(id,sale);
    m.record(id,{...sale,url:'https://www.dealcatcher.com/deal',platform:'DealCatcher',publishedAt:at(1)});
    m.record(id,{...sale,url:'https://t.me/sale/10',platform:'Telegram',evidence:'Only USD$59'});
    m.record(id,{...sale,url:'https://t.me/sale/11',platform:'Telegram',evidence:'on amazon.com.mx'});
    m.record(id,{...sale,url:'https://t.me/sale/12',platform:'Telegram',evidence:'amazon.com/dp/B012345678',publishedAt:undefined,views:'2.3K'});
    const report=m.brief('viewer');
    const published=report.offers.filter(o=>o.kind==='published');
    assert.ok(!published[0].conditions.includes('Prime'));assert.equal(published.length,1);assert.equal(published[0].posts.length,2);assert.equal(published[0].previous,69);
    assert.equal(report.offers.filter(o=>o.kind==='older').length,1);assert.equal(report.unassigned,1);
    assert.equal(report.offers.find(o=>o.kind==='discovered')!.posts[0].engagement?.[0].views,'2.3K');
    const prime={...sale,title:'Prime Members: Lefant M210 Pro',url:'https://slickdeals.net/f/336-a',amount:45,priceText:'$45'};
    m.record(id,prime);
    assert.equal(m.brief('viewer').offers.find(o=>o.price==='$45.00')?.previous,null);
    assert.match(m.brief('viewer').offers.find(o=>o.price==='$45.00')!.conditions,/限 Prime/);
    const count=m.brief('viewer').cursor;
    m.record(id,sale);initBrief(db);assert.equal(m.brief('viewer').cursor,count);
    m.record(id,{...sale,amount:49,priceText:'$49'});
    const changed=m.brief('viewer').offers.find(o=>o.kind==='updated')!;
    assert.equal(changed.price,'$49.00');assert.equal(changed.previous,59);
    assert.ok(m.brief('viewer').offers.some(o=>o.price==='$59.00' && o.windowLow===49));
    assert.equal(report.coverage[0].status,'pending');
  } finally {db.close();}
});

test('reading is per account, stable within a Beijing day, catches up after a weekend and excludes stale acknowledgments',()=>{
  const db=new DatabaseSync(':memory:');
  try {
    new OffsiteMonitor(db,[]);
    const friday='2024-11-01T01:00:00.000Z', monday=new Date('2024-11-04T01:00:00Z');
    db.prepare('UPDATE offsite_offer_events SET observedAt=?').run(friday);
    const first=morningBrief(db,'a',undefined,new Date(friday));
    markBriefRead(db,'a',first.cursor,friday);
    assert.equal(morningBrief(db,'a',undefined,new Date('2024-11-01T03:00:00Z')).since,first.since);
    const next=morningBrief(db,'a',undefined,monday);
    assert.equal(next.since,friday);assert.equal(next.offers.length,0);
    assert.notEqual(morningBrief(db,'b',undefined,monday).since,friday);
    markBriefRead(db,'a',next.cursor,next.until);markBriefRead(db,'a',0,friday);
    assert.equal(morningBrief(db,'a',undefined,monday).since,friday);
    assert.throws(()=>markBriefRead(db,'a',next.cursor+100,next.until));
    assert.equal(permissionFor('POST','/api/offsite/brief/read',{}),null);
  } finally {db.close();}
});

test('Telegram stores displayed reach and retains a linked storefront for country attribution',()=>{
  const html='<div class="tgme_channel_history"><div class="tgme_widget_message" data-post="DescuentosTech/11"><div class="tgme_widget_message_text">Lefant only USD$59 <a href="https://www.amazon.com/dp/B012345678?tag=example">oferta</a></div><span class="tgme_widget_message_views">1.2K</span></div></div>';
  const [post]=readTelegram(html,'Lefant');
  assert.equal(post.views,'1.2K');assert.match(post.evidence,/amazon\.com\/dp\/B012345678/);
});

test('historical expiry evidence and per-post metrics are shared by the morning brief and promotion records',()=>{
  const db = new DatabaseSync(':memory:');
  try {
    const m = new OffsiteMonitor(db,[]);
    const row = m.view().entries.find(entry=>entry.platform==='DealCatcher')!;
    assert.equal(row.activity.deadline,'2026-11-05');
    const item = { url:'https://slickdeals.net/f/1234-ropvacnic', platform:'Slickdeals', title:'ROPVACNIC S1', evidence:'ROPVACNIC S1 · Popular',
      views:'1.9K', votes:'+4', comments:'0', currency:'USD', amount:59.99, priceText:'$59.99', discovery:'test' };
    m.record(1,item);
    assert.equal(m.view().entries.find(entry=>entry.url===item.url)!.activity.featured,'Popular');
    m.record(1,{...item,evidence:'ROPVACNIC S1 · Expired',views:undefined,votes:undefined,comments:undefined});
    const record = m.view().entries.find(entry=>entry.url===item.url)!;
    const post = m.brief('viewer',1).offers.flatMap(offer=>offer.posts).find(entry=>entry.entryId===record.id)!;
    assert.equal(record.activity.status,'expired');
    assert.deepEqual(post.activity,record.activity);
    assert.deepEqual(post.engagement,record.engagement);
    assert.equal(post.engagement[0].comments,'0');
  } finally { db.close(); }
});
