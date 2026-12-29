<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElDialog, ElMessage, ElMessageBox } from 'element-plus';
import 'element-plus/es/components/dialog/style/css';
import { Plus, RefreshCw, Server, ArrowRight, Search } from 'lucide-vue-next';
import XrayCoreDialog from '../components/XrayCoreDialog.vue';
import PanelDetails from '../components/PanelDetails.vue';
import { api } from '../api';
import { panelAddress, panelDraft, panelEndpoint, panelLabel, panelPayload, panelWorkspace, type PanelServer } from '../panel-connections';

type Check = { label: string; supported: boolean; message?: string };
type Capability = { provider: string; checks: Check[]; version?: string; checkedAt: string; supported: boolean };
const router=useRouter(), route = useRoute(), servers = ref<PanelServer[]>([]), loading = ref(false), error = ref('');
const search = ref(''), provider = ref(String(route.query.provider || '')), state = ref('');
const pending = ref(new Set<string>()), checks = ref<Record<string, Capability>>({}), failures = ref<Record<string, string>>({});
const editing = ref(''), dialog = ref(false), saving = ref(false), reading = ref(false), formError = ref(''), form = reactive(panelDraft());
const detail = ref<{ title: string; data?: unknown; capability?: Capability }>(), coreServer = ref<PanelServer>();
const message = (cause: unknown) => cause instanceof Error ? cause.message : '操作失败，请重试';
const visible = computed(() => servers.value.filter(server => (!provider.value || server.provider === provider.value) && (!state.value || server.enabled === (state.value === 'enabled')) && `${server.name} ${panelAddress(server)} ${server.remark || ''}`.toLowerCase().includes(search.value.trim().toLowerCase())));
const connected = computed(() => Object.values(checks.value).filter(check => check.supported).length);
async function load() {
  loading.value = true; error.value = '';
  try { servers.value = await api('/api/admin/panel-servers'); }
  catch (cause) { error.value = message(cause); }
  finally { loading.value = false; }
}
async function run(server: PanelServer, operation: () => Promise<void>) {
  if (pending.value.has(server.id)) return;
  pending.value = new Set(pending.value).add(server.id); error.value = '';
  try { await operation(); }
  catch (cause) { error.value = message(cause); ElMessage.error(error.value); }
  finally { const next = new Set(pending.value); next.delete(server.id); pending.value = next; }
}
async function inspect(server: PanelServer) {
  await run(server, async () => {
    try {
      const result = await api<Capability>(`${panelEndpoint(server)}/capabilities`);
      checks.value = { ...checks.value, [server.id]: result }; delete failures.value[server.id];
      detail.value = { title: `${server.name} · 接入能力`, capability: result };
    } catch (cause) { delete checks.value[server.id]; failures.value[server.id] = message(cause); throw cause; }
  });
}
async function sync(server: PanelServer) {
  try { await ElMessageBox.confirm(server.provider === 'xui' ? '读取远端入站、出站和路由，同步到本系统。不会导入远端用户。' : '同步已接入业务的客户端与额度。未接入的远端资源仍可在资源工作区查看。', `同步「${server.name}」`, { confirmButtonText: '开始同步', cancelButtonText: '取消', type: 'warning' }); } catch { return; }
  await run(server, async () => {
    const result = await api<Record<string, unknown>>(`${panelEndpoint(server)}/sync`, { method: 'POST' });
    if (result.synced === false) { detail.value = { title: '部分同步未完成', data: result }; ElMessage.warning('部分同步未完成，请查看执行结果'); }
    else ElMessage.success('同步完成，可到节点与服务及任务中心查看结果');
    await load();
  });
}
async function open(server?: PanelServer) {
  editing.value = server?.id || ''; Object.assign(form, panelDraft(server)); formError.value = ''; dialog.value = true;
  if (!server) return;
  reading.value = true;
  try { const secrets = await api<{ password?: string; token?: string }>(`${panelEndpoint(server)}/secrets`); form.password = secrets.password || ''; form.token = secrets.token || ''; }
  catch (cause) { formError.value = '读取已保存凭据失败，请重试：' + message(cause); }
  finally { reading.value = false; }
}
async function save() {
  if (saving.value || reading.value || formError.value.startsWith('读取已保存凭据失败')) return;
  saving.value = true; formError.value = '';
  try {
    const body = panelPayload(form, Boolean(editing.value));
    const saved=await api<{id:string;name:string}>(`/api/admin/${form.provider}-servers${editing.value ? '/' + encodeURIComponent(editing.value) : ''}`, { method: editing.value ? 'PATCH' : 'POST', body });
    delete checks.value[editing.value]; delete failures.value[editing.value]; dialog.value = false; form.password = ''; form.token = ''; if (!editing.value && saved?.id) {
      ElMessage.success('连接已保存，可继续设置套餐');
      await router.push({path:'/sales',query:{serverId:saved.id,name:saved.name}});
    } else {await load(); ElMessage.success('连接已保存，请检测接入能力');}
  } catch (cause) { formError.value = message(cause); }
  finally { saving.value = false; }
}
async function testDraft(certs = false) {
  saving.value = true; formError.value = '';
  try {
    const root = editing.value ? `/api/admin/xui-servers/${editing.value}/${certs ? 'certs' : 'test'}-draft` : `/api/admin/xui/${certs ? 'certs' : 'test'}`;
    const result = await api<{ found?: boolean; certFile?: string; keyFile?: string }>(root, { method: 'POST', body: panelPayload(form, Boolean(editing.value)) });
    if (certs && result.found) { form.tlsCertFile = result.certFile || ''; form.tlsKeyFile = result.keyFile || ''; ElMessage.success('证书路径已读取并填入'); }
    else if (certs) ElMessage.warning('面板未返回证书路径');
    else ElMessage.success('连接正常');
  } catch (cause) { formError.value = message(cause); }
  finally { saving.value = false; }
}
async function toggle(server: PanelServer) {
  try { await ElMessageBox.confirm('此开关只控制总控是否使用该面板连接，不会停止远端核心或现有客户端。需要停用用户服务时，请在用户与服务中操作。', server.enabled ? '停用连接' : '启用连接', { confirmButtonText: '确认', cancelButtonText: '取消' }); } catch { return; }
  await run(server, async () => {
    const body = server.provider === 'sui' ? { name: server.name, baseUrl: server.baseUrl, enabled: !server.enabled, remark: server.remark || '' } : { enabled: !server.enabled };
    await api(panelEndpoint(server), { method: 'PATCH', body }); await load();
  });
}
async function remove(server: PanelServer) {
  try { await ElMessageBox.confirm('仅移除本系统连接，远端配置保留。存在服务关联时会拒绝删除，请先处理关联。', `移除「${server.name}」`, { type: 'warning', confirmButtonText: '移除连接', cancelButtonText: '取消' }); } catch { return; }
  await run(server, async () => { await api(panelEndpoint(server), { method: 'DELETE' }); await load(); });
}
async function more(server: PanelServer, event: Event) {
  const select = event.target as HTMLSelectElement, action = select.value; select.value = '';
  if (action === 'toggle') return toggle(server);
  if (action === 'delete') return remove(server);
  if (action === 'core') { coreServer.value = server; return; }
  if (action === 'copy') { try { await navigator.clipboard.writeText(panelAddress(server)); ElMessage.success('地址已复制'); } catch { ElMessage.info(panelAddress(server)); } return; }
  await run(server, async () => {
    const config = { status: { suffix: '/status', title: '运行状态' }, presence: { suffix: '/client-presence', title: '在线客户端' }, certs: { suffix: '/certs', title: '证书状态' }, version: { suffix: '/detect-version', title: '版本检测', method: 'POST' }, socks: { suffix: '/sync-socks', title: 'SOCKS 模板导入结果', method: 'POST' } }[action];
    if (!config) return;
    const data = await api(`${panelEndpoint(server)}${config.suffix}`, { method: 'method' in config ? 'POST' : 'GET' }); detail.value = { title: `${server.name} · ${config.title}`, data }; if (action === 'version') await load();
  });
}
onMounted(load);
</script>

