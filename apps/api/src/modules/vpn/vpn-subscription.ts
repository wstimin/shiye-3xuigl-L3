import { object } from './vpn-rules.js';
const decode = (value: string) => Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');

/** Convert the customer's own URI; JSON flow mappings are valid YAML and avoid unsafe string interpolation. */
export function clashProxy(uri: string, name: string) {
  if (uri.startsWith('vmess://')) {
    const v = object(JSON.parse(decode(uri.slice(8))));
    const proxy: Record<string, any> = {
      name,
      type: 'vmess',
      server: v.add,
      port: Number(v.port),
      uuid: v.id,
      alterId: Number(v.aid || 0),
      cipher: v.scy || 'auto',
      udp: true,
      tls: v.tls === 'tls',
      servername: v.sni || v.host || undefined,
    };
    transport(proxy, v.net, { path: v.path, host: v.host, serviceName: v.path });
    return validate(proxy);
  }
  const url = new URL(uri),
    q = Object.fromEntries(url.searchParams),
    type =
      ({ ss: 'ss', hy2: 'hysteria2' } as Record<string, string>)[url.protocol.slice(0, -1)] ||
      url.protocol.slice(0, -1);
  if (!['vless', 'trojan', 'ss', 'hysteria2', 'anytls', 'tuic'].includes(type))
    throw Error('当前协议没有兼容的 Clash/Mihomo 配置');
  const proxy: Record<string, any> = {
    name,
    type,
    server: url.hostname.replace(/^\[|\]$/g, ''),
    port: Number(url.port || (type === 'hysteria2' ? 443 : 0)),
    udp: true,
  };
  const user = decodeURIComponent(url.username),
    pass = decodeURIComponent(url.password);
  if (type === 'vless' || type === 'tuic') proxy.uuid = user;
  if (type === 'tuic') {
    proxy.password = pass;
    proxy['congestion-controller'] = q.congestion_control || 'bbr';
  }
  if (['trojan', 'anytls', 'hysteria2'].includes(type)) proxy.password = user + (pass ? ':' + pass : '');
  if (type === 'ss') {
    const credential = pass ? `${user}:${pass}` : decode(user);
    const index = credential.indexOf(':');
    if (index < 1) throw Error('Shadowsocks 凭据格式不完整');
    proxy.cipher = credential.slice(0, index);
    proxy.password = credential.slice(index + 1);
    if (q.plugin) throw Error('该 Shadowsocks 插件尚不能自动交付');
  }
  if (q.flow) proxy.flow = q.flow;
  if (q.encryption && !['none', ''].includes(q.encryption)) throw Error('该 VLESS 加密配置尚不能自动生成 Clash 订阅');
  if (q.security === 'tls' || q.security === 'reality' || ['trojan', 'anytls', 'hysteria2', 'tuic'].includes(type))
    proxy.tls = true;
  if (q.sni || q.peer) {
    proxy.servername = q.sni || q.peer;
    proxy.sni = q.sni || q.peer;
  }
  if (q.fp) proxy['client-fingerprint'] = q.fp;
  if (q.alpn) proxy.alpn = q.alpn.split(',');
  if (q.insecure === '1' || q.allowInsecure === '1') proxy['skip-cert-verify'] = true;
  if (q.pbk) proxy['reality-opts'] = { 'public-key': q.pbk, 'short-id': q.sid || '' };
  if (q.obfs) {
    proxy.obfs = q.obfs;
    proxy['obfs-password'] = q['obfs-password'] || q.obfsParam || '';
  }
  transport(proxy, q.type, { ...q, serviceName: q.serviceName || q.path });
  return validate(proxy);
}
function transport(proxy: Record<string, any>, type: string | undefined, options: Record<string, any>) {
  if (!type || ['tcp', 'raw', 'none'].includes(type)) return;
  if (!['ws', 'grpc', 'xhttp', 'http', 'h2', 'httpupgrade'].includes(type))
    throw Error('此传输类型尚不能自动生成 Clash 订阅');
  proxy.network = type === 'httpupgrade' ? 'ws' : type;
  if (type === 'ws' || type === 'httpupgrade')
    proxy['ws-opts'] = {
      path: options.path || '/',
      ...(options.host ? { headers: { Host: options.host } } : {}),
      ...(type === 'httpupgrade' ? { 'v2ray-http-upgrade': true } : {}),
    };
  if (type === 'grpc') proxy['grpc-opts'] = { 'grpc-service-name': options.serviceName || '' };
  if (type === 'xhttp') {
    const extra = options.extra ? object(JSON.parse(options.extra)) : {};
    proxy['xhttp-opts'] = {
      ...extra,
      path: options.path || '/',
      host: options.host || undefined,
      mode: options.mode || 'auto',
    };
  }
  if (type === 'h2' || type === 'http')
    proxy[type + '-opts'] = {
      path: options.path || '/',
      ...(options.host ? { host: String(options.host).split(',') } : {}),
    };
}
function validate(proxy: Record<string, any>) {
  if (
    !proxy.server ||
    !Number.isInteger(proxy.port) ||
    proxy.port < 1 ||
    proxy.port > 65535 ||
    (!proxy.password && !proxy.uuid)
  )
    throw Error('节点配置缺少地址、端口或凭据');
  return proxy;
}
export function clashSubscription(uri: string, name: string) {
  const proxy = clashProxy(uri, name);
  return [
    'mixed-port: 7890',
    'allow-lan: false',
    'mode: rule',
    'log-level: warning',
    'proxies: [' + JSON.stringify(proxy) + ']',
    'proxy-groups: [' + JSON.stringify({ name: 'VPN', type: 'select', proxies: [name] }) + ']',
    'rules: ["MATCH,VPN"]',
    '',
  ].join('\n');
}
