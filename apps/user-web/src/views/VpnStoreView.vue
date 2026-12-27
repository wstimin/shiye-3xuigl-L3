<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { randomUuid } from '@shiye/shared';
import { Copy, QrCode, RefreshCw, ShoppingBag, X } from 'lucide-vue-next';
import { api } from '../api';
import { notify, notifyError, notifySuccess } from '../notify';
import { states, kinds, date, money, size, type Order } from '../../../web-shared/vpn';
import '../../../web-shared/vpn.css';

type Pack = { id: string; name: string; price: number; totalBytes: number };
type Plan = Pack & { days: number; renewalPrice: number; revision: string };
type Offer = { id: string; name: string; description: string; reason: string; graceDays: number; plans: Plan[] };
type Service = {
  id: string;
  name: string;
  plan: string;
  days: number;
  renewalPrice: number;
  packs: Pack[];
  state: string;
  cycleEnd: string;
  expireAt: string;
  reservedUntil: string;
  holdsSlot: boolean;
  syncPending: boolean;
  totalBytes: number;
  usedBytes: number;
  remainingBytes: number;
  lastSyncedAt: string;
  link?: string;
  subscription?: string;
};
type Store = {
  balance: string;
  customerId: string;
  legacy: boolean;
  offers: Offer[];
  services: Service[];
  orders: Order[];
};
type Payment = {
  kind: 'buy' | 'traffic' | 'renew';
  id: string;
  title: string;
  detail: string;
  amount: number;
  revision?: string;
  packId?: string;
  cycleEnd?: string;
};
const route = useRoute(),
  router = useRouter(),
  shop = computed(() => route.path === '/store');
const data = ref<Store>(),
  error = ref(''),
  busy = ref(false),
  loading = ref(false);
const modal = ref<HTMLDialogElement>(),
  payment = ref<Payment>(),
  qr = ref(''),
  qrTitle = ref('');
const expanded = ref(''),
  activePack = ref('');
