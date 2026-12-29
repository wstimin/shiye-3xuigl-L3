<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { ElMessage } from 'element-plus';
import { ChevronLeft, Plus } from 'lucide-vue-next';
import { randomUuid, vpnOfferSchema, vpnPlanSchema } from '@shiye/shared';
import { money } from '../../../web-shared/vpn';
import '../../../web-shared/vpn.css';
import PlanAudience from '../components/PlanAudience.vue';
import type { Settings, Plan, Offer } from '../vpn';
import { api } from '../api';

const route = useRoute(),
  serverId = String(route.query.serverId);
const path = '/api/admin/vpn/server/' + encodeURIComponent(serverId);
const form = ref<Settings>({
  name: String(route.query.name || ''),
  description: '',
  published: false,
  capacity: 100,
  graceDays: 3,
  monthlyGb: 0,
  resetDay: 1,
  direction: 'both',
  limitAction: 'pause_sales',
  warningAt: 80,
  timeZone: 'Asia/Shanghai',
});
const offer = ref<Offer>(),
  draft = ref<Plan>(),
  busy = ref(false),
  ready = ref(false);
const show = (e: unknown) => ElMessage.error(e instanceof Error ? e.message : '操作未完成');
async function load(resetForm = true) {
  const data = await api<{ offers: Offer[] }>('/api/admin/vpn/offers?serverId=' + encodeURIComponent(serverId));
  offer.value = data.offers.find((o) => o.serverId === serverId);
  if (resetForm && offer.value) form.value = vpnOfferSchema.parse(offer.value);
  ready.value = true;
}
function edit(plan?: Plan) {
  if (plan) {
    const { visibility = 'all', audience = [], ...fields } = plan;
    draft.value = { ...vpnPlanSchema.parse(fields), id: plan.id, visibility, audience: [...audience] };
  } else {
    draft.value = {
        visibility: 'all',
        audience: [],
        name: '',
        trafficGb: 50,
        displayFactor: 1,
        days: 30,
        price: 0,
        renewalPrice: 0,
        enabled: false,
        sortOrder: offer.value?.plans.length || 0,
        trafficPacks: [],
      };
  }
}
async function save(plan?: Plan) {
  if (busy.value) return;
  if (plan && plan.visibility !== 'all' && !plan.audience?.length) return ElMessage.warning('请至少选择一位用户');
  const input = plan
    ? vpnPlanSchema.safeParse({
        ...plan,
        customerIds: plan.visibility === 'all' ? [] : plan.audience?.map(user => user.id),
      })
    : vpnOfferSchema.safeParse(form.value);
  if (!input.success) return ElMessage.error('请检查名称、价格、流量与有效期，金额最多两位小数');
  busy.value = true;
  try {
    await api(path + (plan ? '/plan' + (plan.id ? '/' + plan.id : '') : ''), {
      method: 'POST',
      body: input.data,
      timeoutMs: 90000,
    });
    if (plan) draft.value = undefined;
    ElMessage.success(plan ? '规格已保存' : '销售设置已保存');
    await load(!plan);
  } catch (e) {
    show(e);
  } finally {
    busy.value = false;
  }
}
onMounted(() => load().catch(show));
</script>
<template>
  <section class="vpn">
    <header class="v-head">
      <div>
        <router-link class="v-link" to="/panels"><ChevronLeft :size="15" />服务器与套餐</router-link>
        <h1>{{ route.query.name }} · 销售设置</h1>
      </div>
      <span v-if="offer" class="v-tag" :class="{ ok: !offer.reason }"
        >{{ offer.reason || '可销售' }} · 已占 {{ offer.occupied }} / {{ offer.capacity }} 份</span
      >
    </header>
    <form v-if="ready" class="v-stack v-card" @submit.prevent="save()">
      <div class="v-head">
        <h2>商店展示</h2>
        <label class="v-row"><input v-model="form.published" type="checkbox" />上架到用户商店</label>
      </div>
      <div class="v-grid">
        <label>展示名称<input v-model.trim="form.name" required maxlength="120" /></label>
        <label>总销售名额<input v-model.number="form.capacity" required type="number" min="1" max="100000" /></label>
        <label>到期保留天数<input v-model.number="form.graceDays" required type="number" min="0" max="90" /></label>
      </div>
      <label
        >服务器介绍<textarea
          v-model="form.description"
          rows="2"
          maxlength="5000"
          placeholder="适用地区、线路特点与使用说明"
        ></textarea>
      </label>
      <small>所有规格共享名额。购买时自动使用编号最小的可用兼容入站。到期立即停用，保留期内可原位续期。</small>
      <h2 class="v-line">服务器月流量</h2>
      <div class="v-grid">
        <label
          >月额度（GB，0 不限）<input
            v-model.number="form.monthlyGb"
            required
            type="number"
            min="0"
            max="1000000"
            step="0.01"
        /></label>
        <label
          >计费方向<select v-model="form.direction">
            <option value="both">双向 · 发送与接收</option>
            <option value="send">单向 · 仅发送</option>
            <option value="receive">单向 · 仅接收</option>
          </select></label
        >
        <label>每月重置日<input v-model.number="form.resetDay" required type="number" min="1" max="31" /></label>
        <label
          >统计时区<select v-model="form.timeZone">
            <option
              v-for="zone in [
                'Asia/Shanghai',
                'UTC',
                'Asia/Tokyo',
                'Asia/Singapore',
                'Europe/London',
                'America/Los_Angeles',
                'America/New_York',
              ]"
              :key="zone"
            >
              {{ zone }}
            </option>
          </select></label
        >
        <label>预警比例（%）<input v-model.number="form.warningAt" required type="number" min="1" max="100" /></label>
        <label
          >用完后的动作<select v-model="form.limitAction">
            <option value="alert">仅提醒</option>
            <option value="pause_sales">提醒并暂停新购</option>
            <option value="disable_services">暂停新购并停用套餐服务</option>
          </select></label
        >
      </div>
      <div class="v-head">
        <small>首次采样后累计主机真实流量，不受展示倍率影响。短月份按月末重置，用户余量不变。</small
        ><button class="v-btn action" :disabled="busy">{{ busy ? '保存中…' : '保存销售设置' }}</button>
      </div>
    </form>
    <section class="v-stack v-card">
      <div class="v-head">
        <div>
          <h2>套餐规格</h2>
          <small>调整规格只影响新订单，已售服务保留购买时的价格和倍率。</small>
        </div>
        <button v-if="offer && !draft" class="v-btn" @click="edit()"><Plus :size="15" />新增规格</button>
      </div>
      <p v-if="!offer" class="v-note">先保存销售设置，再添加套餐价格和流量包。</p>
      <template v-else-if="!draft">
        <p v-if="!offer.plans.length" class="muted">尚未添加规格</p>
        <div v-for="p in offer.plans" :key="p.id" class="v-head v-line">
          <div>
            <strong>{{ p.name }} · {{ p.days }} 天</strong
            ><small
              >实际 {{ Number(p.trafficGb) }} GB × {{ Number(p.displayFactor) }}，展示
              {{ +(p.trafficGb * p.displayFactor).toFixed(4) }} GB</small
            >
          </div>
          <span>售价 {{ money(p.price) }} · 续期 {{ money(p.renewalPrice) }}</span>
          <span class="muted">{{ p.visibility === 'include' ? '仅限 ' + p.audience?.length + ' 人' : p.visibility === 'exclude' ? '排除 ' + p.audience?.length + ' 人' : '所有用户可见' }}</span>
          <div class="v-row">
            <span class="v-tag" :class="{ ok: p.enabled }">{{ p.enabled ? '已启用' : '停售' }}</span
            ><button class="v-link" @click="edit(p)">编辑规格</button>
          </div>
        </div>
      </template>
      <form v-if="draft" class="v-stack v-line" @submit.prevent="save(draft)">
        <div class="v-grid">
          <label>规格名称<input v-model.trim="draft.name" required maxlength="120" /></label>
          <label
            >实际流量（GB）<input v-model.number="draft.trafficGb" required type="number" min="0.01" step="0.01"
          /></label>
          <label
            >展示倍率<input
              v-model.number="draft.displayFactor"
              required
              type="number"
              min="0.1"
              max="100"
              step="0.001"
          /></label>
          <label>有效期（天）<input v-model.number="draft.days" required type="number" min="1" max="3650" /></label>
          <label>售价（元）<input v-model.number="draft.price" required type="number" min="0" step="0.01" /></label>
          <label
            >续期价格（元）<input v-model.number="draft.renewalPrice" required type="number" min="0" step="0.01"
          /></label>
          <label>排序（小号在前）<input v-model.number="draft.sortOrder" required type="number" min="0" /></label>
        </div>
        <PlanAudience v-model:visibility="draft.visibility" v-model:audience="draft.audience" :disabled="busy" />
        <p class="v-note">
          用户看到 {{ +(draft.trafficGb * draft.displayFactor).toFixed(5) }} GB · {{ draft.days }} 天 ·
          {{ money(draft.price) }}。每期恢复基础额度，加购流量不结转。
        </p>
        <div class="v-head">
          <h3>加购流量包</h3>
          <button
            type="button"
            class="v-link"
            :disabled="draft.trafficPacks.length >= 20"
            @click="draft.trafficPacks.push({ id: randomUuid(), name: '', price: 0, trafficGb: 10 })"
          >
            添加流量包
          </button>
        </div>
        <div v-for="(pack, index) in draft.trafficPacks" :key="pack.id" class="v-grid">
          <label>名称<input v-model.trim="pack.name" required maxlength="80" /></label>
          <label
            >实际流量（GB）<input v-model.number="pack.trafficGb" required type="number" min="0.01" step="0.01"
          /></label>
          <label>价格（元）<input v-model.number="pack.price" required type="number" min="0" step="0.01" /></label>
          <div class="v-head">
            <small>展示 {{ +(pack.trafficGb * draft.displayFactor).toFixed(5) }} GB</small
            ><button class="v-link" type="button" @click="draft.trafficPacks.splice(index, 1)">移除</button>
          </div>
        </div>
        <div class="v-head v-line">
          <label class="v-row"><input v-model="draft.enabled" type="checkbox" />启用此规格</label>
          <div class="v-row">
            <button type="button" class="v-btn" :disabled="busy" @click="draft = undefined">取消</button
            ><button class="v-btn action" :disabled="busy">保存规格</button>
          </div>
        </div>
      </form>
    </section>
  </section>
</template>
