import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { panelAddress, panelDraft, panelPayload, panelWorkspace, type PanelServer } from '../apps/admin-web/src/panel-connections.js';
import { inspectXuiDocument, XuiClient } from '../packages/xui-client/src/index.js';
import { SuiClient } from '../packages/xui-client/src/sui.js';
import { NodesService } from '../apps/api/src/modules/nodes/nodes.service.js';
import { SuiService } from '../apps/api/src/modules/sui/sui.service.js';
import { testLocks } from './test-locks.js';
const fixture = JSON.parse(readFileSync(new URL('./fixtures/panel-contracts.json', import.meta.url), 'utf8'));

test('unified panel forms preserve panel paths, credential semantics and explicitly cleared advanced settings', () => {
  const original: PanelServer = { id: 'one', provider: 'xui', name: 'Original', baseUrl: 'https://panel.example.com:2053', basePath: '/private/', enabled: true, config: { shareHost: 'share.example.com', realityTarget: 'example.com:443' } };
  const form = panelDraft(original); assert.equal(form.address, 'https://panel.example.com:2053/private/'); form.password = 'existing#password'; form.username = 'admin'; form.shareHost = '';
  const body = panelPayload(form, true); assert.equal(body.basePath, 'private'); assert.equal((body as any).shareHost, ''); assert.equal(body.password, 'existing#password');
  form.address = 'https://panel.example.com:2053/'; form.clearPassword = true; form.clearToken = true;
  const cleared = panelPayload(form, true); assert.equal(cleared.basePath, ''); assert.equal(cleared.password, ''); assert.equal(cleared.token, '');
  const sui = panelDraft({ ...original, provider: 'sui', baseUrl: 'https://sui.example.com/app/', basePath: null }); sui.token = ' admin-token '; const saved = panelPayload(sui); assert.equal(saved.baseUrl, 'https://sui.example.com/app/'); assert.equal(saved.token, 'admin-token'); assert.equal('password' in saved, false);
  assert.equal(panelAddress({ ...original, provider: 'sui', baseUrl: 'https://sui.example.com/app/' }), 'https://sui.example.com/app/');
  for (const address of ['file:///etc/passwd', 'https://user:secret@panel.example.com/', 'https://panel.example.com/?query=1']) { sui.address = address; assert.throws(() => panelPayload(sui)); }
  const empty = panelDraft(); assert.throws(() => panelPayload(empty)); empty.name = 'new'; empty.address = 'https://panel.example.com'; assert.throws(() => panelPayload(empty)); empty.provider = 'sui'; assert.throws(() => panelPayload(empty));
  assert.equal(panelWorkspace(original, 'clients').path, '/panel-resources'); assert.equal(panelWorkspace(original).query.provider, 'xui');
});

for (const contract of fixture.xui) test(`${contract.tag} official API contract supports the unified control fingerprint and resource groups`, async () => {
  const document = { openapi: '3.0.0', info: { version: '3.x' }, paths: contract.paths };
  const client = new XuiClient({ baseUrl: 'https://panel.example.com', fetchImpl: async () => new Response(JSON.stringify(document)) });
  assert.equal((await client.detectCapabilities()).trafficEndpointVerified, true, contract.source);
  const report = inspectXuiDocument(document); assert(report.checks.every(check => check.supported), JSON.stringify(report.checks));
});

test('capability reporting verifies HTTP methods and never infers support from a version number', () => {
  const report = inspectXuiDocument({ info: { version: '99.0.0' }, paths: { '/panel/api/clients/add': { get: {} } } });
  assert.equal(report.supported, false); assert.equal(report.checks.find(check => check.label === '客户端与额度')!.supported, false);
  assert.throws(() => inspectXuiDocument({ info: { version: '3.11.0' } }), /接口定义/);
});

for (const contract of fixture.sui) test(`S-UI ${contract.tag} API v2 contract supports resource reads and current control operations`, () => {
  assert.equal(contract.tokenHeader, true, contract.source);
  for (const read of ['inbounds', 'outbounds', 'tls', 'clients', 'config', 'settings', 'status']) assert(contract.get.includes(read), read);
  for (const write of ['save', 'restartSb', 'resetTraffic']) assert(contract.post.includes(write), write);
  assert.equal(contract.post.includes('maintenance'), !['v1.5.5', 'v1.6.0'].includes(contract.tag), 'Older S-UI must not be advertised as supporting maintenance mode');
});

