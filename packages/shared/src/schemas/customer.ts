import { z } from 'zod';
import { moneySchema, paginationQuerySchema } from './common.js';

export const customerStatusSchema = z.enum(['active', 'disabled']);

export const customerUpsertSchema = z.object({
  name: z.string().trim().min(1).max(80),
  purchaseLimit: z.number().int().min(1).max(100000).nullable().optional(),
  loginUsername: z.string().trim().min(1).max(80),
  loginPassword: z.string().min(6).max(256).optional(),
  email: z.preprocess((value) => typeof value === 'string' && value.trim() === '' ? undefined : value, z.string().trim().email().max(160).optional()),
  phone: z.string().trim().max(40).optional(),
  balance: moneySchema.default(0),
  status: customerStatusSchema.default('active'),
  remark: z.string().trim().max(500).optional()
});

export const balanceAdjustSchema = z.object({
  mode: z.enum(['add', 'subtract', 'set']),
  amount: moneySchema,
  remark: z.string().trim().max(500).optional()
});

export const customerListQuerySchema = paginationQuerySchema.extend({
  status: customerStatusSchema.optional(),
  balanceMin: moneySchema.optional(),
  balanceMax: moneySchema.optional()
}).refine((value) => value.balanceMin === undefined || value.balanceMax === undefined || value.balanceMin <= value.balanceMax, {
  message: 'balanceMin must be less than or equal to balanceMax',
  path: ['balanceMin']
});
