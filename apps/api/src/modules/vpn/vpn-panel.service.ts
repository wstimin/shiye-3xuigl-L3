import { BadGatewayException, Injectable } from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import { suiClientConfigKey, suiClientCredentials } from '@shiye/shared';
import { PrismaService } from '../prisma/prisma.service.js';
import { XuiService } from '../xui/xui.service.js';
import { SuiService } from '../sui/sui.service.js';
import { array, object } from './vpn-rules.js';
import { setSuiPersonalOutbound } from '../sui/personal-outbound.js';
import type { Outbound } from './vpn-outbound.js';
import { clashProxy } from './vpn-subscription.js';

export type SalesIdentity = {
  name: string;
  uuid: string;
  password: string;
  subId: string;
  token: string;
  suiConfig?: Record<string, unknown>;
};
export type SalesNode = { serverId: string; inboundId: number; protocol: string };
@Injectable()
export class VpnPanelService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly xui: XuiService,
    private readonly sui: SuiService,
  ) {}
  async prepare(serverId: string, name: string) {
    const server = await this.prisma.xuiServer.findUniqueOrThrow({ where: { id: serverId } });
    if (!server.enabled) throw Error('服务器连接已停用');
    const identity: SalesIdentity = {
      name,
      uuid: randomUUID(),
      password: randomBytes(32).toString('base64url'),
      subId: randomBytes(18).toString('hex'),
      token: randomBytes(32).toString('base64url'),
    };
    const values =
      server.provider === 'sui'
        ? array((await (await this.sui.client(serverId)).read('inbounds')).inbounds)
        : array(this.unwrap(await (await this.xui.nativeClient(serverId)).listInbounds()));
    const supported =
      server.provider === 'sui'
        ? ['vless', 'vmess', 'trojan', 'shadowsocks', 'hysteria2', 'anytls', 'tuic']
        : ['vless', 'vmess', 'trojan', 'shadowsocks', 'hysteria2'];
    const inbound = values
      .filter((row) => {
        if (server.provider !== 'sui' && row.protocol === 'shadowsocks') {
          try {
            const settings = object(typeof row.settings === 'string' ? JSON.parse(row.settings) : row.settings);
            if (!['2022-blake3-aes-128-gcm', '2022-blake3-aes-256-gcm'].includes(settings.method)) return false;
          } catch {
            return false;
          }
        }
        return row.enable !== false && supported.includes(String(row.type || row.protocol)) && Number(row.id) > 0;
      })
      .sort((a, b) => Number(a.id) - Number(b.id))[0];
    if (!inbound) throw Error('该面板暂无支持独立客户端及订阅交付的可用入站，请先在高级资源中配置');
    const protocol = String(inbound.type || inbound.protocol);
    if (server.provider === 'sui')
      identity.suiConfig = { [suiClientConfigKey(protocol, inbound)]: suiClientCredentials(protocol, name, inbound) };
    else if (protocol === 'shadowsocks') {
      const settings = object(typeof inbound.settings === 'string' ? JSON.parse(inbound.settings) : inbound.settings);
      if (settings.method !== '2022-blake3-aes-128-gcm' && settings.method !== '2022-blake3-aes-256-gcm')
        throw Error('该 Shadowsocks 入站不支持当前独立用户销售，请使用可隔离客户端的协议');
      identity.password = randomBytes(settings.method === '2022-blake3-aes-128-gcm' ? 16 : 32).toString('base64');
    }
    return { identity, inboundId: Number(inbound.id), protocol };
  }
  private unwrap(payload: unknown): unknown {
    const p = object(payload);
    if (p.success !== true) throw new BadGatewayException('面板未确认操作成功');
    return p.obj;
  }
  async remote(node: SalesNode, identity: SalesIdentity) {
    const server = await this.prisma.xuiServer.findUniqueOrThrow({ where: { id: node.serverId } });
    if (server.provider === 'sui') {
      const api = await this.sui.client(node.serverId),
        data = await api.read('clients');
      if (!Array.isArray(data.clients)) throw Error('客户端列表不可用');
      let row = array(data.clients).find((row) => row.name === identity.name);
      if (row && (!row.config || !Array.isArray(row.inbounds))) {
        const detail = await api.request('clients?id=' + Number(row.id));
        row = array(detail.clients).find((c) => c.name === identity.name);
        if (!row) throw Error('专属客户端回读失败');
      }
      if (!row) return { api, row: null, provider: 'sui' as const };
      const [key, expected] = Object.entries(identity.suiConfig || {})[0] || [];
      if (
        !key ||
        !['password', 'uuid'].every(
          (field) => !object(expected)[field] || object(object(row!.config)[key])[field] === object(expected)[field],
        )
      )
        throw Error('客户端身份已变更');
      if (!Array.isArray(row.inbounds) || row.inbounds.length !== 1 || Number(row.inbounds[0]) !== node.inboundId)
        throw Error('专属客户端授权入站已变化，需要核对');
      return { api, row, provider: 'sui' as const };
    }
    const api = await this.xui.nativeClient(node.serverId);
    const clients = this.unwrap(await api.listClients());
    if (clients !== null && !Array.isArray(clients)) throw Error('客户端列表不可用');
    if (array(clients).some((c) => !(c.email || c.client?.email))) throw Error('客户端列表包含无法核对的记录');
    const row = array(clients).some((c) => (c.email ?? c.client?.email) === identity.name)
      ? await api.getClientRecord(identity.name)
      : null;
    if (row && (row.subId !== identity.subId || (row.uuid && row.uuid !== identity.uuid)))
      throw Error('客户端身份已变更');
    if (
      row &&
      (!Array.isArray(row.inboundIds) || row.inboundIds.length !== 1 || Number(row.inboundIds[0]) !== node.inboundId)
    )
      throw Error('专属客户端授权入站已变化，需要核对');
    return { api, row: row || null, provider: 'xui' as const };
  }
  async setOutbound(node: SalesNode, identity: SalesIdentity, input: Outbound) {
    const remote = await this.remote(node, identity);
    if (!remote.row || (input.mode === 'socks' && remote.row.enable !== true))
      throw Error('远端客户端不可用');
    if (remote.provider === 'sui') {
      const key = Object.keys(identity.suiConfig || {})[0];
      if (!key || object(object(remote.row.config)[key]).name !== identity.name)
        throw Error('无法确认 S-UI 用户身份');
      await setSuiPersonalOutbound(remote.api as Awaited<ReturnType<SuiService['client']>>, identity.name, input);
    } else {
      await this.xui.setPersonalOutbound(node.serverId, identity.name, input);
    }
  }

  async apply(
    node: SalesNode,
    identity: SalesIdentity,
    target: { enabled: boolean; quotaBytes: number; expireAt: Date },
    create = false,
  ) {
    if (!Number.isSafeInteger(target.quotaBytes) || target.quotaBytes < 1)
      throw Error('真实额度必须是有效的正数字节，不能意外写入无限额度');
    const remote = await this.remote(node, identity);
    if (!remote.row && !create) throw Error('专属客户端不存在，需要人工核对');
    if (remote.provider === 'sui') {
      const api = remote.api as Awaited<ReturnType<SuiService['client']>>;
      await api.save('clients', remote.row ? 'edit' : 'new', {
        ...(remote.row || {}),
        name: identity.name,
        remark: identity.name,
        enable: target.enabled,
        volume: target.quotaBytes,
        expiry: Math.floor(target.expireAt.getTime() / 1000),
        inbounds: [node.inboundId],
        config: remote.row?.config || identity.suiConfig,
        delayStart: false,
      });
    } else {
      const api = remote.api as Awaited<ReturnType<XuiService['nativeClient']>>;
      const patch = {
        ...(remote.row || {}),
        email: identity.name,
        id: identity.uuid,
        uuid: identity.uuid,
        password: identity.password,
        auth: identity.password,
        subId: identity.subId,
        enable: target.enabled,
        expiryTime: target.expireAt.getTime(),
        totalGB: target.quotaBytes,
        reset: 0,
        comment: identity.name,
      };
      this.unwrap(
        remote.row
          ? await api.updateClient(node.inboundId, identity.name, patch)
          : await api.addClient(node.inboundId, patch),
      );
    }
    const verified = await this.remote(node, identity);
    if (!verified.row) throw Error('远端未找到客户端');
    const config = this.config(verified.row, verified.provider);
    if (
      config.enabled !== target.enabled ||
      config.quotaBytes !== target.quotaBytes ||
      Math.abs(config.expireAt - target.expireAt.getTime()) > 1000
    )
      throw Error('远端额度、有效期或启用状态回读不一致');
    return config;
  }
  private counter(value: unknown) {
    if (
      (typeof value !== 'number' && !(typeof value === 'string' && /^\d+$/.test(value))) ||
      !Number.isSafeInteger(Number(value)) ||
      Number(value) < 0
    )
      throw Error('远端数值无效');
    return Number(value);
  }
  private config(row: Record<string, any>, provider: string) {
    if (typeof row.enable !== 'boolean') throw Error('远端未返回客户端启用状态');
    return {
      enabled: row.enable,
      quotaBytes: this.counter(provider === 'sui' ? row.volume : row.totalGB),
      expireAt: provider === 'sui' ? this.counter(row.expiry) * 1000 : this.counter(row.expiryTime),
    };
  }
  state(row: Record<string, any>, provider: string) {
    return { ...this.config(row, provider), usedBytes: this.counter(row.up) + this.counter(row.down) };
  }
  async traffic(node: SalesNode, identity: SalesIdentity) {
    const remote = await this.remote(node, identity);
    if (!remote.row) throw Error('专属客户端不存在');
    if (remote.provider === 'xui') {
      const api = remote.api as Awaited<ReturnType<XuiService['nativeClient']>>;
      const traffic = object(this.unwrap(await api.clientTraffic(identity.name)));
      return this.state({ ...remote.row, up: traffic.up, down: traffic.down }, remote.provider);
    }
    return this.state(remote.row, remote.provider);
  }
  async links(node: SalesNode, identity: SalesIdentity, name: string) {
    const remote = await this.remote(node, identity);
    if (!remote.row) throw Error('专属客户端不存在');
    let links: string[];
    if (remote.provider === 'xui')
      links = await this.xui.salesClientLinks(
        node.serverId,
        node.inboundId,
        name,
        identity.name,
        identity.uuid,
        identity.subId,
      );
    else {
      links = [];
      if (Array.isArray(remote.row.links))
        links = remote.row.links.map((row: unknown) => (typeof row === 'string' ? row : String(object(row).uri || '')));
      if (!links.some((link) => /^(vless|vmess|trojan|ss|hysteria2|hy2|anytls|tuic):\/\//.test(link))) {
        const api = remote.api as Awaited<ReturnType<SuiService['client']>>,
          load = await api.request('load');
        const server = await this.prisma.xuiServer.findUniqueOrThrow({ where: { id: node.serverId } });
        const sub = new URL(String(load.subURI));
        if (sub.hostname !== new URL(server.baseUrl).hostname) throw Error('订阅主机与面板不一致');
        if (!['http:', 'https:'].includes(sub.protocol) || sub.username || sub.password)
          throw Error('面板未提供有效的订阅服务地址');
        sub.pathname = sub.pathname.replace(/\/$/, '') + '/' + encodeURIComponent(identity.name);
        const response = await fetch(sub, { redirect: 'error', signal: AbortSignal.timeout(15000) });
        if (!response.ok || Number(response.headers.get('content-length')) > 2 * 1024 ** 2)
          throw Error('无法读取 S-UI 专属订阅');
        const text = await response.text();
        if (text.length > 2 * 1024 ** 2) throw Error('订阅响应过大');
        links = (text.includes('://') ? text : Buffer.from(text.trim(), 'base64').toString('utf8')).split(/\r?\n/);
      }
    }
    const credentials = identity.suiConfig ? object(Object.values(identity.suiConfig)[0]) : identity;
    for (const link of links) {
      try {
        const proxy = clashProxy(link.trim(), name);
        if (proxy.type !== (node.protocol === 'shadowsocks' ? 'ss' : node.protocol)) continue;
        if (proxy.uuid && proxy.uuid !== credentials.uuid) continue;
        if (
          proxy.password &&
          proxy.password !== credentials.password &&
          !(proxy.type === 'ss' && proxy.password.endsWith(':' + credentials.password))
        )
          continue;
        return link.trim();
      } catch {
        continue;
      }
    }
    throw Error('当前节点未能生成有效节点与 Clash/Mihomo 配置，尚未交付，请检查远端订阅与协议配置');
  }
  async monitor(serverId: string) {
    const server = await this.prisma.xuiServer.findUniqueOrThrow({ where: { id: serverId } });
    if (!server.enabled) throw Error('面板连接已停用');
    if (server.provider === 'sui') {
      const value = await (await this.sui.client(serverId)).status(),
        net = object(value.net),
        sbd = object(value.sbd),
        sys = object(value.sys);
      return {
        rxRate: undefined,
        txRate: undefined,
        coreOnline: sbd.running === true || sbd.state === 'running' || sbd.status === 'running',
        rx: Number(net.recv ?? net.bytesRecv ?? net.received),
        tx: Number(net.sent ?? net.bytesSent),
        source: '面板主机网络计数',
        epoch: sys.bootTime ? String(sys.bootTime) : undefined,
        cpu: value.cpu,
        memory: value.mem,
      };
    }
    const value = object(this.unwrap(await (await this.xui.nativeClient(serverId)).serverStatus())),
      net = object(value.netTraffic),
      xray = object(value.xray);
    return {
      rxRate: object(value.netIO).down,
      txRate: object(value.netIO).up,
      coreOnline: xray.state === 'running',
      rx: Number(net.recv),
      tx: Number(net.sent),
      source: '面板主机网络计数',
      epoch: undefined,
      cpu: value.cpu,
      memory: value.mem,
    };
  }
}
