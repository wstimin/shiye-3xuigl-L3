<script setup lang="ts">
import { computed, ref } from 'vue';
import { ArrowRight, CircleAlert, Eye, EyeOff, KeyRound, LoaderCircle, LockKeyhole, ShieldCheck, UserRound } from 'lucide-vue-next';
import BrandMark from './BrandMark.vue';
import ThemeToggle from './ThemeToggle.vue';
import NetworkArt from './NetworkArt.vue';
import './auth.css';

const props = defineProps<{ entry: 'admin' | 'user'; brand: { brandName: string; logoDataUrl: string }; username: string; password: string; busy: boolean; error: string; registering?: boolean }>();
const emit = defineEmits<{ 'update:username': [value: string]; 'update:password': [value: string]; submit: [] }>();
const visible = ref(false);
const admin = computed(() => props.entry === 'admin');
</script>

<template>
  <section class="auth-shell">
    <header class="auth-header"><div class="auth-brand"><BrandMark :src="brand.logoDataUrl" :name="brand.brandName" /><strong>{{ brand.brandName }}</strong><span>{{ admin ? '管理控制台' : '个人服务中心' }}</span></div><ThemeToggle /></header>
    <main class="auth-stage">
      <section class="auth-card" :aria-label="admin ? '管理员登录' : '用户登录'">
        <div class="auth-story">
          <NetworkArt />
          <h1>{{ admin ? '运营控制台' : '我的服务中心' }}</h1>
          <p>{{ admin ? '管理服务器、套餐与用户服务' : '查看用量、管理套餐、获取订阅' }}</p>
        </div>
        <div class="auth-form-area">
          <form class="auth-form" autocomplete="on" :aria-busy="busy" @submit.prevent="emit('submit')">
            <BrandMark :src="brand.logoDataUrl" :name="brand.brandName" />
            <div class="auth-heading"><h2>{{ admin ? '登录控制台' : registering ? '创建个人账户' : '登录你的账户' }}</h2><p>{{ admin ? '使用管理员账号，继续管理你的工作区。' : registering ? '账号为 3–64 位字母、数字或 . _ -，密码至少 10 位。' : '登录后即可购买套餐、查看用量和获取订阅。' }}</p></div>
            <div v-if="error" class="auth-error" role="alert"><CircleAlert :size="18" /><span>{{ error }}</span></div>
            <div class="auth-fields">
              <label class="auth-label" :for="entry + '-account'">{{ admin ? '管理员账号' : '登录账号' }}</label><div class="auth-input"><UserRound :size="19" /><input :id="entry + '-account'" :value="username" :name="admin ? 'shiye-admin-account' : 'shiye-user-username'" :placeholder="admin ? '请输入管理员账号' : '请输入你的账号'" autocomplete="username" autocapitalize="none" spellcheck="false" :disabled="busy" required @input="emit('update:username', ($event.target as HTMLInputElement).value)" /></div>
              <label class="auth-label auth-password-label" :for="entry + '-password'">登录密码<LockKeyhole :size="14" /></label><div class="auth-input"><KeyRound :size="19" /><input :id="entry + '-password'" :value="password" :name="admin ? 'shiye-admin-passcode' : 'shiye-user-passcode'" :type="visible ? 'text' : 'password'" placeholder="请输入登录密码" :autocomplete="registering ? 'new-password' : 'current-password'" :minlength="registering ? 10 : 1"  :disabled="busy" required @input="emit('update:password', ($event.target as HTMLInputElement).value)" /><button class="auth-reveal" type="button" :aria-label="visible ? '隐藏密码' : '显示密码'" :aria-pressed="visible" @click="visible = !visible"><EyeOff v-if="visible" :size="18" /><Eye v-else :size="18" /></button></div>
            </div>
            <slot name="challenge" />
            <button class="auth-submit" :disabled="busy || !username.trim() || !password"><LoaderCircle v-if="busy" class="auth-spinner" :size="19" /><span>{{ busy ? '正在验证账号…' : admin ? '进入管理控制台' : registering ? '注册并登录' : '进入服务中心' }}</span><ArrowRight v-if="!busy" :size="19" /></button>
            <slot name="switch" /><p v-if="admin" class="auth-assistance"><ShieldCheck :size="16" />仅限授权管理员访问</p>
          </form>
        </div>
      </section>
    </main>
  </section>
</template>
