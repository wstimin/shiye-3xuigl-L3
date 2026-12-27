export const GB = 1024 ** 3;
export const object = (value: unknown): Record<string, any> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, any>) : {};
export const array = (value: unknown): Record<string, any>[] => (Array.isArray(value) ? value : []);
export const bytes = (gb: unknown) => Math.round(Number(gb) * GB);
export const afterDays = (date: Date, days: number) => new Date(date.getTime() + days * 86400000);

export function displayedTraffic(quota: number, used: number, factor: number) {
  const totalBytes = Math.round(quota * factor),
    usedBytes = Math.min(totalBytes, Math.round(used * factor));
  return { totalBytes, usedBytes, remainingBytes: totalBytes - usedBytes };
}
export function serviceState(
  input: {
    adminDisabled: boolean;
    accountActive: boolean;
    expireAt: Date;
    quota: number;
    used: number;
    serverLimited: boolean;
  },
  now = new Date(),
) {
  if (input.adminDisabled || !input.accountActive) return 'admin_disabled';
  if (input.expireAt <= now) return 'expired';
  if (input.used >= input.quota) return 'exhausted';
  if (input.serverLimited) return 'server_limited';
  return 'active';
}
export function monthlyPeriod(now: Date, resetDay: number, timeZone: string) {
  const parts = (date: Date) =>
    Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      })
        .formatToParts(date)
        .filter((part) => part.type !== 'literal')
        .map((part) => [part.type, Number(part.value)]),
    );
  const local = parts(now);
  const instant = (year: number, month: number) => {
    const day = Math.min(resetDay, new Date(Date.UTC(year, month, 0)).getUTCDate());
    const wall = Date.UTC(year, month - 1, day);
    let result = wall;
    for (let i = 0; i < 2; i++) {
      const p = parts(new Date(result));
      result += wall - Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
    }
    return new Date(result);
  };
  const current = instant(local.year!, local.month!);
  return now >= current
    ? current
    : instant(local.month === 1 ? local.year! - 1 : local.year!, local.month === 1 ? 12 : local.month! - 1);
}
export function accumulateMonitor(
  previous: unknown,
  sample: { rx: number; tx: number; epoch?: string; source: string },
  period: Date,
  now = new Date(),
) {
  const p = object(previous),
    samePeriod = p.period === period.toISOString(),
    valid = [sample.rx, sample.tx].every((value) => Number.isSafeInteger(value) && value >= 0);
  if (!valid) throw Error('面板没有返回有效的流量计数');
  const sameSource = p.source === sample.source && (!p.epoch || !sample.epoch || p.epoch === sample.epoch);
  const delta = (current: number, last: unknown) =>
    samePeriod && sameSource && Number.isSafeInteger(last)
      ? current >= Number(last)
        ? current - Number(last)
        : current
      : 0;
  return {
    ...p,
    period: period.toISOString(),
    rx: sample.rx,
    tx: sample.tx,
    epoch: sample.epoch || '',
    source: sample.source,
    receiveBytes: (samePeriod ? Number(p.receiveBytes || 0) : 0) + delta(sample.rx, p.rx),
    sendBytes: (samePeriod ? Number(p.sendBytes || 0) : 0) + delta(sample.tx, p.tx),
    sampledAt: now.toISOString(),
    accountingSince: samePeriod ? p.accountingSince || now.toISOString() : now.toISOString(),
  };
}
export function serverLimit(offer: { monthlyGb: unknown; direction: string; limitAction: string; monitor: unknown }) {
  const m = object(offer.monitor),
    used =
      offer.direction === 'send'
        ? Number(m.sendBytes || 0)
        : offer.direction === 'receive'
          ? Number(m.receiveBytes || 0)
          : Number(m.sendBytes || 0) + Number(m.receiveBytes || 0);
  const limit = bytes(offer.monthlyGb),
    exceeded = limit > 0 && used >= limit;
  return {
    usedBytes: used,
    limitBytes: limit,
    exceeded,
    salesBlocked: exceeded && offer.limitAction !== 'alert',
    servicesBlocked: exceeded && offer.limitAction === 'disable_services',
  };
}

// Keep paid-through time distinct from the remote cutoff. A delayed sync must
// never let an old traffic pack remain usable in the following period.
export function billingCycle(currentEnd: Date, expiry: Date, days: number, now = new Date()) {
  if (currentEnd > now || currentEnd >= expiry) return currentEnd;
  const duration = days * 86400000;
  const remaining = Math.max(0, Math.ceil((expiry.getTime() - now.getTime()) / duration) - 1);
  return new Date(expiry.getTime() - remaining * duration);
}
