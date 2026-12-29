<script setup lang="ts">
import { ref, watch } from 'vue';
import { X } from 'lucide-vue-next';
import type { AudienceMember, Plan } from '../vpn';
import { api } from '../api';

defineProps<{ disabled: boolean }>();
const visibility = defineModel<Plan['visibility']>('visibility', { default: 'all' });
const audience = defineModel<AudienceMember[]>('audience', { default: () => [] });
const keyword = ref('');
const page = ref(1);
const items = ref<AudienceMember[]>([]);
const more = ref(false);
const loading = ref(false);
const error = ref('');

watch(keyword, () => { page.value = 1; });
watch([visibility, keyword, page], ([mode, term, current], _, cleanup) => {
  if (mode === 'all') return;
  loading.value = true;
  error.value = '';
  items.value = [];
  const controller = new AbortController();
  const timer = window.setTimeout(async () => {
    try {
      const query = new URLSearchParams({ keyword: term, page: String(current), pageSize: '8' });
      const result = await api<{ items: AudienceMember[]; more: boolean }>(
        '/api/admin/vpn/customers?' + query, { signal: controller.signal }
      );
      if (!controller.signal.aborted) {
        items.value = result.items;
        more.value = result.more;
      }
    } catch (e) {
      if (!controller.signal.aborted) error.value = e instanceof Error ? e.message : '读取用户失败';
    } finally {
      if (!controller.signal.aborted) loading.value = false;
    }
  }, term ? 220 : 0);
  cleanup(() => { window.clearTimeout(timer); controller.abort(); });
}, { immediate: true });

function selected(user: AudienceMember) {
  return audience.value.some(item => item.id === user.id);
}
function toggle(user: AudienceMember) {
  audience.value = selected(user) ? audience.value.filter(item => item.id !== user.id) : [...audience.value, user];
}
</script>
<template>
  <fieldset class="audience v-stack" :disabled="disabled">
    <legend>商店可见范围</legend>
    <div class="v-row">
      <label class="v-row"><input type="radio" v-model="visibility" value="all" />所有用户可见</label>
      <label class="v-row"><input type="radio" v-model="visibility" value="include" />仅指定用户可见</label>
      <label class="v-row"><input type="radio" v-model="visibility" value="exclude" />对指定用户隐藏</label>
    </div>
    <template v-if="visibility !== 'all'">
      <div class="v-head">
        <strong>{{ visibility === 'include' ? '仅以下用户可查看和购买' : '以下用户无法查看和购买' }}（{{ audience.length }}）</strong>
        <button v-if="audience.length" type="button" class="v-link" @click="audience = []">清空选择</button>
      </div>
      <div v-if="audience.length" class="v-row selected">
        <button v-for="user in audience" :key="user.id" type="button" class="v-btn" @click="toggle(user)">
          {{ user.loginUsername }} <X :size="14" />
        </button>
      </div>
      <input v-model.trim="keyword" type="search" aria-label="搜索用户" placeholder="搜索用户名或姓名" maxlength="100" @keydown.enter.prevent />
      <p v-if="error" class="v-error" role="alert">{{ error }}</p>
      <small v-else-if="loading">正在读取用户…</small>
      <small v-else-if="!items.length">没有匹配的用户</small>
      <div v-else class="options">
        <label v-for="user in items" :key="user.id" class="v-row">
          <input type="checkbox" :checked="selected(user)" @change="toggle(user)" />
          <span>{{ user.loginUsername }}<small v-if="user.name !== user.loginUsername">{{ user.name }}</small></span>
        </label>
      </div>
      <div v-if="page > 1 || more" class="v-row">
        <button type="button" class="v-btn" :disabled="loading || page === 1" @click="page--">上一页</button>
        <span>第 {{ page }} 页</span>
        <button type="button" class="v-btn" :disabled="loading || !more" @click="page++">下一页</button>
      </div>
    </template>
    <small>只影响商店展示和新购。已购用户仍可使用、续费和加购流量。</small>
  </fieldset>
</template>
<style scoped>
.audience { min-width:0; margin:0; padding:16px; border:1px solid var(--border); border-radius:10px }
.audience legend { padding:0 6px; font-size:15px; font-weight:600 }
.audience input[type=radio] { width:16px; height:16px; margin:0; accent-color:var(--primary-strong) }
.audience label { cursor:pointer }
.selected { max-height:148px; overflow:auto }
.selected button { background:var(--primary-soft); color:var(--primary-strong); padding:6px 10px; overflow-wrap:anywhere }
.options { display:grid; grid-template-columns:repeat(auto-fill,minmax(min(200px,100%),1fr)); gap:8px }
.options label { padding:10px; background:var(--surface-soft); border-radius:7px; flex-wrap:nowrap }
.options span { min-width:0; overflow-wrap:anywhere }
</style>
