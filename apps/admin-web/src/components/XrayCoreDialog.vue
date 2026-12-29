<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import 'element-plus/es/components/alert/style/css';
import 'element-plus/es/components/dialog/style/css';
import 'element-plus/es/components/select/style/css';
import 'element-plus/es/components/option/style/css';
import { ElAlert, ElButton, ElDialog, ElMessage, ElMessageBox, ElOption, ElSelect } from 'element-plus';
import { api } from '../api';
const props = defineProps<{ server: { id: string; name: string } }>();
const emit = defineEmits<{ close: [] }>();
const busy = ref(false), loading = ref(false), error = ref(''), current = ref(''), version = ref('');
const versions = ref<string[]>([]);
const preset = '26.7.28';
const normalize = (tag: string) => tag.replace(/^v/, '');
const running = ref(false);
const rocket = computed(() => versions.value.find(tag => normalize(tag) === preset));
const active = computed(() => running.value && normalize(current.value) === preset);
async function load() {
  loading.value = true; error.value = '';
  versions.value = []; version.value = '';
  try {
    const result = await api<{ status: { xray?: { version?: string; state?: string } }; versions: unknown[] }>(`/api/admin/xui-servers/${props.server.id}/status`);
    running.value = result.status.xray?.state === 'running';
    current.value = result.status.xray?.version || '未运行';
    versions.value = result.versions.map(item => typeof item === 'string' ? item : String((item as Record<string, unknown>)?.tag_name || (item as Record<string, unknown>)?.version || (item as Record<string, unknown>)?.name || '')).filter(value => /^v?\d+\.\d+\.\d+(?:[-.][A-Za-z0-9]+)*$/.test(value));
    version.value = versions.value.find(item => normalize(item) === normalize(current.value)) || '';
  } catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause); }
  finally { loading.value = false; }
}
async function install(target: string, quick = false) {
  if (!target || loading.value || busy.value || !versions.value.includes(target)) return;
  if (!quick) {
    try { await ElMessageBox.confirm(`将「${props.server.name}」的 Xray 内核更换为 ${target}。期间代理连接会短暂中断，完成后会核对版本和运行状态。`, '确认更换内核', { type: 'warning', confirmButtonText: '确认更换', cancelButtonText: '取消' }); }
    catch { return; }
  }
  version.value = target;
  busy.value = true; error.value = '';
  try {
    const result = await api<{ version: string; state: string; changed: boolean }>(`/api/admin/xui-servers/${props.server.id}/xray-version`, { method: 'POST', body: { version: target, confirmed: true }, timeoutMs: 180000 });
    current.value = result.version;
    running.value = result.state === 'running';
    ElMessage.success(result.changed ? `Xray ${result.version} 已运行` : '当前已运行该版本');
  } catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause); }
  finally { busy.value = false; }
}
onMounted(load);
</script>
<template>
  <ElDialog align-center :model-value="true" title="Xray 内核版本" width="min(540px, 94vw)" :close-on-click-modal="!busy" :close-on-press-escape="!busy" :show-close="!busy" @close="emit('close')">
    <p>{{ server.name }} · 当前版本：<strong>{{ current || '读取中…' }}</strong></p>
    <p class="muted-text">选择面板提供的版本。更换失败时系统会尝试恢复原版本，并明确报告恢复结果。</p>
    <ElAlert v-if="error" :title="error" type="error" show-icon :closable="false" />
    <section class="core-preset">
      <div>
        <strong>小火箭兼容版 · {{ preset }}</strong>
        <small v-if="active">当前已运行此版本</small>
        <small v-else-if="!loading && !rocket">面板暂未提供此版本</small>
        <small v-else>点击立即更换，连接会短暂中断。已有入站设置不变。</small>
      </div>
      <ElButton type="primary" :disabled="busy || loading || active || !rocket" :loading="busy && version === rocket" @click="install(rocket || '', true)">
        {{ active ? '已使用' : '一键切换' }}
      </ElButton>
    </section>
    <label class="panel-field-label">手动选择内核版本</label>
    <ElSelect v-model="version" aria-label="目标内核版本" :loading="loading" :disabled="busy || loading" filterable placeholder="选择 Xray 版本" style="width: 100%">
      <ElOption v-for="item in versions" :key="item" :label="item" :value="item" />
    </ElSelect>
    <template #footer><ElButton :disabled="busy" :loading="loading" @click="load">刷新版本</ElButton><ElButton :disabled="busy" @click="emit('close')">关闭</ElButton><ElButton type="primary" :loading="busy" :disabled="loading || !version" @click="install(version)">更换内核</ElButton></template>
  </ElDialog>
</template>
<style scoped>
.core-preset { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px; margin:16px 0; padding:14px; border:1px solid var(--border); border-radius:10px; background:var(--primary-soft); color:var(--text) }
.core-preset div { flex:1 1 235px }
.core-preset small { display:block; color:var(--muted); margin-top:5px; font-size:13px; line-height:1.5 }
</style>
