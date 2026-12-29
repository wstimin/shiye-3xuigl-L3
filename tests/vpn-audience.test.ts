import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { vpnPlanSchema } from '@shiye/shared';
import { visiblePlan, VpnCatalog } from '../apps/api/src/modules/vpn/vpn-catalog.service.js';
import { VpnOrders } from '../apps/api/src/modules/vpn/vpn-orders.service.js';
import { testLocks } from './test-locks.js';

const fields = {
  name: '专享月付', trafficGb: 50, displayFactor: 2, days: 30, price: 15, renewalPrice: 15,
  enabled: true, sortOrder: 0, trafficPacks: [],
};

test('private plans require an explicit, unique selection and public plans reject stale lists', () => {
  for (const visibility of ['include', 'exclude']) {
    assert.equal(vpnPlanSchema.safeParse({ ...fields, visibility, customerIds: ['one'] }).success, true);
    for (const customerIds of [undefined, [], [''], ['one', 'one']]) {
      assert.equal(vpnPlanSchema.safeParse({ ...fields, visibility, customerIds }).success, false);
    }
  }
  assert.equal(vpnPlanSchema.safeParse({ ...fields, visibility: 'all', customerIds: ['one'] }).success, false);
  assert.equal(vpnPlanSchema.safeParse({ ...fields, visibility: 'unknown' }).success, false);
  assert.throws(() => visiblePlan(''));
});

test('only enabled public or eligible plans are requested and the shop returns no inventory or audience', async () => {
  const db = {
    vpnOffer: {
      findMany: async ({ include }: any) => {
        assert.deepEqual(include.plans.where, {
          enabled: true,
          OR: [
            { visibility: 'all' },
            { visibility: 'include', audience: { some: { id: 'one' } } },
            { visibility: 'exclude', audience: { none: { id: 'one' } } },
          ],
        });
        assert.equal(include.plans.include.audience, false);
        return [{
          id: 'o', name: 'Line', server: { enabled: true }, published: true, capacity: 7,
          _count: { services: 7 }, plans: [{ ...fields, id: 'p', visibility: 'include', audience: [{ id: 'one' }] }],
        }];
      },
    },
  };
  const catalog = new VpnCatalog(db as never, {} as never, testLocks());
  const [offer] = await catalog.list({ customerId: 'one' });
  assert.equal(offer.reason, '已售罄');
  assert.equal(offer.plans[0].price, 15);
  assert.doesNotMatch(JSON.stringify(offer), /capacity|occupied|audience|visibility|customerIds|_count|displayFactor/);
});

test('a stale quote for a hidden plan fails before monitoring, provisioning or billing', async () => {
  let sampled = false;
  const db = {
    vpnPlan: {
      findUnique: async () => ({ offerId: 'o', offer: { serverId: 'server' } }),
      findFirst: async ({ where }: any) => {
        assert.deepEqual(where, { id: 'p', offerId: 'o', ...visiblePlan('other') });
        return null;
      },
    },
    vpnOrder: { findUnique: async () => null },
  };
  const catalog = { sample: async () => { sampled = true; } };
  const orders = new VpnOrders(db as never, testLocks(), {} as never, {} as never, catalog as never);
  await assert.rejects(orders.checkout('other', {
    planId: 'p', requestId: randomUUID(), revision: new Date().toISOString(),
  }), /套餐或服务不存在/);
  assert.equal(sampled, false);
});

test('editing a plan replaces its selection atomically and legacy edits preserve it', async () => {
  const db = {
    vpnOffer: { findUnique: async () => ({ id: 'offer' }) },
    customer: { count: async () => 1 },
    vpnPlan: { update: async ({ data }: any) => data },
  };
  const catalog = new VpnCatalog(db as never, {} as never, testLocks());
  const edit = (extra: object) => catalog.plan('server', vpnPlanSchema.parse({ ...fields, ...extra }), 'plan');
  assert.deepEqual(await edit({ visibility: 'include', customerIds: ['one'] }), {
    ...fields, visibility: 'include', audience: { set: [{ id: 'one' }] },
  });
  assert.deepEqual(await edit({ visibility: 'all' }), { ...fields, visibility: 'all', audience: { set: [] } });
  assert.deepEqual(await edit({}), { ...fields, audience: undefined });
  await assert.rejects(edit({ visibility: 'exclude', customerIds: ['one', 'missing'] }), /所选用户已变更/);
});
