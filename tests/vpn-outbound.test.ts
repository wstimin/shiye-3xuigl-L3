import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { customerUpsertSchema } from '@shiye/shared';
import { XuiService } from '../apps/api/src/modules/xui/xui.service.js';
import { setSuiPersonalOutbound } from '../apps/api/src/modules/sui/personal-outbound.js';
import { outboundSchema, personalRoute } from '../apps/api/src/modules/vpn/vpn-outbound.js';
import { VpnOrders } from '../apps/api/src/modules/vpn/vpn-orders.service.js';
import { testLocks } from './test-locks.js';

const name = 'vpn' + 'a'.repeat(24);
const peer = 'vpn' + 'b'.repeat(24);
const socks = { mode: 'socks', host: '8.8.8.8', port: 1080, username: 'u', password: 'p' } as const;
const direct = { mode: 'direct' } as const;
type Row = Record<string, any>;

test('outbound form accepts public addresses and rejects extra selectors, internal addresses and partial credentials', () => {
  for (const host of ['::1', '::ffff:127.0.0.1', '127.0.0.1', '10.0.0.1', '169.254.169.254', '100.64.0.1',
    '198.18.0.3', 'fd00::1', 'localhost', '192.168.1.1', '0.0.0.0', '192.0.2.1', '2001:db8::1'])
    assert.equal(outboundSchema.safeParse({ ...socks, host }).success, false, host);
  for (const patch of [{ port: 65536 }, { username: '' }, { password: 'a\nb' }, { serverId: 'another' }, { mode: 'direct' }])
    assert.equal(outboundSchema.safeParse({ ...socks, ...patch }).success, false);
  assert.deepEqual(outboundSchema.parse(direct), direct);
  assert.deepEqual(outboundSchema.parse(socks), socks);
  assert.ok(outboundSchema.safeParse({ ...socks, host: '2606:4700:4700::1111' }).success);
});

test('purchase limit accepts null or a positive integer, rejects zero and fractions', () => {
  const limit = customerUpsertSchema.shape.purchaseLimit;
  for (const value of [undefined, null, 1, 100]) assert.ok(limit.safeParse(value).success);
  for (const value of [0, -1, 1.5]) assert.equal(limit.safeParse(value).success, false);
});

test('checkout locks customer across offers and enforces active reservations before charging', async () => {
  const now = new Date();
  const offer = { serverId: 'srv', id: 'o', published: true, capacity: 20, graceDays: 3,
    monitor: { online: true, coreOnline: true, ready: true, checkedAt: now.toISOString() } };
  const plan = { offerId: 'o', id: 'p', offer, updatedAt: now, trafficGb: 50, days: 30 };
  const service = { id: 's', offer, offerId: 'o', cycleEnd: now, expireAt: now, snapshot: { days: 30, renewalPrice: 15 },
    holdsSlot: false, baseBytes: 123 };
  let limit: number | null = 1;
  const calls: string[] = [];
  const tx = {
    $queryRaw: async (parts: string[], id: string) => {
      assert.match(parts.join('?'), /FOR UPDATE/);
      assert.equal(id, 'owner'); calls.push('lock'); return [{ purchaseLimit: limit }];
    },
    vpnService: {
      count: async ({ where }: Row) => { calls.push('count'); assert.deepEqual(where, { customerId: 'owner', holdsSlot: true }); return 1; },
      create: async () => { throw Error('create'); }, update: async () => { throw Error('update'); },
    },
  };
  const db = {
    vpnPlan: { findUnique: async () => plan, findFirst: async () => plan },
    vpnService: { count: async () => 0, findFirst: async () => service, findFirstOrThrow: async () => service },
    vpnOrder: { findUnique: async () => null, count: async () => 0 },
    $transaction: (fn: Function) => fn(tx),
  };
  const orders = new VpnOrders(db as never, testLocks(), { encrypt: () => '' } as never,
    { prepare: async () => ({ identity: { token: 'sample' } }) } as never, { sample: async () => offer } as never);
  const buy = () => orders.checkout('owner', { requestId: randomUUID(), revision: now.toISOString(), planId: 'p' });
  const renew = () => orders.checkout('owner', { requestId: randomUUID(), serviceId: 's', kind: 'renew' });
  await assert.rejects(buy(), /个人购买上限/);
  await assert.rejects(renew(), /个人购买上限/);
  assert.deepEqual(calls, ['lock', 'count', 'lock', 'count']);
  service.holdsSlot = true;
  await assert.rejects(renew(), /update/);
  assert.equal(calls.length, 4);
  limit = null;
  await assert.rejects(buy(), /create/);
  assert.equal(calls.length, 5);
});

