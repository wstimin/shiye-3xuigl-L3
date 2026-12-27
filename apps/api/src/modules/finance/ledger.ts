import type { BalanceLog, Prisma } from '@prisma/client';
import type { balanceLogListQuerySchema } from '@shiye/shared';
import type { z } from 'zod';

const sales = ['vpn_purchase', 'vpn_renewal', 'vpn_traffic'] as const;
type Filter = z.infer<typeof balanceLogListQuerySchema>['type'];
function sale(type: unknown): type is typeof sales[number] {
  return sales.some(value => value === type);
}

// Keep the database enum compatible with older releases. The detail field
// differentiates service debits while the public ledger retains its labels.
export function ledgerFilter(type: Filter): Prisma.BalanceLogWhereInput {
  if (!type) return {};
  if (sale(type)) return { type: 'renewal', detail: { path: '$.vpnType', equals: type } };
  if (type === 'renewal') return { type, AND: [{ OR: [{ remark: null }, { NOT: { remark: { startsWith: '套餐订单 · ' } } }] }] };
  return { type };
}

export function ledgerEntry<T extends Pick<BalanceLog, 'type' | 'detail'>>(row: T) {
  const detail = row.detail as Prisma.JsonObject | null;
  return row.type === 'renewal' && sale(detail?.vpnType) ? { ...row, type: detail.vpnType } : row;
}
