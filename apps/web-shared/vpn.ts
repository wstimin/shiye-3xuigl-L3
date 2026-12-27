export const states: Record<string, string> = {
  provisioning: '开通中',
  active: '使用中',
  exhausted: '流量已用完',
  expired: '已到期',
  server_limited: '服务器限额',
  admin_disabled: '已停用',
  cancelled: '已撤销',
  pending: '处理中',
  success: '已完成',
  refunded: '已退款',
};
export const kinds: Record<string, string> = { buy: '购买套餐', renew: '续期', traffic: '加购流量' };
export type Order = { id: string; serviceId: string; kind: string; status: string; createdAt: string; amount: string };
export const money = (value: unknown) => '¥' + Number(value).toFixed(2);
export const date = (value?: string) =>
  value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '暂无记录';
export function size(value: unknown) {
  const n = Number(value);
  if (!n) return '0 GB';
  const i = Math.min(3, Math.max(0, Math.floor(Math.log(n) / Math.log(1024))));
  return Number((n / 1024 ** i).toFixed(2)) + ' ' + ['B', 'KB', 'MB', 'GB'][i];
}
