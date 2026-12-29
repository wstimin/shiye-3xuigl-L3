/** S-UI API v2: https://github.com/alireza0/s-ui/wiki/API-Documentation */
export const suiObjects = ['clients', 'inbounds', 'outbounds', 'endpoints', 'services', 'tls', 'config', 'settings'] as const;
const listFields = ['inbounds', 'clients', 'outbounds', 'endpoints', 'services', 'tls', 'rules'];
export type SuiObject = typeof suiObjects[number];
export type SuiRecord = Record<string, unknown>;

export class SuiClient {
  private readonly base: string;
  constructor(private readonly options: { baseUrl: string; token: string; fetchImpl?: typeof fetch; timeoutMs?: number }) {
    const url = new URL(options.baseUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
      throw new Error('面板地址须为不含账号、查询参数的 HTTP(S) 地址');
    }
    this.base = url.href.replace(/\/+$/, '').replace(/\/apiv2$/, '');
  }

  async request<T = SuiRecord>(endpoint: string, body?: Record<string, unknown>): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.options.timeoutMs ?? 30_000);
    try {
      const response = await (this.options.fetchImpl || fetch)(`${this.base}/apiv2/${endpoint}`, {
        method: body ? 'POST' : 'GET', redirect: 'error', signal: controller.signal,
        headers: { Token: this.options.token, ...(body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
        body: body ? new URLSearchParams(Object.entries(body).map(([key, value]) => [key, typeof value === 'object' ? JSON.stringify(value) : String(value)])) : undefined
      });
      const payload = await response.json().catch(() => null) as { success?: boolean; msg?: string; obj?: T } | null;
      if (!response.ok || payload?.success !== true) {
        const detail = String(payload?.msg || `HTTP ${response.status}，请检查面板地址和 Token`).split(this.options.token).join('[REDACTED]');
        throw new Error(`S-UI：${detail.slice(0, 500)}`);
      }
      // A fresh S-UI serializes unpopulated resource lists as null.
      const result = payload.obj;
      const resource = endpoint.split('?')[0]!;
      if ((resource === 'load' || listFields.includes(resource)) && result && typeof result === 'object' && !Array.isArray(result)) {
        const record = result as SuiRecord;
        for (const field of listFields) {
          if (record[field] === null) record[field] = [];
        }
      }
      return result as T;
    } catch (error) {
      if (controller.signal.aborted) throw new Error('S-UI 请求超时，请检查网络连接');
      if (error instanceof Error && error.message.startsWith('S-UI：')) throw error;
      throw new Error('无法连接 S-UI 面板，请检查面板是否运行、地址及端口是否可达');
    } finally { clearTimeout(timer); }
  }

  read(object: SuiObject) { return this.request(object); }
  status() { return this.request('status?r=cpu,mem,net,sys,sbd'); }
  async capabilities() {
    let status: SuiRecord | undefined;
    let separateRules = false;
    const checks = await Promise.all([
      { label: '运行状态', object: 'status?r=cpu,mem,net,sys,sbd', key: '' },
      ...suiObjects.map(object => ({ label: ({ clients: '客户端与额度', inbounds: '入站', outbounds: '出站', endpoints: '端点', services: '附加服务', tls: 'TLS 证书', config: '路由与 DNS', settings: '面板设置' })[object], object, key: object }))
    ].map(async item => {
      try {
        const value = await this.request(item.object);
        if (!item.key) status = value;
        if (item.key === 'config') separateRules = typeof value?.configStamp === 'string';
        const data = item.key === 'settings' ? value?.settings ?? value : item.key ? value?.[item.key] : value;
        const valid = item.key && !['config', 'settings'].includes(item.key) ? Array.isArray(data) : Boolean(data && typeof data === 'object' && !Array.isArray(data));
        if (!valid) throw Error('资源响应格式不符');
        return { label: item.label, supported: true };
      } catch (cause) { return { label: item.label, supported: false, message: cause instanceof Error ? cause.message : '资源读取失败' }; }
    }));
    checks.push({ label: '维护模式', supported: typeof (status?.sbd as SuiRecord | undefined)?.maintenance === 'boolean', message: '按远端维护状态字段识别；旧版可能不提供此功能' });
    if (separateRules) checks.push({ label: '路由写入模型', supported: false, message: '该面板使用独立路由与 DNS 资源，当前整体路由编辑尚未完成适配；请勿将资源读取成功视为写入兼容' });
    return { provider: 'sui', checks, supported: checks.every(check => check.supported), checkedAt: new Date().toISOString() };
  }
  async save(object: SuiObject, action: 'new' | 'edit' | 'del' | 'set', data: SuiRecord) {
    let nativeData: SuiRecord | number | string = data;
    // S-UI requires an explicit JSON list even when a new client has no custom links.
    if (object === 'clients' && action === 'new' && data.links == null) nativeData = { ...data, links: [] };
    if (action === 'del') {
      const id = Number(data.id);
      if (!Number.isSafeInteger(id) || id <= 0) throw new Error('S-UI 删除需要有效的资源 ID');
      nativeData = id;
      if (['inbounds', 'outbounds', 'endpoints', 'services'].includes(object)) {
        const resources = (await this.read(object))[object];
        const row = Array.isArray(resources) ? resources.find(item => Number(item?.id) === id) : undefined;
        if (!row || typeof row.tag !== 'string' || !row.tag) throw new Error('S-UI 资源已不存在，请刷新后重试');
        // Tagged resources delete by JSON string; clients and TLS delete by numeric ID.
        nativeData = JSON.stringify(row.tag);
      }
    }
    return this.request('save', { object, action, data: nativeData });
  }
}
