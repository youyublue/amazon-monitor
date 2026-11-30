import type { ReviewEvent, ReviewKind } from './reviews.ts';
import { reviewKindLabels } from './reviews.ts';
import { isMarket, marketConfig } from './markets.ts';
import { channelConfig, isStoreChannel, salesAlertLabels, type SalesAlertType } from './sales.ts';

// A sales notice names its channel; store channels carry their name in the payload.
const channelName = (p: Record<string, any>) => typeof p.label === 'string' ? p.label : !isStoreChannel(p.market) && p.market in channelConfig ? channelConfig[p.market as keyof typeof channelConfig].label : '';

const stars = (rating: unknown) => rating == null ? '' : ` ${rating}★`;
const signed = (n: unknown) => n == null ? '未取得' : `${Number(n) > 0 ? '+' : ''}${n}`;
const stamp = (s: unknown) => typeof s === 'string' ? new Date(s).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '—';
function reviewLine(p: Record<string, any>) {
  return [p.kind ? reviewKindLabels[p.kind as ReviewKind] : '', p.hasMedia ? '含图片/视频' : '', p.author || '', p.title ? `「${p.title}」` : ''].filter(Boolean).join(' · ');
}
export const linkReasons: Record<string, string> = { login: '核对时评论浏览器需要登录', captcha: '核对时遇到验证码', unknown: '原链接页面异常' };
// One title and one detail line per notification.
export function describeEvent(event: ReviewEvent): { title: string; detail: string } {
  const p = event.payload;
  switch (event.type) {
    case 'new_negative': return { title: `新增差评${stars(p.rating)}`, detail: reviewLine(p) };
    case 'new_review': return { title: `新增评论${stars(p.rating)}`, detail: reviewLine(p) };
    case 'suspected_missing': return { title: `${p.vine ? 'Vine 评论' : '评论'}从列表消失，原链接待核对${stars(p.rating)}`, detail: `${reviewLine(p)} · 最后一次看到 ${stamp(p.lastSeen)}；${linkReasons[p.reason] || '原链接暂时无法核对'}，下次采集后再核对` };
    case 'removed': return { title: `${p.vine ? 'Vine 掉评' : '掉评'}${stars(p.rating)}`, detail: `${reviewLine(p)} · 原评论链接已打不开（核对于 ${stamp(p.linkCheckedAt)}）· 最后一次看到 ${stamp(p.lastSeen)}` };
    case 'reappeared': return { title: `评论重新出现${stars(p.rating)}`, detail: reviewLine(p) };
    case 'edited': return { title: `评论被修改 ${p.before?.rating ?? '—'}★→${p.after?.rating ?? '—'}★`, detail: reviewLine(p.after || {}) };
    case 'count_drop': return { title: `文字评论减少 ${Math.abs(Number(p.writtenDelta))} 条，待确认具体评论`, detail: `前台文字评论现为 ${p.writtenTotal ?? '—'} 条` };
    case 'merge_change': return { title: '统计口径变化（变体合并或拆分）', detail: `ratings ${p.ratingsBefore ?? '—'} → ${p.ratingsAfter ?? '—'}；同系列文字评论 ${p.familyWrittenBefore ?? '—'} → ${p.familyWrittenAfter ?? '—'}` };
    case 'login_required': return { title: '评论浏览器需要重新登录', detail: '在运行服务的 Mac 上点“打开评论浏览器”登录亚马逊，下一个时段会自动重试' };
    case 'verification_required': return { title: '评论页要求验证码', detail: '在运行服务的 Mac 上点“打开评论浏览器”处理，下一个时段会自动重试' };
    case 'review_limited': return { title: `${isMarket(p.market) ? marketConfig[p.market].label : String(p.market || '评论')}评论疑似被限流，已自动暂停`, detail: `连续 ${p.failures ?? 2} 个商品未能核对评论筛选（常见于精简版限流页），已自动暂停至 ${p.pausedUntil ?? '—'}；可在“采集设置”中调整恢复日期` };
    case 'login_failures': return { title: '网站登录失败次数异常', detail: `过去 ${p.minutes ?? 60} 分钟内有 ${p.failures ?? '多'} 次登录失败，可能有人在尝试密码；可在“账号管理”的登录记录里查看来源` };
    case 'sales_alerts': return { title: `${channelName(p)} ${p.count ?? 0} 个产品销量异动`, detail: [...new Set(((p.items || []) as { type: SalesAlertType }[]).map(i => salesAlertLabels[i.type]))].join('、') };
    case 'sales_sync_failed': return { title: '领星销量更新失败', detail: `${channelName(p)}：${p.error ?? '未知错误'}` };
    case 'daily_summary': return { title: '每日汇总', detail: `新增 ${p.newReviews ?? 0} 条（差评 ${p.newNegative ?? 0}）· 掉评 ${p.removed ?? 0}（Vine ${p.vineRemoved ?? 0}）· 点星 ${signed(p.ratingOnlyDelta)}` };
  }
}
