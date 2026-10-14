// Beijing time has no daylight saving, so slots are computed with a fixed +08:00 offset.
const beijingOffset = 8 * 60;
const dayMinutes = 24 * 60;

// Price checks run every `intervalHours` on the grid aligned to the base time (same rule as
// server priceScheduleSlot). Returns the first slot strictly after `now`.
export function nextPriceSlot(now: Date, time: string, intervalHours: number): Date {
  const [hour, minute] = time.split(':').map(Number);
  const interval = intervalHours * 60;
  const phase = (hour * 60 + minute) % interval;
  const local = Math.floor(now.getTime() / 60000) + beijingOffset;
  const dayStart = local - (((local % dayMinutes) + dayMinutes) % dayMinutes);
  const current = local - dayStart;
  const nextInDay = current < phase ? phase : phase + (Math.floor((current - phase) / interval) + 1) * interval;
  const slot = nextInDay < dayMinutes ? dayStart + nextInDay : dayStart + dayMinutes + phase;
  return new Date((slot - beijingOffset) * 60000);
}
export function countdownText(ms: number): string {
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return '即将开始';
  const hours = Math.floor(minutes / 60); const rest = minutes % 60;
  return hours ? `还有 ${hours} 小时${rest ? ` ${rest} 分` : ''}` : `还有 ${rest} 分钟`;
}
