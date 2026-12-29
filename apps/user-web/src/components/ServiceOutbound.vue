<script setup lang="ts">
import { computed, ref } from 'vue';
import { Route, X } from 'lucide-vue-next';
import { api } from '../api';

type Node = {
  id: string;
  name: string;
  plan: string;
  outboundMode: 'direct' | 'socks' | null;
  link?: string;
  syncPending: boolean;
};
const props = defineProps<{ services: Node[] }>();
const emit = defineEmits<{ changed: [] }>();
const modal = ref<HTMLDialogElement>(), selected = ref<string[]>([]);
const busy = ref(false), result = ref<Record<string, string>>({});
const host = ref(''), port = ref<number | string>(1080), username = ref(''), password = ref('');
const chosen = computed(() => props.services.filter(s => selected.value.includes(s.id)));
const allowEnable = computed(() => chosen.value.length && chosen.value.every(s => s.link && !s.syncPending));
const canClose = computed(() => chosen.value.length && chosen.value.some(s => s.outboundMode !== 'direct'));
function open() {
  result.value = {};
  selected.value = [];
  modal.value?.showModal();
}
function clear() {
  host.value = username.value = password.value = '';
  port.value = 1080;
}
async function apply(mode: 'socks' | 'direct') {
  if (busy.value || !(mode === 'direct' ? canClose.value : allowEnable.value)) return;
  const body = mode === 'direct' ? { mode } : {
    mode, host: host.value.trim(), port: Number(port.value), username: username.value.trim(), password: password.value,
  };
  busy.value = true;
  try {
    for (const s of chosen.value) {
      if (mode === 'direct' && s.outboundMode === 'direct') {
        selected.value = selected.value.filter(id => id !== s.id);
        continue;
      }
      result.value[s.id] = '正在写入并核对…';
      try {
        await api('/api/user/vpn/' + s.id + '/outbound', { method: 'POST', body, timeoutMs: 120000 });
        result.value[s.id] = mode === 'direct' ? '已切换至直连' : '已启用 SOCKS5';
        selected.value = selected.value.filter(id => id !== s.id);
      } catch (e) {
        result.value[s.id] = e instanceof Error ? e.message : '未确认成功，请重试';
      }
    }
    if (!selected.value.length) clear();
    emit('changed');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <button class="v-btn" @click="open"><Route :size="16" />设置出站</button>
  <dialog ref="modal" class="v-card outbound" aria-labelledby="outbound-title" @cancel="busy && $event.preventDefault()" @close="clear">
    <form class="v-stack" autocomplete="off" @submit.prevent="apply('socks')">
      <div class="v-head">
        <h2 id="outbound-title">设置出站</h2>
        <button type="button" class="v-btn" aria-label="关闭弹窗" :disabled="busy" @click="modal?.close()"><X :size="16" /></button>
      </div>
      <div>
        <div class="v-head"><strong>选择节点</strong><small>已选 {{ chosen.length }} 个</small></div>
        <div class="nodes" aria-live="polite">
          <label v-for="s in services" :key="s.id" class="node">
            <input type="checkbox" v-model="selected" :value="s.id" :disabled="busy || ((!s.link || s.syncPending) && s.outboundMode !== 'socks')" />
            <span>{{ s.name }} · {{ s.plan }}
              <small>#{{ s.id.slice(-6) }} {{ !s.link || s.syncPending ? ' · 暂不可启用' : '' }}</small>
            </span>
            <span class="v-tag" :class="{ ok: s.outboundMode === 'socks' }">{{ s.outboundMode === 'socks' ? 'SOCKS5' : s.outboundMode === 'direct' ? '直连' : '默认线路' }}</span>
            <small v-if="result[s.id]" :class="{ failed: !busy && selected.includes(s.id) }">{{ result[s.id] }}</small>
          </label>
        </div>
      </div>
      <div class="fields">
        <label>SOCKS5 地址<input v-model="host" required maxlength="45" placeholder="公网 IPv4 或 IPv6" :disabled="busy" /></label>
        <label>端口<input type="number" v-model="port" required min="1" max="65535" :disabled="busy" /></label>
      </div>
      <div class="fields credentials">
        <label>账号<input v-model="username" maxlength="255" :required="!!password" placeholder="可选" :disabled="busy" /></label>
        <label>密码<input v-model="password" type="password" autocomplete="new-password" maxlength="255" :required="!!username" placeholder="可选" :disabled="busy" /></label>
      </div>
      <p class="muted">只更改勾选的节点。关闭出站无需填写代理信息，切换后请重新连接。</p>
      <div class="v-head v-line">
        <button type="button" class="v-btn" :disabled="busy || !canClose" @click="apply('direct')">关闭并直连</button>
        <button class="v-btn action" :disabled="busy || !allowEnable">{{ busy ? '正在处理…' : '启用出站' }}</button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
.vpn dialog.outbound { width:min(510px,94vw); max-height:90dvh; margin:auto; box-sizing:border-box; color:var(--text); box-shadow:var(--shadow) }
dialog::backdrop { background:var(--overlay) }
.fields { display:grid; grid-template-columns:minmax(0,1fr) 100px; gap:12px }
.credentials { grid-template-columns:repeat(2,minmax(0,1fr)) }
.nodes { max-height:24dvh; overflow:auto; margin-top:8px; border:1px solid var(--border); border-radius:9px }
.vpn label.node { display:grid; grid-template-columns:auto 1fr auto; align-items:center; gap:4px 10px; padding:9px 10px; cursor:pointer }
.node + .node { border-top:1px solid var(--border) }
.node:has(:checked) { background:var(--primary-soft) }
.node > small { grid-column:2/-1; color:var(--primary-strong) }
.node > small.failed { color:var(--danger) }
</style>
