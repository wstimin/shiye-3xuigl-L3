<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { ChevronRight, CircleAlert, CircleUserRound, Home, LogOut, ShoppingBag, ReceiptText } from 'lucide-vue-next';
import LoginScreen from '../../web-shared/LoginScreen.vue';
import BrandMark from '../../web-shared/BrandMark.vue';
import ThemeToggle from '../../web-shared/ThemeToggle.vue';
import { setThemeAccount } from '../../web-shared/theme';
import { applyBranding } from '../../web-shared/branding';
import { api, onSessionExpired } from './api';
import { userAvatarStyle, userInitial } from './avatar';
import { onNotify, type NotifyPayload } from './notify';
import { preloadRoute, routeLoadError, routeLoading } from './router';

type SessionUser = { role: string; username: string; customerId: string };
type Branding = { brandName: string; logoDataUrl: string };
type UserIdentity = { customer: { name: string; loginUsername: string } };

const fallbackBrandName = '十夜服务中心';
const appVersion = __SHIYE_BUILD_INFO__.version;
const nav = [
  { to: '/', label: '我的服务', icon: Home },
  { to: '/store', label: '套餐商店', icon: ShoppingBag },
  { to: '/finance', label: '账单与余额', icon: ReceiptText },
  { to: '/profile', label: '账户设置', icon: CircleUserRound }
];

const route = useRoute();
const checking = ref(true);
const loggingIn = ref(false);
const loginError = ref('');
const user = ref<SessionUser | null>(null);
const userIdentity = ref<UserIdentity['customer'] | null>(null);
const branding = reactive<Branding>({ brandName: fallbackBrandName, logoDataUrl: '' });
const loginForm = reactive({ username: '', password: '' });
const notices = ref<Array<NotifyPayload & { id: number }>>([]);
const currentPageTitle = computed(() => {
  if (route.path === '/payment/result') return '支付结果';
  return nav.find((item) => item.to === route.path)?.label || '用户中心';
});
const displayName = computed(() => userIdentity.value?.name || user.value?.username || '用户');
const displayLoginUsername = computed(() => userIdentity.value?.loginUsername || user.value?.username || '');
const currentUserInitial = computed(() => userInitial(displayName.value));
let noticeId = 0;
let stopNotify: (() => void) | undefined;
let stopSessionExpired: (() => void) | undefined;

watch(user, session => {
  if (session) window.setTimeout(() => {
    if (user.value) for (const item of nav) preloadRoute(item.to);
  }, 800);
});

watch(user, session => setThemeAccount(session?.customerId || null), { flush: 'sync' });

async function loadBranding() {
  try {
    const payload = await api<{ settings: Branding }>('/api/public/branding');
    branding.brandName = payload.settings.brandName || fallbackBrandName;
    branding.logoDataUrl = payload.settings.logoDataUrl || '';
  } catch {
    branding.brandName = fallbackBrandName;
    branding.logoDataUrl = '';
  } finally {
    applyBrowserBranding(branding);
  }
}

async function loadMe() {
  checking.value = true;
  try {
    const session = await api<SessionUser>('/api/auth/me?entry=user');
    user.value = session.role === 'user' ? session : null;
    if (user.value) void loadUserIdentity();
    else userIdentity.value = null;
  } catch {
    user.value = null;
    userIdentity.value = null;
  } finally {
    checking.value = false;
  }
}

async function loadUserIdentity() {
  try {
    const payload = await api<UserIdentity>('/api/user/me');
    userIdentity.value = payload.customer;
  } catch {
    userIdentity.value = null;
  }
}

const registering = ref(false);
const question = ref({ id: '', question: '' });
const answer = ref('');
async function challenge() {
  question.value = { id: '', question: '' };
  answer.value = '';
  try { question.value = await api<typeof question.value>('/api/register/challenge'); }
  catch { loginError.value = '验证题加载失败，请点击换一题重试'; }
}
function switchMode() {
  registering.value = !registering.value;
  loginError.value = loginForm.password = '';
  if (registering.value) void challenge();
}
async function login() {
  loggingIn.value = true;
  loginError.value = '';
  try {
    const session = registering.value
      ? await api<SessionUser>('/api/register', { method:'POST', body:{...loginForm, name:loginForm.username, challengeId:question.value.id, answer:answer.value} })
      : await api<SessionUser>('/api/login', { method: 'POST', body: { ...loginForm, entry: 'user' } });
    if (session.role !== 'user') {
      await api('/api/logout', { method: 'POST', body: { entry: 'user' } }).catch(() => undefined);
      throw new Error('当前账号不是用户账号');
    }
    user.value = session;
    void loadUserIdentity();
    Object.assign(loginForm, { username: '', password: '' });
    registering.value = false;
  } catch (e) {
    loginError.value = registering.value && e instanceof Error ? e.message : '登录失败';
    if (registering.value) await challenge();
  } finally {
    loggingIn.value = false;
  }
}

async function logout() {
  await api('/api/logout', { method: 'POST', body: { entry: 'user' } }).catch(() => undefined);
  user.value = null;
  userIdentity.value = null;
}

