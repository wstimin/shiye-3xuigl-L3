<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../api';
import { panelLabel, type PanelServer } from '../panel-connections';
const XuiWorkspace = defineAsyncComponent(() => import('./XuiResourcesView.vue'));
const SuiWorkspace = defineAsyncComponent(() => import('./SuiResourcesView.vue'));
const route = useRoute(), router = useRouter(), panels = ref<PanelServer[]>([]), loading = ref(true), error = ref('');
const selected = computed(() => panels.value.find(panel => panel.id === route.query.serverId));
async function load() {
  loading.value = true; error.value = '';
  try { panels.value = await api('/api/admin/panel-servers'); }
  catch (cause) { error.value = cause instanceof Error ? cause.message : '读取面板失败'; }
  finally { loading.value = false; }
}
function select(event: Event) {
  const panel = panels.value.find(item => item.id === (event.target as HTMLSelectElement).value);
  if (panel) void router.replace({ path: '/panel-resources', query: { serverId: panel.id, provider: panel.provider } });
}
onMounted(load);
</script>
<template>
  <section class="operations-page">
    <header class="page-head"><div><div class="eyebrow">RESOURCE WORKSPACE</div><h1>远端资源</h1><p>选择目标面板，查看和管理真实入站、客户端、网络及运行配置。</p></div><router-link class="hub-button" to="/panels">面板连接</router-link></header>
    <div class="hub-toolbar hub-card"><label class="hub-form">目标面板<select :value="selected?.id || ''" aria-label="资源目标面板" :disabled="loading" @change="select"><option value="" disabled>请选择面板</option><option v-for="panel in panels" :key="panel.id" :value="panel.id">{{ panelLabel(panel.provider) }} · {{ panel.name }}{{ panel.enabled ? '' : '（连接停用）' }}</option></select></label><div v-if="selected" class="hub-actions"><router-link class="hub-button" :to="{ path: '/network-config', query: { provider: selected.provider, serverId: selected.id } }">配置出站与路由</router-link><router-link class="hub-button" to="/nodes">节点与服务</router-link></div></div>
    <div v-if="error" class="hub-alert error" role="alert">{{ error }}<button class="hub-button" @click="load">重试</button></div>
    <div v-else-if="loading" class="hub-empty" role="status">正在读取面板连接…</div>
    <div v-else-if="!selected" class="hub-empty">{{ route.query.serverId ? '所选面板不存在或已移除，请重新选择。' : '选择一个面板开始管理；特有功能会按面板能力展示。' }}</div>
    <div v-else-if="!selected.enabled" class="hub-alert">此连接已停用，请在面板连接中启用后管理资源。</div>
    <component :is="selected.provider === 'sui' ? SuiWorkspace : XuiWorkspace" v-else :key="route.fullPath" :resource-server-id="selected.id" embedded />
  </section>
</template>