test('ownership, status, pending orders and server-side identity are checked before writing', async () => {
  const expiry = new Date(Date.now() + 60000);
  const s = { customer: { status: 'active' }, offer: { serverId: 'srv' }, state: 'active', holdsSlot: true,
    expireAt: expiry, cycleEnd: expiry, remoteName: name, quotaBytes: 10, usedBytes: 0 };
  let pending = 0, writes = 0;
  const db = {
    vpnService: { findFirst: async ({ where }: Row) => where.customerId === 'owner' ? s : null, update: async ({ data }: Row) => data },
    vpnOrder: { count: async () => pending },
  };
  const orders = new VpnOrders(db as never, testLocks(), { decrypt: () => JSON.stringify({ name }) } as never,
    { setOutbound: async () => { writes++; } } as never, {} as never);
  const apply = () => orders.setOutbound('owner', 'one', socks);
  await assert.rejects(orders.setOutbound('other', 'one', direct), /不存在/);
  s.usedBytes = 10;
  await assert.rejects(apply(), /正常使用/);
  s.usedBytes = 0;
  pending = 1;
  await assert.rejects(apply(), /开通或续费/);
  pending = 0;
  s.remoteName = peer;
  await assert.rejects(apply(), /身份异常/);
  s.remoteName = name;
  assert.equal(writes, 0);
  assert.equal((await apply()).outboundMode, 'socks');
  assert.equal(writes, 1);
});

test('Xray preserves block policies and peer routes, rolls back a bad proxy and forces direct for one user', async () => {
  const deny = { ip: ['geoip:private'], outboundTag: 'block' };
  const shared = { inboundTag: ['same'], outboundTag: 'proxy' };
  let config: Row = { outbounds: [{ tag: 'proxy', protocol: 'http' }, { tag: 'block', protocol: 'blackhole' }],
    routing: { rules: [deny, shared] } };
  let ok = true;
  const api = {
    getXrayConfig: async () => ({ success: true, obj: { xraySetting: structuredClone(config) } }),
    updateXrayConfig: async ({ xraySetting }: Row) => { config = JSON.parse(xraySetting); return { success: true }; },
    restartXrayService: async () => ({ success: true }),
    serverStatus: async () => ({ success: true, obj: { xray: { state: 'running' } } }),
    testOutbound: async () => ({ success: true, obj: { success: ok } }),
  };
  const db = { xuiServer: { findUniqueOrThrow: async () => ({ id: 'srv', enabled: true, provider: 'xui' }) } };
  const xui = new XuiService(db as never, {} as never, testLocks(), {} as never);
  Object.assign(xui, { createAuthenticatedClient: async () => api });
  await xui.setPersonalOutbound('srv', peer, socks);
  const before = structuredClone(config);
  ok = false;
  await assert.rejects(xui.setPersonalOutbound('srv', name, socks), /连通性/);
  assert.deepEqual(config, before);
  ok = true;
  await xui.setPersonalOutbound('srv', name, socks);
  assert.equal(config.outbounds.at(-1).settings.servers[0].users[0].pass, 'p');
  await xui.setPersonalOutbound('srv', name, direct);
  assert.equal(config.outbounds.at(-1).protocol, 'freedom');
  assert.deepEqual(config.routing.rules, [deny, { type: 'field', user: [name], outboundTag: 'personal-' + name }, before.routing.rules[1], shared]);
  assert.throws(() => personalRoute('xui', name, socks, config.outbounds,
    [...config.routing.rules, { outboundTag: 'personal-' + name }]), /冲突/);
});

for (const separate of [false, true]) test('S-UI scopes and verifies ' + (separate ? 'independent' : 'embedded') + ' routes with rollback', async () => {
  let outbounds: Row[] = [{ id: 1, tag: 'default', type: 'socks' }];
  const deny = { action: 'reject', ip_is_private: true };
  const other = { auth_user: [peer], action: 'route', outbound: 'default' };
  let config: Row = { route: { final: 'default', ...(separate ? {} : { rules: [deny, other] }) } };
  let entries: Row[] = [{ id: 1, rule: deny }, { id: 2, rule: other }];
  let fail = true;
  const api = {
    read: async () => structuredClone({ config, outbounds, endpoints: [], ...(separate ? { configStamp: 'a' } : {}) }),
    save: async (resource: string, action: string, data: Row) => {
      if (resource === 'config') {
        if (fail) throw Error('write');
        config = data;
      } else {
        if (action !== 'new') outbounds = outbounds.filter(o => o.id !== data.id);
        if (action !== 'del') outbounds.push({ id: 2, ...data });
      }
    },
    request: async (resource: string, body: Row) => {
      if (resource.startsWith('checkOutbound?tag=')) return { OK: true };
      if (resource === 'rules') return structuredClone({ rules: entries });
      if (body.action === 'new') entries.push({ id: 3, ...body.data });
      if (body.action === 'del') entries = entries.filter(e => e.id !== body.data);
      if (body.action === 'sort') {
        if (fail) throw Error('write');
        entries = body.data.map((n: number) => entries.find(e => e.id === n));
      }
    },
  };
  const write = (mode: typeof socks | typeof direct) => setSuiPersonalOutbound(api as never, name, mode);
  await assert.rejects(write(socks), /write/);
  assert.equal(outbounds.length, 1);
  assert.equal(entries.length, 2);
  fail = false;
  await write(socks);
  assert.equal(outbounds[1].server_port, 1080);
  await write(direct);
  assert.deepEqual(outbounds[1], { id: 2, type: 'direct', tag: 'personal-' + name });
  assert.deepEqual(separate ? entries.map(e => e.rule) : config.route.rules,
    [deny, { action: 'route', auth_user: [name], outbound: 'personal-' + name }, other]);
});
