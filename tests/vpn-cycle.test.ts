import test from 'node:test';
import assert from 'node:assert/strict';
import { VpnOrders } from '../apps/api/src/modules/vpn/vpn-orders.service.js';
import { afterDays, bytes } from '../apps/api/src/modules/vpn/vpn-rules.js';
import { testLocks } from './test-locks.js';

function setup() {
  const cycleEnd = afterDays(new Date(), -1);
  const service = {
    id: 's', offer: { serverId: 'server', monthlyGb: 0 }, customer: { status: 'active' },
    state: 'active', holdsSlot: true, adminDisabled: false, cycleEnd, expireAt: afterDays(cycleEnd, 30),
    reservedUntil: afterDays(cycleEnd, 33), snapshot: { days: 30 }, baseBytes: bytes(50),
    quotaBytes: bytes(60), usedBytes: bytes(41), remoteUsedBytes: bytes(41), syncError: null
  };
  const remote = { enabled: false, usedBytes: bytes(45), quotaBytes: bytes(60), expireAt: cycleEnd.getTime() };
  const db = {
    vpnService: {
      findUniqueOrThrow: async () => ({ ...service }),
      update: async ({ data }: { data: object }) => Object.assign(service, data)
    },
    vpnOrder: { findFirst: async () => null }
  };
  let failOnce = false;
  const panel = {
    traffic: async () => ({ ...remote }),
    apply: async (_node: unknown, _identity: unknown, patch: {enabled:boolean; quotaBytes:number; expireAt:Date}) => {
      Object.assign(remote, patch, { expireAt: patch.expireAt.getTime() });
      if (failOnce) {
        failOnce = false;
        throw new Error('lost response');
      }
    }
  };
  const orders = new VpnOrders(db as never, testLocks(), {decrypt: () => '{}'} as never, panel as never, {} as never);
  return { service, remote, sync: () => orders.sync('s'), loseResponse: () => { failOnce = true; } };
}

test('new period drops the unused top-up and only authorizes the plan base on top of the remote counter', async () => {
  const { service, remote, sync } = setup();
  await sync();
  assert.equal(service.quotaBytes, bytes(50));
  assert.equal(service.usedBytes, 0);
  assert.equal(remote.quotaBytes - remote.usedBytes, bytes(50));
  assert.equal(remote.expireAt, service.expireAt.getTime());
  assert.equal(remote.enabled, true);
  remote.usedBytes += bytes(50);
  await sync();
  assert.equal(service.state, 'exhausted');
  assert.equal(remote.enabled, false);
});

test('a lost panel response during rollover does not reset usage on retry', async () => {
  const { service, remote, sync, loseResponse } = setup();
  loseResponse();
  assert.deepEqual(await sync(), { pending: true });
  remote.usedBytes += bytes(3);
  await sync();
  assert.equal(service.usedBytes, bytes(3));
  assert.equal(remote.quotaBytes - remote.usedBytes, bytes(47));
  assert.equal(service.syncError, null);
});

test('unpaid expiry does not start a free cycle and grace does not grant access', async () => {
  const { service, remote, sync } = setup();
  service.expireAt = service.cycleEnd;
  remote.enabled = true;
  await sync();
  assert.equal(service.state, 'expired');
  assert.equal(remote.enabled, false);
  assert.equal(service.holdsSlot, true);
  service.reservedUntil = new Date(0);
  await sync();
  assert.equal(service.holdsSlot, false);
});