function applyBrowserBranding(settings: Branding) { applyBranding(settings, fallbackBrandName); }

function handleSessionExpired() {
  if (!user.value) return;
  user.value = null;
  userIdentity.value = null;
  loginError.value = '登录已失效';
}

function pushNotice(payload: NotifyPayload) {
  const id = ++noticeId;
  notices.value = [...notices.value, { id, ...payload }].slice(-3);
  window.setTimeout(() => closeNotice(id), payload.type === 'error' ? 5200 : 3600);
}

function closeNotice(id: number) {
  notices.value = notices.value.filter((notice) => notice.id !== id);
}

function reloadPage() {
  window.location.reload();
}

onMounted(() => {
  stopNotify = onNotify(pushNotice);
  stopSessionExpired = onSessionExpired(handleSessionExpired);
  void loadBranding();
  void loadMe();
});

onUnmounted(() => {
  stopNotify?.();
  stopSessionExpired?.();
});

</script>

<template>
  <div class="toast-stack" aria-live="polite">
    <div v-for="notice in notices" :key="notice.id" class="toast-card" :class="notice.type">
      <div><strong>{{ notice.title }}</strong><p>{{ notice.message }}</p></div>
      <button type="button" @click="closeNotice(notice.id)">关闭</button>
    </div>
  </div>
  <div v-if="checking" class="boot-screen"><span class="loading-spinner"></span>正在打开个人服务中心</div>
  <LoginScreen v-else-if="!user" entry="user" :brand="branding" v-model:username="loginForm.username" v-model:password="loginForm.password" :busy="loggingIn" :error="loginError" @submit="login" :registering="registering">
    <template #challenge>
      <div v-if="registering">
        <label class="auth-label" for="answer">验证题 {{ question.question }}</label>
        <div class="auth-input"><input id="answer" v-model="answer" inputmode="numeric" placeholder="输入计算结果" required /><button class="auth-alt" type="button" :disabled="loggingIn" @click="challenge">换一题</button></div>
      </div>
    </template>
    <template #switch><button class="auth-alt" type="button" :disabled="loggingIn" @click="switchMode">{{ registering ? '已有账户？返回登录' : '没有账户？立即注册' }}</button></template>
  </LoginScreen>
  <div v-else class="user-portal">
    <a href="#workspace-content" class="skip-link">跳到页面内容</a>
    <aside class="portal-sidebar"><router-link to="/" class="portal-brand"><BrandMark :src="branding.logoDataUrl" :name="branding.brandName" /><span><strong>{{ branding.brandName }}</strong><small>个人服务中心</small></span></router-link><div class="portal-nav-label">我的工作区</div><nav class="portal-nav" aria-label="主导航"><router-link v-for="item in nav" :key="item.to" :to="item.to" @mouseenter="preloadRoute(item.to)" @focus="preloadRoute(item.to)"><component :is="item.icon" :size="20" /><span>{{ item.label }}</span><ChevronRight :size="14" class="nav-arrow" /></router-link></nav><div class="portal-sidebar-account"><span class="user-avatar" :style="userAvatarStyle(displayName)">{{ currentUserInitial }}</span><span><strong>{{ displayName }}</strong><small>@{{ displayLoginUsername }}</small></span><button class="icon-button" title="退出登录" aria-label="退出登录" @click="logout"><LogOut :size="17" /></button></div></aside>
    <div class="portal-workspace"><header class="portal-header"><div class="portal-mobile-brand"><BrandMark :src="branding.logoDataUrl" :name="branding.brandName" /><strong>{{ branding.brandName }}</strong></div><div class="portal-location"><span>个人中心</span><ChevronRight :size="14" /><strong>{{ currentPageTitle }}</strong></div><div class="portal-account"><ThemeToggle /><router-link to="/profile" class="account-entry" aria-label="账户设置"><span class="user-avatar" :style="userAvatarStyle(displayName)">{{ currentUserInitial }}</span><span>{{ displayName }}</span></router-link><button class="icon-button mobile-logout" aria-label="退出登录" @click="logout"><LogOut :size="17" /></button></div></header>
    <main id="workspace-content" class="user-main route-stage" :aria-label="currentPageTitle"><div class="route-progress" :class="{ active: routeLoading }" aria-hidden="true"><span></span></div><div v-if="routeLoadError" class="route-load-error" role="alert"><CircleAlert :size="20" /><div><strong>页面加载失败</strong><span>{{ routeLoadError }}</span></div><button type="button" @click="reloadPage">刷新重试</button></div><router-view v-else v-slot="{ Component }"><Suspense><component :is="Component" :key="route.path" /><template #fallback><div class="route-loading-panel"><span class="loading-spinner"></span><strong>正在加载页面</strong></div></template></Suspense></router-view></main>
    <footer class="portal-footer"><span>{{ branding.brandName }} · 个人服务中心</span><span>v{{ appVersion }}</span></footer></div>
  </div>
</template>

<style scoped>
.auth-alt { font: inherit; font-weight: 600; color: var(--primary-strong); background: none; border: none; white-space: nowrap; cursor: pointer; }
</style>