<template>
  <section class="operations-page panel-connections-page">
    <header class="page-head"><div><div class="eyebrow">RESOURCE CONTROL</div><h1>服务器与套餐</h1><p>接入 3x-ui 或 S-UI 后，进入销售设置填写介绍、名额与套餐。</p></div><div class="hub-actions"><button class="hub-button" :disabled="loading" @click="load"><RefreshCw :size="15" />刷新</button><button class="hub-button primary" @click="open()"><Plus :size="15" />接入面板</button></div></header>
    <div v-if="error" class="hub-alert error" role="alert">{{ error }}</div>
    <div class="connection-summary"><span>全部连接 <strong>{{ servers.length }}</strong></span><span>连接启用 <strong>{{ servers.filter(item => item.enabled).length }}</strong></span><span>本次能力检测通过 <strong>{{ connected }}</strong></span><small>未检测代表状态未知，不代表离线。</small></div>
    <section class="hub-card">
      <div class="hub-toolbar"><label class="hub-search"><Search :size="16" /><input v-model="search" aria-label="搜索面板" placeholder="名称、地址或备注" /></label><div class="hub-actions"><select v-model="provider" class="panel-select" aria-label="面板类型"><option value="">全部面板</option><option value="xui">3x-ui</option><option value="sui">S-UI</option></select><select v-model="state" class="panel-select" aria-label="连接启用状态"><option value="">全部状态</option><option value="enabled">连接启用</option><option value="disabled">连接停用</option></select></div></div>
      <div class="hub-table-wrap"><table class="hub-table" aria-label="统一面板连接"><thead><tr><th>面板 / 类型</th><th>访问地址</th><th>接入状态</th><th>管理操作</th></tr></thead><tbody>
        <tr v-for="server in visible" :key="server.id"><td><div class="hub-entity"><span class="hub-avatar"><Server :size="18" /></span><div><strong>{{ server.name }}</strong><small>{{ panelLabel(server.provider) }}<template v-if="server.remark"> · {{ server.remark }}</template></small></div></div></td><td data-label="访问地址"><span class="connection-address">{{ panelAddress(server) }}</span></td><td data-label="接入状态"><span class="status-pill" :class="{ off: !server.enabled }">{{ server.enabled ? '连接启用' : '连接停用' }}</span><small class="resource-note" :class="{ 'form-error': failures[server.id] }">{{ failures[server.id] ? '检测失败' : checks[server.id] ? checks[server.id]?.supported ? '能力检测通过' : checks[server.id]?.checks.some(check => check.supported) ? '部分能力缺失' : '检测失败' : '尚未检测' }}</small><small v-if="checks[server.id]" class="resource-note">{{ new Date(checks[server.id]!.checkedAt).toLocaleTimeString('zh-CN') }}</small></td><td><div class="hub-actions"><router-link class="hub-link" :to="{path:'/sales',query:{serverId:server.id,name:server.name}}">销售设置</router-link><button class="hub-link" :disabled="pending.has(server.id) || !server.enabled" @click="inspect(server)">检测能力</button><button class="hub-link" :disabled="pending.has(server.id) || !server.enabled" @click="sync(server)">同步</button><router-link class="hub-link" :to="panelWorkspace(server)">资源管理 <ArrowRight :size="13" /></router-link><button class="hub-link" :disabled="pending.has(server.id)" @click="open(server)">编辑连接</button><select class="panel-select" aria-label="更多连接操作" :disabled="pending.has(server.id)" value="" @change="more(server, $event)"><option value="" disabled>更多操作</option><option value="copy">复制地址</option><option value="socks" :disabled="!server.enabled">导入 SOCKS 模板</option><template v-if="server.provider === 'xui'"><option value="status" :disabled="!server.enabled">运行状态</option><option value="version" :disabled="!server.enabled">检测版本</option><option value="core" :disabled="!server.enabled">更换 Xray 内核</option><option value="presence" :disabled="!server.enabled">在线客户端</option><option value="certs" :disabled="!server.enabled">读取证书</option></template><option value="toggle">{{ server.enabled ? '停用连接' : '启用连接' }}</option><option value="delete">移除连接</option></select></div><small v-if="pending.has(server.id)" class="resource-note" role="status">正在执行，请稍候…</small></td></tr>
        <tr v-if="!visible.length"><td colspan="4" class="table-empty">{{ loading ? '正在读取连接…' : servers.length ? '没有匹配的连接' : '接入面板后，即可在总控管理节点和转发资源。' }}</td></tr>
      </tbody></table></div>
    </section>
    <p class="maintenance-note">连接开关与用户服务停用相互独立。面板能力以检测结果为准，新增协议不等同于已支持按用户计费。</p>
  </section>
  <ElDialog align-center v-model="dialog" :title="editing ? '编辑面板连接' : '接入面板'" width="min(680px, calc(100vw - 32px))" destroy-on-close :close-on-click-modal="false" :show-close="!saving && !reading" :close-on-press-escape="!saving && !reading">
    <form class="hub-form" @submit.prevent="save"><fieldset :disabled="saving || reading" class="connection-fields"><label>面板类型<select v-model="form.provider" aria-label="接入面板类型" :disabled="Boolean(editing)"><option value="xui">3x-ui</option><option value="sui">S-UI</option></select></label><label>面板名称<input v-model="form.name" required maxlength="100" placeholder="例如：香港主面板" /></label><label>完整面板地址<input v-model="form.address" required type="url" placeholder="直接粘贴浏览器中的完整地址，包含端口与路径" /></label><div v-if="form.provider === 'xui'" class="hub-form-grid"><label>用户名<input v-model="form.username" autocomplete="off" :required="!form.token && !editing" maxlength="100" /></label><label>密码<input v-model="form.password" type="text" autocomplete="off" :disabled="form.clearPassword" :required="!form.token && !editing" maxlength="256" /></label></div><label v-else>管理员访问令牌<input v-model="form.token" aria-label="管理员访问令牌" type="text" autocomplete="off" :required="!editing" maxlength="4096" /><small>在 S-UI 的管理页面生成管理员 Token。编辑时直接显示已保存内容。</small></label>
      <details><summary>高级设置与备注</summary><div class="connection-options"><template v-if="form.provider === 'xui'"><label>管理员访问令牌<input v-model="form.token" :disabled="form.clearToken" autocomplete="off" maxlength="2048" /></label><div v-if="editing" class="hub-form-grid"><label class="hub-checkbox"><input v-model="form.clearPassword" type="checkbox" />清除已保存密码</label><label class="hub-checkbox"><input v-model="form.clearToken" type="checkbox" />清除已保存令牌</label></div><div class="hub-form-grid"><label>分享主机<input v-model="form.shareHost" /></label><label>TLS 域名<input v-model="form.tlsServerName" /></label><label>证书文件<input v-model="form.tlsCertFile" /></label><label>私钥文件<input v-model="form.tlsKeyFile" /></label></div><button class="hub-button" type="button" @click="testDraft(true)">从面板读取证书</button><div class="hub-form-grid"><label>Reality 目标<input v-model="form.realityTarget" /></label><label>Reality 域名<input v-model="form.realityServerName" /></label><label>指纹<input v-model="form.realityFingerprint" /></label><label>探测路径<input v-model="form.realitySpiderX" /></label></div></template><label>备注<input v-model="form.remark" maxlength="500" /></label><label class="hub-checkbox"><input v-model="form.enabled" type="checkbox" />启用面板连接</label></div></details>
    </fieldset><p v-if="reading" role="status">正在读取已保存凭据…</p><p v-if="formError" class="form-error" role="alert">{{ formError }}</p><footer><button v-if="form.provider === 'xui'" type="button" class="hub-button" :disabled="saving || reading" @click="testDraft()">测试连接</button><button type="button" class="hub-button" :disabled="saving || reading" @click="dialog = false">取消</button><button class="hub-button primary" :disabled="saving || reading || formError.startsWith('读取已保存凭据失败')">{{ saving ? '正在保存…' : '保存连接' }}</button></footer></form>
  </ElDialog>
  <ElDialog align-center :model-value="Boolean(detail)" :title="detail?.title" width="min(680px, calc(100vw - 32px))" @close="detail = undefined"><template v-if="detail?.capability"><p class="maintenance-note">只读核对接口与资源响应，不会创建或修改远端资源。写入权限仍以实际保存及回读结果为准。</p><ul class="capability-checks"><li v-for="check in detail.capability.checks" :key="check.label"><strong>{{ check.label }}</strong><span class="status-pill" :class="{ off: !check.supported }">{{ check.supported ? '可用' : '未通过' }}</span><small v-if="check.message">{{ check.message }}</small></li></ul></template><PanelDetails v-else-if="detail" :model-value="detail.data" /></ElDialog>
  <XrayCoreDialog v-if="coreServer" :server="coreServer" @close="coreServer = undefined" />
