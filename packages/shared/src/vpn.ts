import { z } from 'zod';
const money = z.coerce.number().finite().min(0).max(9999999).multipleOf(0.01);
const gb = z.coerce.number().finite().min(0.01).max(1000000).multipleOf(0.01);
export const registrationSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3)
    .max(64)
    .regex(/^[a-zA-Z0-9_.-]+$/, '账号仅支持字母、数字、点、横线和下划线'),
  password: z
    .string()
    .min(10)
    .max(72)
    .refine((value) => new TextEncoder().encode(value).length <= 72, '密码不能超过 72 字节'),
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(160).optional(),
  challengeId: z.string().uuid(),
  answer: z.string().trim().max(12),
});
export const vpnOfferSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(5000),
  published: z.boolean(),
  capacity: z.coerce.number().int().min(1).max(100000),
  graceDays: z.coerce.number().int().min(0).max(90),
  monthlyGb: z.coerce.number().finite().min(0).max(1000000).multipleOf(0.01),
  resetDay: z.coerce.number().int().min(1).max(31),
  direction: z.enum(['send', 'receive', 'both']),
  limitAction: z.enum(['alert', 'pause_sales', 'disable_services']),
  warningAt: z.coerce.number().int().min(1).max(100),
  timeZone: z
    .string()
    .max(80)
    .refine((value) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: value });
        return true;
      } catch {
        return false;
      }
    }, '请选择有效的统计时区'),
});
export const vpnPlanSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    trafficGb: gb,
    displayFactor: z.coerce.number().finite().min(0.1).max(100).multipleOf(0.001),
    days: z.coerce.number().int().min(1).max(3650),
    price: money,
    renewalPrice: money,
    enabled: z.boolean(),
    visibility: z.enum(['all', 'include', 'exclude']).optional(),
    customerIds: z.array(z.string().trim().min(1).max(64)).optional(),
    sortOrder: z.coerce.number().int().min(0).max(100000),
    trafficPacks: z
      .array(
        z.object({
          id: z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/),
          name: z.string().trim().min(1).max(80),
          trafficGb: gb,
          price: money,
        }),
      )
      .max(20),
  })
  .refine(({ visibility, customerIds }) => {
    if (!visibility) return customerIds === undefined;
    if (visibility === 'all') return !customerIds?.length;
    return !!customerIds?.length && new Set(customerIds).size === customerIds.length;
  }, '请检查套餐可见范围和所选用户')
  .refine(
    (value) => new Set(value.trafficPacks.map((pack) => pack.id)).size === value.trafficPacks.length,
    '流量包标识不能重复',
  );
export const vpnPurchaseSchema = z.object({
  revision: z.string().datetime(),
  planId: z.string().min(1).max(40),
  requestId: z.string().uuid(),
});
export const vpnRenewSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('renew'), requestId: z.string().uuid() }),
  z.object({
    kind: z.literal('traffic'),
    packId: z.string().min(1).max(40),
    cycleEnd: z.string().datetime(),
    requestId: z.string().uuid(),
  }),
]);
