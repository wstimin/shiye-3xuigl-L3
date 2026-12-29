import { z } from 'zod';

export const layoutSchema = z.enum(['cloud', 'amber']);
export type Layout = z.infer<typeof layoutSchema>;

export const brandSettingsSchema = z.object({
  adminLayout: layoutSchema.optional(),
  userLayout: layoutSchema.optional(),
  brandName: z.string().trim().min(1).max(80),
  logoDataUrl: z.string().trim().max(500_000).optional().default('')
});

export const businessSettingsSchema = z.object({
  cardPurchaseUrl: z.string().trim().url().optional().or(z.literal(''))
});

export const runtimeSettingsSchema = z.object({
  adminPath: z.string().trim().min(1).max(80)
});

export const settingsUpdateSchema = z.object({
  brand: brandSettingsSchema.optional(),
  business: businessSettingsSchema.optional(),
  runtime: runtimeSettingsSchema.optional()
});
