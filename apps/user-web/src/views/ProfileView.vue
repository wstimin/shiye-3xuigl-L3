<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { KeyRound, ShieldCheck } from 'lucide-vue-next';
import { readableError } from '@shiye/shared';
import { api } from '../api';
import { userAvatarStyle, userInitial } from '../avatar';
const emit = defineEmits<{ 'credentials-changed': [username: string] }>();

type UserDashboard = {
  customer: {
    name: string;
    loginUsername: string;
    email?: string | null;
    phone?: string | null;
    status: string;
    createdAt?: string | null;
  };
};

const loading = ref(false);
const changing = ref(false);
const error = ref('');
const dashboard = ref<UserDashboard | null>(null);
const form = reactive({ username: '', currentPassword: '', newPassword: '', repeat: '' });
const displayName = computed(() => dashboard.value?.customer.name || dashboard.value?.customer.loginUsername || '用户');
const avatarText = computed(() => userInitial(displayName.value));

async function loadProfile() {
  loading.value = true;
  error.value = '';
  try {
    dashboard.value = await api<UserDashboard>('/api/user/me');
    form.username = dashboard.value.customer.loginUsername;
  } catch (caught) {
    error.value = readableError(caught, '加载失败');
  } finally {
    loading.value = false;
  }
}

const rename = computed(() => form.username.trim() !== dashboard.value?.customer.loginUsername);
async function saveCredentials() {
  if (changing.value || !dashboard.value) return;
  error.value = '';
  if (form.newPassword && form.newPassword !== form.repeat) {
    error.value = '两次输入的新密码不一致';
    return;
  }
  changing.value = true;
  try {
    const result = await api<{ username: string }>('/api/user/credentials', {
      method: 'POST',
      body: {
        currentPassword: form.currentPassword,
        username: rename.value ? form.username.trim() : undefined,
        newPassword: form.newPassword || undefined
      }
    });
    emit('credentials-changed', result.username);
  } catch (caught) {
    error.value = readableError(caught, '无法保存登录信息');
  } finally {
    changing.value = false;
  }
}

function formatDate(value?: string | null) {
  return value ? new Date(value).toLocaleDateString('zh-CN') : '--';
}

onMounted(loadProfile);
</script>

<template>
  <div class="user-page" :aria-busy="loading">
    <header class="page-heading"><h1>账户设置</h1></header>
    <div v-if="!dashboard && error" class="user-feedback error" role="alert">{{ error }}</div>
    <div v-if="dashboard" class="profile-grid">
      <section class="surface">
        <div class="identity-band">
          <span class="profile-avatar" :style="userAvatarStyle(displayName)">{{ avatarText }}</span>
          <h2>{{ displayName }}</h2>
          <span class="identity-status"><ShieldCheck :size="16" />{{ dashboard.customer.status === 'active' ? '账户正常' : '已停用' }}</span>
        </div>
        <dl class="account-details">
          <div><dt>登录用户名</dt><dd>{{ dashboard.customer.loginUsername }}</dd></div>
          <div><dt>电子邮箱</dt><dd>{{ dashboard.customer.email || '未设置' }}</dd></div>
          <div><dt>联系电话</dt><dd>{{ dashboard.customer.phone || '未设置' }}</dd></div>
          <div><dt>加入时间</dt><dd>{{ formatDate(dashboard.customer.createdAt) }}</dd></div>
        </dl>
      </section>
      <form class="surface" @submit.prevent="saveCredentials">
        <h2>修改登录信息</h2>
        <label>用户名
          <input v-model="form.username" autocomplete="username" name="username" :pattern="rename ? '[A-Za-z0-9_.\\-]{3,64}' : undefined" maxlength="64" required />
          <small>可用 3–64 位字母、数字、点、横线或下划线。</small>
        </label>
        <label>当前密码<input v-model="form.currentPassword" type="password" name="currentPassword" autocomplete="current-password" required /></label>
        <label>新密码<input v-model="form.newPassword" type="password" name="newPassword" autocomplete="new-password" minlength="10" maxlength="72" placeholder="至少 10 位，仅改用户名时留空" /></label>
        <label v-if="form.newPassword">确认新密码<input v-model="form.repeat" type="password" name="repeat" autocomplete="new-password" required /></label>
        <small>保存后所有设备都需重新登录。现有套餐和订阅链接不受影响。</small>
        <div v-if="error" class="user-feedback error" role="alert">{{ error }}</div>
        <button class="button primary" :disabled="changing || !form.currentPassword || (!rename && !form.newPassword)">
          <KeyRound :size="16" />{{ changing ? '正在保存…' : '保存并重新登录' }}
        </button>
      </form>
    </div>
  </div>
</template>
