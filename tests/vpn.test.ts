import { ledgerEntry, ledgerFilter } from '../apps/api/src/modules/finance/ledger.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  accumulateMonitor,
  afterDays,
  billingCycle,
  bytes,
  displayedTraffic,
  monthlyPeriod,
  serverLimit,
  serviceState,
} from '../apps/api/src/modules/vpn/vpn-rules.js';
import { clashSubscription, clashProxy } from '../apps/api/src/modules/vpn/vpn-subscription.js';
import { registrationSchema, vpnPlanSchema, vpnRenewSchema } from '@shiye/shared';

test('early renewal retains current traffic, then rolls once per paid period', () => {
  const end = new Date('2026-03-02T08:00:00Z'),
    paid = afterDays(end, 90);
  assert.deepEqual(billingCycle(end, paid, 30, afterDays(end, -1)), end);
  assert.deepEqual(billingCycle(end, paid, 30, end), afterDays(end, 30));
  assert.deepEqual(billingCycle(end, paid, 30, afterDays(end, 45)), afterDays(end, 60));
  assert.deepEqual(billingCycle(end, paid, 30, afterDays(end, 91)), paid);
  const late = afterDays(end, 3);
  assert.deepEqual(billingCycle(end, afterDays(late, 30), 30, late), afterDays(late, 30));
});
test('monthly period respects local midnight and short months independently of customer quota', () => {
  const start = monthlyPeriod(new Date('2026-02-27T16:00Z'), 31, 'Asia/Shanghai');
  assert.equal(start.toISOString(), '2026-02-27T16:00:00.000Z');
  assert.equal(
    monthlyPeriod(new Date('2026-02-27T15:59Z'), 31, 'Asia/Shanghai').toISOString(),
    '2026-01-30T16:00:00.000Z',
  );
  const sample = (rx: number, tx: number) => ({ rx: bytes(rx), tx: bytes(tx), source: 'host' });
  const initial = accumulateMonitor(null, sample(10, 20), start);
  const monitor = accumulateMonitor(initial, sample(11, 22), start);
  for (const [direction, gb] of [
    ['receive', 1],
    ['send', 2],
    ['both', 3],
  ] as const) {
    const limit = serverLimit({ monthlyGb: 2, direction, monitor, limitAction: 'pause_sales' });
    assert.equal(limit.usedBytes, bytes(gb));
    assert.equal(limit.salesBlocked, gb >= 2);
    assert.equal(limit.servicesBlocked, false);
  }
  assert.equal(accumulateMonitor(monitor, sample(12, 24), afterDays(start, 31)).sendBytes, 0);
  assert.equal(accumulateMonitor(monitor, sample(1, 1), start).sendBytes, bytes(3));
  assert.deepEqual(displayedTraffic(bytes(50), bytes(1), 2), {
    totalBytes: bytes(100),
    usedBytes: bytes(2),
    remainingBytes: bytes(98),
  });
});
test('expiry, exhaustion, manual disable and server limit are separate reasons', () => {
  const now = new Date(),
    base = {
      adminDisabled: false,
      accountActive: true,
      serverLimited: false,
      used: 1,
      quota: 2,
      expireAt: afterDays(now, 1),
    };
  assert.equal(serviceState(base, now), 'active');
  assert.equal(serviceState({ ...base, expireAt: now }, now), 'expired');
  assert.equal(serviceState({ ...base, used: 2 }, now), 'exhausted');
  assert.equal(serviceState({ ...base, adminDisabled: true }, now), 'admin_disabled');
  assert.equal(serviceState({ ...base, serverLimited: true }, now), 'server_limited');
});
test('Clash delivery handles TLS, reality, anytls and refuses incomplete nodes', () => {
  const uri = 'vless://demo@node.example:443?security=reality&pbk=key&sid=11&fp=chrome';
  assert.equal(clashProxy(uri, 'client')['reality-opts']['short-id'], '11');
  assert.equal(clashProxy('anytls://secret@node.example:443?sni=example.org', 'node').sni, 'example.org');
  assert.match(clashSubscription(uri, 'a\nb'), /a\\nb/);
  assert.throws(() => clashProxy('vless://node.example:443', 'bad'));
});
test('registration and plan input validate credential length, quotas and unique pack IDs', () => {
  assert.equal(
    registrationSchema.safeParse({
      username: 'test',
      name: 'test',
      password: '码'.repeat(25),
      challengeId: crypto.randomUUID(),
      answer: '1',
    }).success,
    false,
  );
  const pack = { id: 'a', name: '流量', price: 2, trafficGb: 2 };
  const plan = {
    name: 'A',
    price: 10,
    trafficGb: 50,
    days: 30,
    renewalPrice: 9,
    enabled: true,
    sortOrder: 0,
    displayFactor: 2,
    trafficPacks: [pack],
  };
  assert.ok(vpnPlanSchema.safeParse(plan).success);
  assert.ok(!vpnPlanSchema.safeParse({ ...plan, trafficPacks: [pack, pack] }).success);
  assert.ok(!vpnPlanSchema.safeParse({ ...plan, trafficGb: 0 }).success);
});

test('top-ups must identify the quoted billing cycle', () => {
  const data = { kind: 'traffic', packId: 'pack', requestId: crypto.randomUUID() };
  assert.equal(vpnRenewSchema.safeParse(data).success, false);
  assert.ok(vpnRenewSchema.safeParse({ ...data, cycleEnd: new Date().toISOString() }).success);
});

test('sales debits preserve the legacy database enum and retain their individual labels', () => {
  for(const type of ['vpn_purchase','vpn_renewal','vpn_traffic'] as const){
    assert.equal(ledgerFilter(type).type, 'renewal');
    assert.equal(ledgerEntry({type:'renewal',detail:{vpnType:type}}).type,type);
    assert.equal(ledgerEntry({type:'refund',detail:{vpnType:type}}).type,'refund');
  }
  assert.equal(ledgerEntry({type:'renewal',detail:null}).type,'renewal');
});
