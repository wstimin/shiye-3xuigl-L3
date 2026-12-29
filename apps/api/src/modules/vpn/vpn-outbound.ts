import { BadRequestException } from '@nestjs/common';
import { isIP } from 'node:net';
import { isDeepStrictEqual } from 'node:util';
import ipaddr from 'ipaddr.js';
import { z } from 'zod';
import { personalTag, socksOutbound } from '../nodes/outbound-config.js';

function publicIP(host: string) {
  const version = isIP(host);
  if (!version || host.includes('%') || !ipaddr.isValid(host)) return false;
  const ip = ipaddr.parse(host);
  if (ip.range() !== 'unicast') return false;
  // Only global IPv6 unicast. Exclude transition, documentation and special-purpose ranges.
  if (version === 6) return /^[23]/.test(ip.toNormalizedString()) &&
    !/^(2001:([0-1]?[0-9a-f]{1,2}|db8):|2002:|3fff:)/i.test(ip.toNormalizedString());
  return !/^(192\.0\.0\.|192\.88\.99\.|198\.1[89]\.|168\.63\.129\.16$)/.test(host);
}
const credential = z.string().max(255).refine(s => !/[\x00-\x1f\x7f]/.test(s) && Buffer.byteLength(s) <= 255);
export const outboundSchema = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('direct') }),
  z.strictObject({
    mode: z.literal('socks'),
    host: z.string().trim().max(45).refine(publicIP, '请填写公网 IPv4 或 IPv6 地址'),
    port: z.number().int().min(1).max(65535),
    username: credential.optional(),
    password: credential.optional(),
  }),
]).refine(x => x.mode === 'direct' || !!x.username === !!x.password, '出站账号和密码请同时填写或同时留空');

export type Outbound = z.infer<typeof outboundSchema>;
type Row = Record<string, any>;
export function personalRoute(provider: 'sui' | 'xui', name: string, input: Outbound, outbounds: Row[], rules: Row[]) {
  const tag = 'personal-' + name;
  if (!personalTag(tag)) throw Error('无法确认服务身份');
  const sui = provider === 'sui';
  const outbound = { tag, ...(input.mode === 'socks'
    ? socksOutbound(provider, input.host, input.port, input.username, input.password)
    : sui ? { type: 'direct' } : { protocol: 'freedom', settings: {} }) };
  const rule = sui
    ? { action: 'route', auth_user: [name], outbound: tag }
    : { type: 'field', user: [name], outboundTag: tag };
  const previous = outbounds.find(o => o.tag === tag);
  const index = rules.findIndex(r => (sui ? r.outbound : r.outboundTag) === tag);
  const otherRules = rules.filter((_, i) => i !== index);
  const otherOutbounds = outbounds.filter(o => o.tag !== tag);
  if (outbounds.length - otherOutbounds.length > 1 ||
      (previous && outbounds[0] === previous) ||
      (index >= 0 && !isDeepStrictEqual(rules[index], rule)) ||
      (previous && !['socks', sui ? 'direct' : 'freedom'].includes(previous[sui ? 'type' : 'protocol'])) ||
      JSON.stringify([otherRules, otherOutbounds]).includes(JSON.stringify(tag)))
    throw new BadRequestException('专属出站配置存在冲突，请联系管理员核对');
  // Keep core control, DNS, inspection and deny rules ahead of user forwarding.
  const blocked = new Set(outbounds.filter(o => o.protocol === 'blackhole' || o.protocol === 'dns').map(o => o.tag));
  const policy = (r: Row) => sui
    ? ['sniff', 'resolve', 'hijack-dns', 'reject', 'route-options'].includes(r.action)
    : r.outboundTag === 'api' || blocked.has(r.outboundTag);
  const first = otherRules.findIndex(r => !policy(r));
  const position = first < 0 ? otherRules.length : first;
  if (otherRules.slice(position).some(policy))
    throw new BadRequestException('面板策略顺序不支持自定义出站，请联系管理员调整');
  const nextRules = [...otherRules];
  nextRules.splice(position, 0, rule);
  return { tag, previous, outbound, rule, index, position, nextRules, otherOutbounds };
}
