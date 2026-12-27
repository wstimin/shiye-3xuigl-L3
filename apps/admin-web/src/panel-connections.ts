import { fullPanelAddress, splitPanelAddress } from './panel-address';

export type PanelProvider = 'xui' | 'sui';
export type PanelServer = { id: string; name: string; provider: PanelProvider; baseUrl: string; basePath?: string | null; username?: string | null; enabled: boolean; remark?: string | null; hasPassword?: boolean; hasToken?: boolean; config?: Record<string, unknown> | null };
export type PanelDraft = { provider: PanelProvider; name: string; address: string; username: string; password: string; token: string; enabled: boolean; remark: string; shareHost: string; tlsServerName: string; tlsCertFile: string; tlsKeyFile: string; realityTarget: string; realityServerName: string; realityFingerprint: string; realitySpiderX: string; clearPassword: boolean; clearToken: boolean };
export const panelLabel = (provider: string) => provider === 'sui' ? 'S-UI' : '3x-ui';
export const panelEndpoint = (server: Pick<PanelServer, 'provider' | 'id'>) => `/api/admin/${server.provider}-servers/${encodeURIComponent(server.id)}`;
export const panelAddress = (server: PanelServer) => server.provider === 'sui' ? server.baseUrl : fullPanelAddress(server.baseUrl, server.basePath);
export function panelDraft(server?: PanelServer): PanelDraft {
  const config = server?.config || {};
  return { provider: server?.provider || 'xui', name: server?.name || '', address: server ? panelAddress(server) : '', username: server?.username || '', password: '', token: '', enabled: server?.enabled ?? true, remark: server?.remark || '',
    shareHost: String(config.shareHost || ''), tlsServerName: String(config.tlsServerName || ''), tlsCertFile: String(config.tlsCertFile || ''), tlsKeyFile: String(config.tlsKeyFile || ''), realityTarget: String(config.realityTarget || ''), realityServerName: String(config.realityServerName || ''), realityFingerprint: String(config.realityFingerprint || 'chrome'), realitySpiderX: String(config.realitySpiderX || '/'), clearPassword: false, clearToken: false };
}
export function panelPayload(form: PanelDraft, editing = false) {
  const address = splitPanelAddress(form.address);
  if (!form.name.trim()) throw Error('请填写面板名称');
  const common = { name: form.name.trim(), enabled: form.enabled, remark: form.remark.trim() };
  if (form.provider === 'sui') {
    if (!form.token.trim() && !editing) throw Error('请填写 S-UI 管理员访问令牌');
    return { ...common, baseUrl: fullPanelAddress(address.baseUrl, address.basePath), token: form.token.trim() || undefined };
  }
  if (!(form.token.trim() && !form.clearToken) && !(form.username.trim() && form.password && !form.clearPassword) && !editing) throw Error('请填写登录账号和密码，或管理员访问令牌');
  return { ...common, ...address, basePath: address.basePath || '', username: form.username.trim() || undefined, password: form.clearPassword ? '' : form.password || undefined, token: form.clearToken ? '' : form.token.trim() || undefined,
    ...Object.fromEntries(['shareHost', 'tlsServerName', 'tlsCertFile', 'tlsKeyFile', 'realityTarget', 'realityServerName', 'realityFingerprint', 'realitySpiderX'].map(key => [key, String(form[key as keyof PanelDraft]).trim()])) };
}
export function panelWorkspace(server: Pick<PanelServer, 'id' | 'provider'>, section?: string) {
  return { path: '/panel-resources', query: { serverId: server.id, provider: server.provider, ...(section ? { section, resource: section } : {}) } };
}
