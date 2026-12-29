import type { SuiClient } from '@shiye/xui-client';
import { isDeepStrictEqual } from 'node:util';
import { outboundMatches } from '../nodes/outbound-config.js';
import { personalRoute, type Outbound } from '../vpn/vpn-outbound.js';
import { suiConfig } from './sui-network.js';

type Row = Record<string, any>;
function rows(payload: Row, key: string): Row[] {
  if (!Array.isArray(payload[key])) throw Error('无法核对面板资源');
  return payload[key];
}
function id(row: Row) {
  if (!Number.isSafeInteger(row.id) || row.id < 1) throw Error('面板资源缺少编号');
  return row.id as number;
}

export async function setSuiPersonalOutbound(api: SuiClient, name: string, input: Outbound) {
  const readOutbounds = async () => rows(await api.read('outbounds'), 'outbounds');
  const readRules = async () => rows(await api.request('rules'), 'rules');
  const [base, outbounds, endpoints] = await Promise.all([api.read('config'), readOutbounds(), api.read('endpoints')]);
  const config = suiConfig(base);
  const route = (config.route ?? {}) as Row;
  const separate = typeof base.configStamp === 'string';
  if (typeof route !== 'object' || Array.isArray(route) || (!outbounds.length && !route.final))
    throw Error('无法确认默认出站');
  const entries = separate ? await readRules() : [];
  const rules = separate ? entries.map(entry => entry.rule) : route.rules ?? [];
  if (!Array.isArray(rules) || rules.some(rule => !rule || typeof rule !== 'object')) throw Error('路由格式不兼容');
  const change = personalRoute('sui', name, input, outbounds, rules);
  const { tag, rule, previous, outbound, nextRules, index, position } = change;
  if (JSON.stringify([rows(endpoints, 'endpoints'), { ...config, route: { ...route, rules: [] } }]).includes(JSON.stringify(tag)))
    throw Error('专属出站被外部引用');
  const find = async () => (await readOutbounds()).find(o => o.tag === tag);
  const sort = (ids: number[]) => api.request('save', { object: 'rules', action: 'sort', data: ids });
  const readRoute = async () => suiConfig(await api.read('config')).route;
  const nextRoute = { ...route, rules: nextRules };
  let attempted = false;
  try {
    await api.save('outbounds', previous ? 'edit' : 'new', previous ? { ...outbound, id: id(previous) } : outbound);
    const actual = await find();
    if (!actual || !outboundMatches(actual, outbound) ||
        (input.mode === 'direct' && (actual.username || actual.password || actual.detour)))
      throw Error('出站回读不符');
    if (separate) {
      if (input.mode === 'socks') {
        const probe = () => api.request('checkOutbound?tag=' + encodeURIComponent(tag));
        let result = await probe();
        if (result.OK !== true) {
          // S-UI applies outbound changes to the running core asynchronously.
          await new Promise(resolve => setTimeout(resolve, 1200));
          result = await probe();
        }
        if (result.OK !== true) throw Error('代理连通性检查失败');
      }
      if (!isDeepStrictEqual(entries, await readRules())) throw Error('面板路由已变化');
      attempted = true;
      if (index < 0) await api.request('save', { object: 'rules', action: 'new', data: { name: tag, rule } });
      const current = await readRules();
      const from = current.findIndex(r => isDeepStrictEqual(r.rule, rule));
      if (from < 0 || !isDeepStrictEqual(current.filter((_, i) => i !== from).map(r => id(r)),
        entries.filter((_, i) => i !== index).map(r => id(r)))) throw Error('规则已变化');
      if (from !== position) {
        const ids = current.map(id);
        ids.splice(position, 0, ...ids.splice(from, 1));
        await sort(ids);
      }
      if (!isDeepStrictEqual((await readRules()).map(r => r.rule), nextRules)) throw Error('路由回读不符');
    } else {
      if (!isDeepStrictEqual(suiConfig(await api.read('config')), config)) throw Error('面板配置已变化');
      if (!isDeepStrictEqual(nextRoute, route)) {
        attempted = true;
        await api.save('config', 'edit', { ...config, route: nextRoute });
      }
      if (!isDeepStrictEqual(await readRoute(), nextRoute)) throw Error('路由回读不符');
    }
  } catch (error) {
    // Revert only this service and only if the resources still match our attempted write.
    if (attempted && separate) {
      const current = await readRules();
      const created = current.find(r => r.name === tag && isDeepStrictEqual(r.rule, rule));
      if (index < 0 && created) await api.request('save', { object: 'rules', action: 'del', data: id(created) });
      if (index >= 0 && isDeepStrictEqual(current.map(id).sort(), entries.map(id).sort())) await sort(entries.map(id));
    } else if (attempted && isDeepStrictEqual(await readRoute(), nextRoute)) {
      await api.save('config', 'edit', { ...suiConfig(await api.read('config')), route });
    }
    const current = await find();
    if (current && outboundMatches(current, outbound)) {
      if (previous) await api.save('outbounds', 'edit', previous);
      else await api.save('outbounds', 'del', { id: id(current) });
    }
    throw error;
  }
}
