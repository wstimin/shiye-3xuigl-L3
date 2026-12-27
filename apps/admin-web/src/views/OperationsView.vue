<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { RefreshCw, ArrowRight } from 'lucide-vue-next';
import { api } from '../api';
import type { Dashboard } from '../vpn';
import { states, kinds, money, date, size } from '../../../web-shared/vpn';
import '../../../web-shared/vpn.css';

const route = useRoute(),
  data = ref<Dashboard>({ offers: [], services: [], orders: [] }),
  busy = ref(false),
  error = ref(''),
  search = ref('');
const overview = computed(() => route.path === '/');
const title = computed(() => (overview.value ? '运营总览' : route.path === '/services' ? '用户服务' : '销售订单'));
const metrics = computed(() => {
  const { offers, services, orders } = data.value;
  return [
    ['面板在线', offers.filter((o) => o.monitor?.online).length + ' / ' + offers.length, '/panels'],
    ['使用中', services.filter((s) => s.state === 'active').length, '/services'],
    [
      '待核对',
      orders.filter((o) => o.status === 'pending').length + services.filter((s) => s.syncError).length,
      '/orders',
    ],
    [
      '已成交金额',
      money(orders.reduce((total, o) => total + (o.status === 'success' ? Number(o.amount) : 0), 0)),
      '/orders',
    ],
  ] as const;
});
const matches = (...values: string[]) => values.join(' ').toLowerCase().includes(search.value.trim().toLowerCase());
const services = computed(() =>
  data.value.services.filter((s) =>
    matches(s.customer.loginUsername, s.snapshot.name, s.snapshot.plan, s.id, s.remoteName, states[s.state] || ''),
  ),
);
const orders = computed(() =>
  data.value.orders.filter((o) => matches(o.customer.loginUsername, o.id, o.serviceId, states[o.status] || '')),
);
async function run(path?: string, disabled?: boolean) {
  if (busy.value) return;
  if (disabled !== undefined)
    try {
      await ElMessageBox.confirm(
        disabled
          ? '将停用此用户的专属客户端，其余用户不受影响。'
          : '将重新核对到期时间、流量和服务器状态，符合条件才恢复。',
        '确认操作',
        { confirmButtonText: '确认', cancelButtonText: '取消' },
      );
    } catch {
      return;
    }
  busy.value = true;
  error.value = '';
  try {
    if (path) {
      const result = await api<{ pending?: boolean; status?: string; monitor?: { error?: string } }>(
        '/api/admin/vpn/' + path,
        { method: 'POST', body: { disabled }, timeoutMs: 120000 },
      );
      if (result.pending || result.status === 'pending' || result.monitor?.error)
        ElMessage.warning(result.monitor?.error || '远端待核对，系统将重试');
      else ElMessage.success('核对完成');
    }
    data.value = await api('/api/admin/vpn');
  } catch (e) {
    error.value = e instanceof Error ? e.message : '操作未完成';
  } finally {
    busy.value = false;
  }
}
onMounted(() => run());
</script>
<template>
  <section class="vpn">
    <header class="v-head">
      <h1>{{ title }}</h1>
      <div class="v-row">
        <router-link v-if="overview" class="v-btn action" to="/panels"
          >配置服务器与套餐 <ArrowRight :size="15"
        /></router-link>
        <router-link v-else-if="route.path === '/services'" class="v-btn" to="/customers">用户与手动分配</router-link>
        <router-link v-else class="v-btn" to="/finance">账户流水</router-link>
        <button class="v-btn" :disabled="busy" @click="run()">
          <RefreshCw :size="15" />{{ busy ? '核对中…' : '刷新' }}
        </button>
      </div>
    </header>
    <p v-if="error" role="alert" class="v-error">{{ error }}</p>
    <template v-if="overview">
      <div class="v-grid">
        <router-link v-for="[label, value, to] in metrics" :key="label" :to="to" class="v-card stat"
          ><small>{{ label }}</small
          ><strong class="v-number">{{ value }}</strong></router-link
        >
      </div>
      <div class="v-head">
        <h2>服务器监测</h2>
        <small>每 10 分钟核对一次 · 未上架的服务器也会监测</small>
      </div>
      <div v-if="!data.offers.length && !busy" class="v-card v-empty">
        <h2>开始销售你的第一档套餐</h2>
        <p class="muted">接入面板，在销售设置中填写介绍和规格，检查通过后即可上架。</p>
        <router-link class="v-btn" to="/panels">管理服务器</router-link>
      </div>
      <section v-for="o in data.offers" :key="o.id" class="v-card v-stack">
        <div class="v-head">
          <div class="v-row">
            <h2>{{ o.name }}</h2>
            <span class="v-tag" :class="{ ok: o.monitor?.online }">{{
              !o.monitor?.checkedAt ? '等待检测' : o.monitor.online ? '面板在线' : '连接异常'
            }}</span
            ><span class="v-tag" :class="{ ok: o.monitor?.coreOnline }">{{
              o.monitor?.coreOnline ? '内核运行中' : '内核待检查'
            }}</span
            ><span class="muted">{{ o.reason || '销售中' }}</span>
          </div>
          <div class="v-row">
            <button class="v-link" :disabled="busy" @click="run('monitor/' + o.id)">立即检测</button
            ><router-link class="v-link" :to="{ path: '/sales', query: { serverId: o.serverId, name: o.name } }"
              >销售设置</router-link
            >
          </div>
        </div>
        <p v-if="o.monitor?.error" class="v-error">{{ o.monitor.error }} · 自 {{ date(o.monitor.since) }} 起</p>
        <p v-if="o.monitor?.counterError" class="v-error">流量计数不可用，正在等待下一次采样</p>
        <p v-if="o.limitBytes && o.usedBytes * 100 >= o.limitBytes * o.warningAt" class="v-error">
          {{ o.exceeded ? '月流量已用完' : '月流量已达到预警线' }} ·
          {{
            o.limitAction === 'alert'
              ? '仅提醒'
              : o.limitAction === 'disable_services'
                ? '达到限额后暂停新购并停用套餐服务'
                : '达到限额后暂停新购'
          }}
        </p>
        <div class="v-grid">
          <div>
            <small>名额占用</small><strong>{{ o.occupied }} / {{ o.capacity }} 份</strong>
          </div>
          <div>
            <small>本月用量 · 每月 {{ o.resetDay }} 日重置</small
            ><strong>{{ size(o.usedBytes) }} / {{ o.limitBytes ? size(o.limitBytes) : '不限' }}</strong>
            <div v-if="o.limitBytes" class="v-bar">
              <i :style="{ width: Math.min(100, (o.usedBytes * 100) / o.limitBytes) + '%' }"></i>
            </div>
          </div>
          <div>
            <small>发送 / 接收</small
            ><strong>{{ size(o.monitor?.sendBytes) }} / {{ size(o.monitor?.receiveBytes) }}</strong
            ><small v-if="o.monitor?.rxRate != null && o.monitor?.txRate != null"
              >{{ size(o.monitor.txRate) }}/s · {{ size(o.monitor.rxRate) }}/s</small
            >
          </div>
          <div>
            <small>上次在线</small>{{ date(o.monitor?.lastSuccess)
            }}<small>开始统计 {{ date(o.monitor?.accountingSince) }}</small>
          </div>
        </div>
      </section>
    </template>
    <template v-else>
      <div class="v-head">
        <input
          v-model="search"
          type="search"
          aria-label="查询"
          placeholder="搜索账号、编号或状态"
          style="max-width: 340px"
        /><small>共 {{ route.path === '/services' ? services.length : orders.length }} 条</small>
      </div>
      <div class="hub-card hub-table-wrap">
        <table v-if="route.path === '/services'" class="hub-table">
          <thead>
            <tr>
              <th>账号 / 套餐</th>
              <th>实际流量</th>
              <th>服务状态</th>
              <th>到期与名额</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="s in services" :key="s.id">
              <td>
                <strong>{{ s.customer.loginUsername }}</strong
                ><small>{{ s.snapshot.name }} · {{ s.snapshot.plan }}</small
                ><small>{{ s.remoteName }}</small>
              </td>
              <td data-label="实际流量">{{ size(s.usedBytes) }} / {{ size(s.quotaBytes) }}</td>
              <td data-label="服务状态">
                <span class="v-tag" :class="{ ok: s.state === 'active' && !s.syncError }">{{ states[s.state] }}</span
                ><small>{{ s.syncError || date(s.lastSyncedAt) }}</small>
              </td>
              <td data-label="到期与名额">
                {{ date(s.expireAt) }}<small>{{ s.holdsSlot ? '保留至 ' + date(s.reservedUntil) : '已释放' }}</small>
              </td>
              <td>
                <div v-if="s.holdsSlot" class="v-row">
                  <button class="v-link" :disabled="busy" @click="run('service/' + s.id)">同步</button
                  ><button class="v-link" :disabled="busy" @click="run('service/' + s.id, !s.adminDisabled)">
                    {{ s.adminDisabled ? '恢复' : '停用' }}
                  </button>
                </div>
              </td>
            </tr>
            <tr v-if="!services.length">
              <td colspan="5" class="table-empty">暂无套餐服务</td>
            </tr>
          </tbody>
        </table>
        <table v-else class="hub-table">
          <thead>
            <tr>
              <th>用户 / 订单编号</th>
              <th>类型</th>
              <th>金额</th>
              <th>下单时间</th>
              <th>交付状态</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="o in orders" :key="o.id">
              <td>
                <strong>{{ o.customer.loginUsername }}</strong
                ><small>{{ o.id }}</small>
              </td>
              <td data-label="类型">{{ kinds[o.kind] }}</td>
              <td data-label="金额">{{ money(o.amount) }}</td>
              <td data-label="下单时间">{{ date(o.createdAt) }}</td>
              <td data-label="交付状态">
                <span class="v-tag" :class="{ ok: o.status === 'success' }">{{ states[o.status] }}</span
                ><small>{{ o.error }}</small
                ><button
                  v-if="o.status === 'pending'"
                  class="v-link"
                  :disabled="busy"
                  @click="run('service/' + o.serviceId)"
                >
                  重新核对
                </button>
              </td>
            </tr>
            <tr v-if="!orders.length">
              <td colspan="5" class="table-empty">暂无销售订单</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </section>
</template>
<style scoped>
.stat {
  text-decoration: none;
  color: inherit;
}
.stat:hover {
  border-color: var(--primary);
}
.stat small {
  margin-bottom: 6px;
}
</style>