let timer = 0;
async function load() {
  loading.value = true;
  error.value = '';
  try {
    data.value = await api<Store>('/api/user/vpn');
  } catch (e) {
    error.value = e instanceof Error ? e.message : '无法加载服务';
  } finally {
    loading.value = false;
  }
}
function links(s: Service) {
  const sub = location.origin + s.subscription;
  return [
    { title: '节点链接', value: s.link! },
    { title: '通用订阅', value: sub + '/base64' },
    { title: 'Clash 订阅', value: sub + '/clash' },
  ];
}
function ask(p: Payment) {
  payment.value = p;
  qr.value = '';
  modal.value?.showModal();
}
async function pay() {
  const p = payment.value;
  if (!p || busy.value || !data.value) return;
  busy.value = true;
  try {
    const key = ['vpn', data.value.customerId, p.kind, p.id, p.packId || '', p.cycleEnd || '', p.revision || ''].join(
      ':',
    );
    const requestId = sessionStorage.getItem(key) || randomUuid();
    sessionStorage.setItem(key, requestId);
    const result = await api<Order>('/api/user/vpn/' + (p.kind === 'buy' ? 'buy' : p.id + '/extend'), {
      method: 'POST',
      timeoutMs: 120000,
      body:
        p.kind === 'buy'
          ? { requestId, planId: p.id, revision: p.revision }
          : { requestId, kind: p.kind, packId: p.packId, cycleEnd: p.cycleEnd },
    });
    sessionStorage.removeItem(key);
    modal.value?.close();
    if (result.status === 'success') notifySuccess(kinds[p.kind] + '成功');
    else
      notify({
        type: result.status === 'pending' ? 'info' : 'warning',
        message: result.status === 'pending' ? '订单正在核对，请勿重复购买。' : '交付未完成，款项已退回余额。',
      });
    if (shop.value) await router.push('/');
    else await load();
  } catch (e) {
    modal.value?.close();
    notifyError(e);
    await load();
  } finally {
    busy.value = false;
  }
}
async function showQr(title: string, value: string) {
  try {
    const QRCode = (await import('qrcode')).default;
    qr.value = await QRCode.toDataURL(value, { width: 360, margin: 4 });
    qrTitle.value = title;
    payment.value = undefined;
    modal.value?.showModal();
  } catch {
    notifyError(new Error('链接太长，请复制后导入'));
  }
}
async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    const field = document.createElement('textarea');
    field.value = value;
    document.body.append(field);
    field.select();
    try {
      if (!document.execCommand('copy')) throw Error();
    } catch {
      notifyError(new Error('请在展开的链接中长按复制'));
      return;
    } finally {
      field.remove();
    }
  }
  notifySuccess('链接已复制');
}
const pending = (s: Service) => data.value?.orders.some((o) => o.serviceId === s.id && o.status === 'pending');
onMounted(() => {
  void load();
  timer = window.setInterval(() => {
    const current = data.value;
    if (
      !document.hidden &&
      !loading.value &&
      !busy.value &&
      current &&
      (current.orders.some((o) => o.status === 'pending') ||
        current.services.some(
          (s) => s.state !== 'expired' && Date.parse(s.cycleEnd) <= Date.now() && Date.parse(s.expireAt) > Date.now(),
        ))
    )
      void load();
  }, 15000);
});
onUnmounted(() => window.clearInterval(timer));
</script>
<template>
  <section class="vpn">
    <header class="v-head">
      <div>
        <h1>{{ shop ? '套餐商店' : '我的服务' }}</h1>
        <p v-if="data" class="muted">
          可用余额 <strong>{{ money(data.balance) }}</strong
          >　<router-link class="v-link" to="/finance">充值余额</router-link>
        </p>
      </div>
      <div class="v-row">
        <button class="v-btn" aria-label="刷新" :disabled="loading" @click="load"><RefreshCw :size="16" /></button
        ><router-link class="v-btn action" :to="shop ? '/' : '/store'"
          ><ShoppingBag :size="16" />{{ shop ? '我的服务' : '购买套餐' }}</router-link
        >
      </div>
    </header>
    <p v-if="error" class="v-error">{{ error }}</p>
    <p v-if="loading && !data" role="status">正在加载…</p>
    <template v-if="data && shop">
      <div v-if="!data.offers.length" class="v-card v-empty">
        <h2>暂无在售套餐</h2>
        <p class="muted">上架后可在这里查看价格与有效期。</p>
      </div>
      <section v-for="o in data.offers" :key="o.id" class="v-card v-stack">
        <div class="v-head">
          <h2>{{ o.name }}</h2>
          <span class="v-tag" :class="{ ok: !o.reason }">{{ o.reason || '可购买' }}</span>
        </div>
        <p v-if="o.description" class="v-copy muted">{{ o.description }}</p>
        <div class="v-grid">
          <div v-for="p in o.plans" :key="p.id" class="v-stack tier" :class="{ single: o.plans.length === 1 }">
            <h3>{{ p.name }}</h3>
            <div>
              <strong class="v-number">{{ size(p.totalBytes) }}</strong> / {{ p.days }} 天<small
                >每期续费 {{ money(p.renewalPrice) }}</small
              >
            </div>
            <div class="v-head v-line">
              <strong>{{ money(p.price) }}</strong
              ><button
                class="v-btn action"
                :disabled="!!o.reason || busy"
                @click="
                  ask({
                    kind: 'buy',
                    id: p.id,
                    title: o.name + ' · ' + p.name,
                    amount: p.price,
                    revision: p.revision,
                    detail: size(p.totalBytes) + ' / ' + p.days + ' 天，付款后自动开通一条独立连接。',
                  })
                "
              >
                立即购买
              </button>
            </div>
          </div>
        </div>
        <small>每份套餐含独立节点、通用订阅和 Clash 订阅。到期停用，名额保留 {{ o.graceDays }} 天。</small>
      </section>
    </template>
    <template v-else-if="data">
      <aside v-if="data.legacy" class="v-note v-head">
        <strong>管理员分配的服务</strong>
        <div class="v-row">
          <router-link class="v-link" to="/legacy">服务总览</router-link
          ><router-link class="v-link" to="/nodes">连接与续费</router-link>
        </div>
      </aside>
      <div v-if="!data.services.length" class="v-card v-empty">
        <h2>还没有购买套餐</h2>
        <p class="muted">选择适合你的流量和有效期，开通后即可扫码连接。</p>
        <router-link class="v-btn" to="/store">浏览套餐</router-link>
      </div>
      <article v-for="s in data.services" :key="s.id" class="v-stack v-card">
        <div class="v-head">
          <div class="v-row">
            <h2>{{ s.name }}</h2>
            <span>{{ s.plan }}</span
            ><span class="v-tag" :class="{ ok: s.state === 'active' }">{{ states[s.state] }}</span>
          </div>
          <small>服务编号 {{ s.id }}</small>
        </div>
        <div v-if="s.syncPending || pending(s)" class="v-note">正在核对远端服务，请勿重复下单。</div>
        <div class="v-grid">
          <div>
            <small>本期剩余</small><strong class="v-number">{{ size(s.remainingBytes) }}</strong
            ><small>已用 {{ size(s.usedBytes) }} / {{ size(s.totalBytes) }}</small>
          </div>
          <div>
            <small>本期结束</small><strong>{{ date(s.cycleEnd) }}</strong
            ><small>加购流量到期不结转</small>
          </div>
          <div>
            <small>服务到期</small><strong>{{ date(s.expireAt) }}</strong
            ><small>{{ s.holdsSlot ? '名额保留至 ' + date(s.reservedUntil) : '名额已释放，续期需有空位' }}</small>
          </div>
        </div>
        <div class="v-bar"><i :style="{ width: (100 * s.usedBytes) / s.totalBytes + '%' }"></i></div>
        <div class="v-head">
          <button v-if="s.link" class="v-btn action" @click="expanded = expanded === s.id ? '' : s.id">
            {{ expanded === s.id ? '收起连接' : '查看链接与二维码' }}
          </button>
          <div
            v-if="
              !s.syncPending && !pending(s) && !['admin_disabled', 'server_limited', 'provisioning'].includes(s.state)
            "
            class="v-row"
          >
            <button
              v-if="s.packs.length && s.state !== 'expired'"
              class="v-btn"
              @click="activePack = activePack === s.id ? '' : s.id"
            >
              加购流量
            </button>
            <button
              class="v-btn"
              @click="
                ask({
                  kind: 'renew',
                  id: s.id,
                  amount: s.renewalPrice,
                  title: s.name + ' · ' + s.plan,
                  detail:
                    '续期 ' + s.days + ' 天。未到期时，新周期从原到期时间开始，本期流量不变。已到期则从现在起计。',
                })
              "
            >
              续期 {{ s.days }} 天 · {{ money(s.renewalPrice) }}
            </button>
          </div>
          <small>上次同步 {{ date(s.lastSyncedAt) }}</small>
        </div>
        <div
          v-if="activePack === s.id && !pending(s) && ['active', 'exhausted'].includes(s.state)"
          class="v-stack v-line"
        >
          <strong>仅本期有效 · {{ date(s.cycleEnd) }} 失效</strong>
          <div class="v-row">
            <button
              v-for="p in s.packs"
              :key="p.id"
              class="v-btn"
              @click="
                ask({
                  kind: 'traffic',
                  id: s.id,
                  packId: p.id,
                  cycleEnd: s.cycleEnd,
                  amount: p.price,
                  title: s.name + ' · ' + p.name,
                  detail:
                    '加购 ' +
                    size(p.totalBytes) +
                    '，仅限本期使用，' +
                    date(s.cycleEnd) +
                    ' 到期。未用完的流量不会结转。',
                })
              "
            >
              {{ p.name }} · {{ size(p.totalBytes) }} · {{ money(p.price) }}
            </button>
          </div>
        </div>
        <div v-if="s.link && expanded === s.id" class="v-stack v-line">
          <div v-for="item in links(s)" :key="item.title" class="v-head">
            <strong>{{ item.title }}</strong>
            <input
              readonly
              :aria-label="item.title"
              :value="item.value"
              style="flex: 1; min-width: 120px"
              @focus="($event.target as HTMLInputElement).select()"
            />
            <div class="v-row">
              <button class="v-btn" @click="copy(item.value)"><Copy :size="15" />复制</button
              ><button class="v-btn" @click="showQr(item.title, item.value)"><QrCode :size="15" />二维码</button>
            </div>
          </div>
          <div class="v-head">
            <small>链接和二维码含个人凭据，请勿分享。</small
            ><a class="v-link" :href="'clash://install-config?url=' + encodeURIComponent(links(s)[2]!.value)"
              >导入 Clash / Mihomo</a
            >
          </div>
        </div>
      </article>
      <details v-if="data.orders.length" class="v-card">
        <summary>购买记录（{{ data.orders.length }}）</summary>
        <div v-for="o in data.orders" :key="o.id" class="v-head v-line order">
          <div>
            <strong>{{ kinds[o.kind] }} · {{ money(o.amount) }}</strong
            ><small>{{ date(o.createdAt) }} · {{ o.id }}</small>
          </div>
          <span class="v-tag" :class="{ ok: o.status === 'success' }">{{ states[o.status] }}</span>
        </div>
      </details>
    </template>
    <dialog ref="modal" class="v-card" aria-labelledby="pay-title" @cancel="busy && $event.preventDefault()">
      <div class="v-stack">
        <div class="v-head">
          <h2 id="pay-title">{{ payment ? '确认' + kinds[payment.kind] : qrTitle }}</h2>
          <button class="v-link" aria-label="关闭" :disabled="busy" @click="modal?.close()"><X :size="20" /></button>
        </div>
        <template v-if="payment && data">
          <strong>{{ payment.title }}</strong>
          <p class="muted">{{ payment.detail }}</p>
          <div class="v-head v-line">
            <span>余额支付</span><strong class="v-number">{{ money(payment.amount) }}</strong>
          </div>
          <router-link v-if="Number(data.balance) < payment.amount" class="v-btn action" to="/finance"
            >余额不足，前往充值</router-link
          >
          <button v-else class="v-btn action" :disabled="busy" @click="pay">
            {{ busy ? '正在处理，请稍候…' : '确认支付 ' + money(payment.amount) }}
          </button>
        </template>
        <template v-else-if="qr"
          ><img :src="qr" :alt="qrTitle + '二维码'" /><small>使用客户端扫码导入，请勿转发。</small></template
        >
      </div>
    </dialog>
  </section>
</template>
<style scoped>
.tier {
  border: 1px solid var(--border);
  border-radius: 9px;
  padding: 18px;
  background: var(--bg);
}
@media (min-width: 860px) {
  .vpn .tier.single {
    grid-template-columns: 1fr 1.5fr 1fr;
    align-items: center;
  }
  .single .v-line {
    padding: 0;
    border: 0;
  }
}
.tier:hover {
  border-color: var(--primary);
}
.tier .v-number {
  color: var(--primary-strong);
}
dialog.v-card {
  margin: auto;
  width: min(400px, 92vw);
  box-shadow: var(--shadow);
  color: var(--text);
}
dialog::backdrop {
  background: var(--overlay);
}
dialog img {
  width: 100%;
}
summary {
  font-weight: 600;
  cursor: pointer;
}
.order {
  margin-top: 14px;
}
</style>