test('S-UI capability inspection is read-only, checks actual response shape and reports partial failures without secrets', async () => {
  const calls: string[] = [];
  const client = new SuiClient({ baseUrl: 'https://sui.example.com/app', token: 'test-secret', fetchImpl: async (url, init) => {
    calls.push(String(url)); assert.equal(init?.method, 'GET'); const key = new URL(String(url)).pathname.split('/').at(-1)!;
    const obj = key === 'status' ? { cpu: 1 } : { [key]: ['config', 'settings'].includes(key) ? {} : [] };
    if (key === 'outbounds') return new Response(JSON.stringify({ success: true, obj: { outbounds: 'bad-format' } }));
    if (key === 'tls') return new Response(JSON.stringify({ success: false, msg: 'test-secret permission denied' }));
    return new Response(JSON.stringify({ success: true, obj }));
  } });
  const result = await client.capabilities(); assert.equal(result.supported, false); assert.equal(result.checks.length, 10); assert.equal(calls.length, 9);
  assert.equal(result.checks.find(check => check.label === '客户端与额度')!.supported, true);
  assert.equal(result.checks.find(check => check.label === '出站')!.supported, false);
  assert(!JSON.stringify(result).includes('test-secret')); assert(!calls.some(url => url.endsWith('/save')));
});

test('unified panel listing exposes editable metadata but never encrypted or plaintext credentials', async () => {
  const rows = ['xui', 'sui'].map(provider => ({ id: provider, provider, name: provider, baseUrl: 'https://example.com', basePath: '/app', username: 'admin', enabled: true, passwordEnc: 'encrypted-password', tokenEnc: 'encrypted-token', config: { shareHost: 'share.example.com' } }));
  const service = new NodesService({ xuiServer: { findMany: async () => rows } } as never, {} as never, {} as never, testLocks());
  const result = await service.listPanelServers(); assert.equal(result.length, 2); assert(!JSON.stringify(result).includes('encrypted-')); assert.equal(result[0]!.hasPassword, true); assert.equal(result[1]!.provider, 'sui');
});


test('S-UI accepts native unwrapped settings and distinguishes the newer routing write model', async () => {
  const client = new SuiClient({ baseUrl: 'https://sui.example.com/app', token: 'fixture', fetchImpl: async url => {
    const key = new URL(String(url)).pathname.split('/').at(-1)!;
    const obj = key === 'settings' ? { webPort: 2095 } : key === 'status' ? { sbd: { maintenance: false } } : key === 'config' ? { config: {}, configStamp: 'opaque-revision' } : { [key]: [] };
    return new Response(JSON.stringify({ success: true, obj }));
  } });
  const result = await client.capabilities();
  assert.equal(result.checks.find(check => check.label === '面板设置')!.supported, true);
  assert.equal(result.checks.find(check => check.label === '维护模式')!.supported, true);
  assert.equal(result.checks.find(check => check.label === '路由写入模型')!.supported, false);
  assert.equal(result.supported, false);
});

test('unreachable S-UI resources report a useful connection error without leaking fetch details', async () => {
  const client = new SuiClient({ baseUrl: 'https://sui.example.com/app', token: 'test-secret', fetchImpl: async () => { throw new TypeError('fetch failed test-secret'); } });
  await assert.rejects(() => client.read('inbounds'), /无法连接 S-UI 面板/);
  const report = await client.capabilities();
  assert.equal(report.supported, false);
  assert.equal(report.checks.filter(check => check.supported).length, 0);
  assert(!JSON.stringify(report).includes('test-secret'));
});

test('S-UI separate routing cannot be overwritten or bypass its resource reference protection', async () => {
  let writes = 0;
  const service = new SuiService({ vpnService:{findMany:async()=>[]}, serviceNode: { findMany: async () => [] } } as never, {} as never, testLocks());
  const responses: Record<string, unknown> = {
    config: { config: {}, configStamp: 'revision' },
    inbounds: { inbounds: [{ id: 1, tag: 'entry', type: 'vless' }] },
    outbounds: { outbounds: [{ id: 2, tag: 'exit', type: 'direct' }] },
    endpoints: { endpoints: [] }
  };
  service.client = async () => ({ read: async (key: string) => responses[key], save: async () => { writes++; } }) as never;
  for (const input of [
    { object: 'config', action: 'set', data: { route: { final: 'exit' } } },
    { object: 'outbounds', action: 'del', data: { id: 2 } },
    { object: 'inbounds', action: 'edit', data: { id: 1, tag: 'renamed-entry', type: 'vless' } }
  ]) await assert.rejects(() => service.save('sui', input as never), /独立路由/);
  assert.equal(writes, 0);
});

test('fresh S-UI null collections allow first client and route without masking missing resources', async () => {
  const client = new SuiClient({ baseUrl: 'https://sui.example.com/app', token: 'fixture', fetchImpl: async () =>
    new Response(JSON.stringify({ success: true, obj: { inbounds: null, clients: null, endpoints: null, rules: null, config: null } })) });
  assert.deepEqual(await client.request('load'), { inbounds: [], clients: [], endpoints: [], rules: [], config: null });
  assert.equal((await client.read('outbounds')).outbounds, undefined);
});