</template>

<style scoped>
.connection-summary { display:flex; align-items:center; flex-wrap:wrap; gap:12px 24px; color:var(--muted); font-size:13px; }
.connection-summary strong { margin-left:8px; color:var(--text); font-size:20px; font-variant-numeric:tabular-nums; }
.connection-summary small { margin-left:auto; }
.connection-address { overflow-wrap:anywhere; }
.hub-entity strong { white-space:normal; overflow-wrap:anywhere; }
.hub-table .hub-actions { flex-wrap:wrap; row-gap:12px; }
.connection-fields { border:0; padding:0; margin:0; display:grid; gap:16px; min-width:0; }
.connection-options { display:grid; gap:16px; padding-top:16px; }
.capability-checks { list-style:none; margin:16px 0 0; padding:0; }
.capability-checks li { display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding:12px 0; border-bottom:1px solid var(--border); }
.capability-checks strong { flex:1; }
.capability-checks small { flex-basis:100%; color:var(--muted); overflow-wrap:anywhere; }
@media (max-width: 700px) {
  .hub-table, .hub-table tbody { display:block; width:100%; }
  .hub-table thead { display:none; }
  .hub-table tr { display:grid; gap:16px; padding:16px; border-top:1px solid var(--border); }
  .hub-table tr:first-child { border-top:0; }
  .hub-table td { display:block; min-width:0; padding:0; border:0; }
  .hub-table td[data-label]::before { content:attr(data-label); display:block; margin-bottom:6px; font-size:12px; color:var(--muted); }
  .hub-entity > div { flex:1; }
  .connection-summary small { margin-left:0; width:100%; }
}
</style>
