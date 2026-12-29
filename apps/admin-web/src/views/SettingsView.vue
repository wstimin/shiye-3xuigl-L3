<script setup lang="ts">
import { computed, onMounted, reactive, ref, type Component } from 'vue';
import 'element-plus/es/components/alert/style/css';
import 'element-plus/es/components/button/style/css';
import 'element-plus/es/components/form/style/css';
import 'element-plus/es/components/form-item/style/css';
import 'element-plus/es/components/input/style/css';
import { ElAlert, ElButton, ElForm, ElFormItem, ElInput, ElMessage, ElMessageBox } from 'element-plus';
import {
  AlertTriangle,
  Copy,
  ExternalLink,
  KeyRound,
  Link2,
  LockKeyhole,
  Palette,
  RefreshCw,
  Route,
  Save,
  ShieldCheck,
  Upload,
  X
} from 'lucide-vue-next';
import BrandMark from '../../../web-shared/BrandMark.vue';
import { readableError } from '@shiye/shared';
import { api } from '../api';
import { notifyError } from '../notify';

import { publishBranding, defaultBrand, type Branding as BrandSettings } from '../../../web-shared/branding';
const layouts = [{ key: 'adminLayout', label: '管理后台' }, { key: 'userLayout', label: '用户中心' }] as const;
const choices = [{ value: 'cloud', label: '蓝色云端' }, { value: 'amber', label: '琥珀运营' }] as const;
type BusinessSettings = { cardPurchaseUrl: string };
type RuntimeSettings = { adminPath: string; activeAdminPath: string; restartRequired: boolean };
type AdminSettings = { brand: BrandSettings; business: BusinessSettings; runtime: RuntimeSettings };
type SettingsUpdatePayload = {
  brand?: BrandSettings;
  business?: BusinessSettings;
  runtime?: Pick<RuntimeSettings, 'adminPath'>;
};
type SettingsModuleId = 'brand' | 'business' | 'runtime' | 'security';
type SettingsModule = {
  id: SettingsModuleId;
  title: string;
  description: string;
  tone: 'indigo' | 'emerald' | 'cyan' | 'rose';
  icon: Component;
};

const defaultRuntime: RuntimeSettings = { adminPath: '/admin', activeAdminPath: '/admin', restartRequired: false };
const settingsModules: SettingsModule[] = [
  { id: 'brand', title: '品牌与外观', description: '界面风格、品牌名称与头像', tone: 'indigo', icon: Palette },
  { id: 'business', title: '业务入口', description: '用户端卡密购买地址', tone: 'emerald', icon: Link2 },
  { id: 'runtime', title: '访问与运行', description: '管理后台访问路径', tone: 'cyan', icon: Route },
  { id: 'security', title: '账号安全', description: '管理员登录密码', tone: 'rose', icon: LockKeyhole }
];

const activeModuleId = ref<SettingsModuleId>('brand');
const loading = ref(false);
const savingBrand = ref(false);
const savingBusiness = ref(false);
const savingRuntime = ref(false);
const changingPassword = ref(false);
const error = ref('');
const brandForm = reactive<BrandSettings>({ ...defaultBrand });
const businessForm = reactive<BusinessSettings>({ cardPurchaseUrl: '' });
const runtimeForm = reactive<RuntimeSettings>({ ...defaultRuntime });
const passwordForm = reactive({ currentPassword: '', newPassword: '' });
const savedBrand = ref<BrandSettings>({ ...brandForm });
const savedBusiness = ref<BusinessSettings>({ ...businessForm });
const savedRuntime = ref<RuntimeSettings>({ ...runtimeForm });

const activeModule = computed(() => settingsModules.find((item) => item.id === activeModuleId.value) ?? settingsModules[0]!);
const brandDirty = computed(() => brandForm.brandName !== savedBrand.value.brandName || brandForm.logoDataUrl !== savedBrand.value.logoDataUrl || layouts.some(({ key }) => brandForm[key] !== savedBrand.value[key]));
const businessDirty = computed(() => businessForm.cardPurchaseUrl !== savedBusiness.value.cardPurchaseUrl);
const runtimeDirty = computed(() => runtimeForm.adminPath !== savedRuntime.value.adminPath);
const securityDirty = computed(() => Boolean(passwordForm.currentPassword || passwordForm.newPassword));
const changedModuleCount = computed(() => settingsModules.filter((item) => moduleChanged(item.id)).length);
const businessUrlValid = computed(() => !businessForm.cardPurchaseUrl.trim() || isValidUrl(businessForm.cardPurchaseUrl));
const runtimePathPreview = computed(() => normalizeAdminPathPreview(runtimeForm.adminPath));
const runtimePathError = computed(() => validateAdminPath(runtimeForm.adminPath));
const currentAdminUrl = computed(() => `${window.location.origin}${runtimeForm.activeAdminPath}`);
const proposedAdminUrl = computed(() => `${window.location.origin}${runtimePathPreview.value}`);
const passwordStrength = computed(() => {
  const value = passwordForm.newPassword;
  if (!value) return { score: 0, label: '尚未输入', tone: 'neutral' };
  let score = value.length >= 8 ? 1 : 0;
  if (value.length >= 12) score += 1;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score += 1;
  if (/\d/.test(value)) score += 1;
  if (/[^A-Za-z0-9]/.test(value)) score += 1;
  if (score <= 1) return { score: 1, label: '较弱', tone: 'danger' };
  if (score <= 3) return { score: 2, label: '一般', tone: 'warning' };
  return { score: 3, label: '较强', tone: 'success' };
});

async function loadSettings() {
  loading.value = true;
  error.value = '';
  try {
    applySettings(await fetchSettings());
    return true;
  } catch (err) {
    error.value = readableError(err, '加载系统配置失败');
    return false;
  } finally {
    loading.value = false;
  }
}

function fetchSettings() {
  return api<AdminSettings>('/api/admin/settings', { cache: 'no-store' });
}

function applySettings(settings: AdminSettings) {
  const brand = settings.brand || { ...defaultBrand };
  const business = settings.business || { cardPurchaseUrl: '' };
  const runtime = settings.runtime || defaultRuntime;
  Object.assign(brandForm, brand);
  Object.assign(businessForm, business);
  Object.assign(runtimeForm, runtime);
  savedBrand.value = { ...brand };
  savedBusiness.value = { ...business };
  savedRuntime.value = { ...runtime };
}

async function refreshSettings() {
  if (changedModuleCount.value) {
    try {
      await ElMessageBox.confirm('刷新会放弃当前尚未保存的修改，是否继续？', '刷新系统配置', {
        type: 'warning',
        confirmButtonText: '继续刷新',
        cancelButtonText: '取消',
        customClass: 'operations-message-box'
      });
    } catch {
      return;
    }
  }
  if (await loadSettings()) ElMessage.success('系统配置已刷新');
}

async function updateSettings(payload: SettingsUpdatePayload) {
  await api<AdminSettings>('/api/admin/settings', { method: 'PUT', body: payload });
  const settings = await fetchSettings();
  assertSettingsMatch(payload, settings);
  return settings;
}

function assertSettingsMatch(payload: SettingsUpdatePayload, settings: AdminSettings) {
  if (payload.brand && (settings.brand?.brandName !== payload.brand.brandName || settings.brand?.logoDataUrl !== payload.brand.logoDataUrl || layouts.some(({ key }) => settings.brand[key] !== payload.brand?.[key]))) {
    throw new Error('品牌设置未保存');
  }
  if (payload.business && settings.business?.cardPurchaseUrl !== payload.business.cardPurchaseUrl) {
    throw new Error('业务设置未保存');
  }
  if (payload.runtime && settings.runtime?.adminPath !== normalizeAdminPathPreview(payload.runtime.adminPath)) {
    throw new Error('管理路径未保存');
  }
}

async function saveBrand() {
  if (!brandForm.brandName.trim()) return;
  savingBrand.value = true;
  error.value = '';
  try {
    const settings = await updateSettings({ brand: { ...brandForm } });
    Object.assign(brandForm, settings.brand);
    savedBrand.value = { ...settings.brand };
    publishBranding(settings.brand);
    ElMessage.success('品牌与外观设置已保存');
  } catch (err) {
    showError(err, '保存品牌与外观失败');
  } finally {
    savingBrand.value = false;
  }
}

async function saveBusiness() {
  if (!businessUrlValid.value) {
    ElMessage.warning('请输入完整有效的购买地址');
    return;
  }
  savingBusiness.value = true;
  error.value = '';
  try {
    const settings = await updateSettings({ business: { ...businessForm } });
    Object.assign(businessForm, settings.business);
    savedBusiness.value = { ...settings.business };
    ElMessage.success('业务入口设置已保存');
  } catch (err) {
    showError(err, '保存业务入口失败');
  } finally {
    savingBusiness.value = false;
  }
}

async function saveRuntime() {
  if (runtimePathError.value) {
    ElMessage.warning(runtimePathError.value);
    return;
  }
  const nextPath = runtimePathPreview.value;
  if (nextPath !== runtimeForm.activeAdminPath) {
    try {
      await ElMessageBox.confirm(
        `管理后台地址将从 ${runtimeForm.activeAdminPath} 变更为 ${nextPath}。保存后页面会自动跳转到新地址，请确认已记录。`,
        '确认修改管理路径',
        {
          type: 'warning',
          confirmButtonText: '保存并跳转',
          cancelButtonText: '取消',
          customClass: 'operations-message-box'
        }
      );
    } catch {
      return;
    }
  }

  savingRuntime.value = true;
  error.value = '';
  const previousAdminPath = runtimeForm.activeAdminPath;
  try {
    const settings = await updateSettings({ runtime: { adminPath: runtimeForm.adminPath } });
    const runtime = settings.runtime || defaultRuntime;
    Object.assign(runtimeForm, runtime);
    savedRuntime.value = { ...runtime };
    ElMessage.success('管理路径已保存并生效');
    if (runtime.activeAdminPath !== previousAdminPath) {
      window.setTimeout(() => {
        window.location.assign(`${window.location.origin}${runtime.activeAdminPath}/settings`);
      }, 500);
    }
  } catch (err) {
    showError(err, '保存管理路径失败');
  } finally {
    savingRuntime.value = false;
  }
}

async function changePassword() {
  if (!passwordForm.currentPassword || passwordForm.newPassword.length < 8) return;
  changingPassword.value = true;
  error.value = '';
  try {
    await api('/api/change-password', { method: 'POST', body: { ...passwordForm, entry: 'admin' } });
    Object.assign(passwordForm, { currentPassword: '', newPassword: '' });
    ElMessage.success('密码已修改，正在返回登录页');
    window.setTimeout(() => window.location.reload(), 700);
  } catch (err) {
    showError(err, '修改管理员密码失败');
  } finally {
    changingPassword.value = false;
  }
}

async function onLogoSelected(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    notifyError('请选择图片文件');
    return;
  }
  if (file.size > 3 * 1024 * 1024) {
    notifyError('Logo 图片不能超过 3MB');
    return;
  }
  try {
    brandForm.logoDataUrl = await imageToDataUrl(file, 256);
  } catch (caught) {
    notifyError(caught, '图片读取失败');
  }
}

function resetActiveModule() {
  if (activeModuleId.value === 'brand') Object.assign(brandForm, savedBrand.value);
  if (activeModuleId.value === 'business') Object.assign(businessForm, savedBusiness.value);
  if (activeModuleId.value === 'runtime') Object.assign(runtimeForm, savedRuntime.value);
  if (activeModuleId.value === 'security') Object.assign(passwordForm, { currentPassword: '', newPassword: '' });
}

function moduleChanged(id: SettingsModuleId) {
  if (id === 'brand') return brandDirty.value;
  if (id === 'business') return businessDirty.value;
  if (id === 'runtime') return runtimeDirty.value;
  return securityDirty.value;
}

function moduleStatus(id: SettingsModuleId) {
  if (moduleChanged(id)) return { label: '未保存', tone: 'warning' };
  if (id === 'brand') return { label: brandForm.logoDataUrl ? '已配置' : '名称已配置', tone: 'success' };
  if (id === 'business') return { label: businessForm.cardPurchaseUrl ? '已配置' : '未配置', tone: businessForm.cardPurchaseUrl ? 'success' : 'neutral' };
  if (id === 'runtime') return { label: '已生效', tone: 'success' };
  return { label: '受保护', tone: 'success' };
}

async function copyText(value: string, message = '地址已复制') {
  if (!value) return;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value);
    } else {
      const textarea = document.createElement('textarea');
      textarea.value = value;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
    }
    ElMessage.success(message);
  } catch (caught) {
    notifyError(caught, '复制失败，请手动复制');
  }
}

function openUrl(value: string) {
  if (!isValidUrl(value)) return;
  window.open(value, '_blank', 'noopener,noreferrer');
}

function isValidUrl(value: string) {
  try {
    return Boolean(new URL(value.trim()));
  } catch {
    return false;
  }
}

function normalizeAdminPathPreview(value: string) {
  const trimmed = String(value || '/admin').trim().replace(/\/+$/, '') || '/admin';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

function validateAdminPath(value: string) {
  const path = normalizeAdminPathPreview(value);
  if (path === '/' || /^\/api(?:\/|$)/i.test(path)) return '管理路径不能为 / 或 /api';
  if (!/^\/[A-Za-z0-9._~/-]+$/.test(path)) return '管理路径只能包含字母、数字、横线、下划线、点和斜杠';
  if (path.includes('//')) return '管理路径不能包含连续斜杠';
  return '';
}

function showError(err: unknown, fallback: string) {
  notifyError(err, fallback);
}

function imageToDataUrl(file: File, maxSize: number) {
  return new Promise<string>((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('浏览器不支持图片处理'));
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/png'));
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Logo 图片读取失败'));
    };
    image.src = url;
  });
}

onMounted(loadSettings);
</script>

<template>
  <div class="operations-page settings-page settings-console-page">
    <div class="page-head operations-page-header">
      <div class="page-head-main">
        <h1 class="page-title">系统配置中心</h1>
        <p>统一管理面板品牌、业务入口、后台访问路径和管理员账号安全。</p>
      </div>
      <div class="page-actions">
        <span v-if="changedModuleCount" class="settings-unsaved-summary"><i></i>{{ changedModuleCount }} 个模块待保存</span>
        <el-button :loading="loading" @click="refreshSettings"><RefreshCw :size="15" />刷新配置</el-button>
      </div>
    </div>

    <el-alert v-if="error" class="page-alert" :title="error" type="error" show-icon closable @close="error = ''" />

    <div class="settings-console-layout">
      <aside class="panel settings-console-navigation">
        <nav aria-label="系统设置模块">
          <button
            v-for="item in settingsModules"
            :key="item.id"
            type="button"
            class="settings-navigation-item"
            :class="[{ active: activeModuleId === item.id }, `tone-${item.tone}`]"
            @click="activeModuleId = item.id"
          >
            <span class="settings-navigation-icon"><component :is="item.icon" :size="18" /></span>
            <span class="settings-navigation-copy"><strong>{{ item.title }}</strong><small>{{ item.description }}</small></span>
            <span class="settings-navigation-state" :class="moduleStatus(item.id).tone">{{ moduleStatus(item.id).label }}</span>
          </button>
        </nav>
        <div class="settings-navigation-footer">
          <ShieldCheck :size="16" />
          <span>仅管理员可修改设置</span>
        </div>
      </aside>

      <main class="panel settings-console-workspace" v-loading="loading">
        <header class="settings-workspace-head" :class="`tone-${activeModule.tone}`">
          <div class="settings-workspace-title">
            <span><component :is="activeModule.icon" :size="21" /></span>
            <div><strong>{{ activeModule.title }}</strong><small>{{ activeModule.description }}</small></div>
          </div>
          <div class="settings-workspace-meta">
            <span class="settings-state-badge">{{ moduleStatus(activeModule.id).label }}</span>
          </div>
        </header>

        <section v-if="activeModuleId === 'brand'" class="settings-workspace-body settings-brand-workspace">
          <div class="settings-form-section">
            <div class="settings-section-heading"><span>可分别选择两端的布局。各账号的亮暗偏好保持不变。</span></div>
            <el-form :model="brandForm" label-position="top">
              <fieldset v-for="item in layouts" :key="item.key" class="layout-picker">
                <legend>{{ item.label }}与登录页</legend>
                <label v-for="choice in choices" :key="choice.value" :class="choice.value">
                  <input v-model="brandForm[item.key]" :name="item.key" type="radio" :value="choice.value" />
                  <i></i>{{ choice.label }}
                </label>
              </fieldset>
              <el-form-item label="品牌名称" required>
                <el-input v-model="brandForm.brandName" maxlength="80" show-word-limit placeholder="例如：十夜服务中心" />
              </el-form-item>
              <el-form-item label="品牌头像">
                <div class="settings-logo-uploader">
                  <div class="settings-logo-preview"><BrandMark :src="brandForm.logoDataUrl" :name="brandForm.brandName" /></div>
                  <div class="settings-logo-actions">
                    <label class="settings-file-button">
                      <Upload :size="16" />
                      <span>上传品牌头像</span>
                      <input type="file" accept="image/*" @change="onLogoSelected" />
                    </label>
                    <el-button v-if="brandForm.logoDataUrl" @click="brandForm.logoDataUrl = ''"><X :size="15" />清除图片</el-button>
                    <small>支持常见图片格式，最大 3MB，自动缩放至 256px。</small>
                  </div>
                </div>
              </el-form-item>
            </el-form>
          </div>

          <div class="settings-brand-preview-card">
            <span class="settings-preview-label">品牌预览</span>
            <BrandMark :src="brandForm.logoDataUrl" :name="brandForm.brandName" />
            <strong>{{ brandForm.brandName.trim() || '未命名系统' }}</strong>
            <div v-for="item in layouts" :key="item.key" class="preview-layout">
              {{ item.label }} <strong>{{ choices.find(c => c.value === brandForm[item.key])?.label }}</strong>
            </div>
          </div>
        </section>

        <section v-else-if="activeModuleId === 'business'" class="settings-workspace-body">
          <div class="settings-form-section settings-form-section-wide">
            <div class="settings-section-heading">
              <div><strong>卡密购买入口</strong><span>该地址将用于用户端购买卡密，留空时用户端不会显示购买入口。</span></div>
              <span class="settings-config-state" :class="businessForm.cardPurchaseUrl ? 'success' : 'neutral'">{{ businessForm.cardPurchaseUrl ? '已配置' : '未配置' }}</span>
            </div>
            <el-form :model="businessForm" label-position="top">
              <el-form-item label="购买页面地址" :error="businessUrlValid ? '' : '请输入完整有效的 URL'">
                <el-input v-model="businessForm.cardPurchaseUrl" type="url" placeholder="https://example.com/buy">
                  <template #prefix><Link2 :size="15" /></template>
                </el-input>
              </el-form-item>
            </el-form>
            <div class="settings-url-preview" :class="{ empty: !businessForm.cardPurchaseUrl }">
              <span><Link2 :size="16" /></span>
              <div><small>当前业务入口</small><strong :title="businessForm.cardPurchaseUrl">{{ businessForm.cardPurchaseUrl || '尚未配置购买地址' }}</strong></div>
              <button v-if="businessForm.cardPurchaseUrl" type="button" title="复制购买地址" @click="copyText(businessForm.cardPurchaseUrl, '购买地址已复制')"><Copy :size="15" /></button>
              <button v-if="businessForm.cardPurchaseUrl && businessUrlValid" type="button" title="打开购买页面" @click="openUrl(businessForm.cardPurchaseUrl)"><ExternalLink :size="15" /></button>
            </div>
          </div>
        </section>

        <section v-else-if="activeModuleId === 'runtime'" class="settings-workspace-body">
          <div class="settings-form-section settings-form-section-wide">
            <div class="settings-section-heading">
              <div><strong>后台访问路径</strong><span>用于隔离管理端入口，修改后新路径会立即生效。</span></div>
              <span class="settings-config-state success">运行中</span>
            </div>
            <div class="settings-runtime-current">
              <span><Route :size="18" /></span>
              <div><small>当前管理地址</small><strong>{{ currentAdminUrl }}</strong></div>
              <button type="button" title="复制当前管理地址" @click="copyText(currentAdminUrl, '管理地址已复制')"><Copy :size="15" /></button>
            </div>
            <el-form :model="runtimeForm" label-position="top">
              <el-form-item label="管理路径" :error="runtimePathError">
                <el-input v-model="runtimeForm.adminPath" maxlength="80" placeholder="/admin">
                  <template #prefix><Route :size="15" /></template>
                </el-input>
              </el-form-item>
            </el-form>
            <div class="settings-runtime-notice" :class="{ changed: runtimePathPreview !== runtimeForm.activeAdminPath }">
              <AlertTriangle :size="17" />
              <div>
                <strong>{{ runtimePathPreview !== runtimeForm.activeAdminPath ? '保存后访问地址将发生变化' : '管理路径与当前生效地址一致' }}</strong>
                <span>{{ runtimePathPreview !== runtimeForm.activeAdminPath ? `新地址：${proposedAdminUrl}` : '请妥善保管后台地址，并避免使用容易猜测的路径。' }}</span>
              </div>
            </div>
          </div>
        </section>

        <section v-else class="settings-workspace-body settings-security-workspace">
          <div class="settings-security-summary">
            <span><ShieldCheck :size="22" /></span>
            <div><strong>管理员账号保护</strong><small>密码修改成功后当前登录状态会失效，需要使用新密码重新登录。</small></div>
          </div>
          <div class="settings-form-section settings-form-section-wide">
            <div class="settings-section-heading"><div><strong>修改登录密码</strong><span>新密码最少 8 位，建议同时包含大小写字母、数字和符号。</span></div></div>
            <el-form :model="passwordForm" label-position="top" autocomplete="off">
              <div class="settings-password-grid">
                <el-form-item label="当前密码" required>
                  <el-input v-model="passwordForm.currentPassword" name="shiye-current-passcode" type="password" show-password autocomplete="current-password" maxlength="256"><template #prefix><LockKeyhole :size="15" /></template></el-input>
                </el-form-item>
                <el-form-item label="新密码" required>
                  <el-input v-model="passwordForm.newPassword" name="shiye-next-passcode" type="password" show-password autocomplete="new-password" minlength="8" maxlength="256"><template #prefix><KeyRound :size="15" /></template></el-input>
                </el-form-item>
              </div>
            </el-form>
            <div class="settings-password-strength" :class="passwordStrength.tone">
              <span>密码强度</span>
              <div><i v-for="index in 3" :key="index" :class="{ active: index <= passwordStrength.score }"></i></div>
              <strong>{{ passwordStrength.label }}</strong>
            </div>
          </div>
        </section>

        <footer class="settings-workspace-footer">
          <span>{{ moduleChanged(activeModule.id) ? '当前模块有尚未保存的修改' : '当前模块配置已同步' }}</span>
          <div>
            <el-button :disabled="!moduleChanged(activeModule.id)" @click="resetActiveModule">撤销修改</el-button>
            <el-button v-if="activeModuleId === 'brand'" type="primary" :loading="savingBrand" :disabled="!brandDirty || !brandForm.brandName.trim()" @click="saveBrand"><Save :size="15" />保存品牌与外观</el-button>
            <el-button v-else-if="activeModuleId === 'business'" type="primary" :loading="savingBusiness" :disabled="!businessDirty || !businessUrlValid" @click="saveBusiness"><Save :size="15" />保存业务入口</el-button>
            <el-button v-else-if="activeModuleId === 'runtime'" type="primary" :loading="savingRuntime" :disabled="!runtimeDirty || Boolean(runtimePathError)" @click="saveRuntime"><Save :size="15" />保存管理路径</el-button>
            <el-button v-else type="primary" :loading="changingPassword" :disabled="!passwordForm.currentPassword || passwordForm.newPassword.length < 8" @click="changePassword"><KeyRound :size="15" />修改密码</el-button>
          </div>
        </footer>
      </main>
    </div>
  </div>
</template>

<style scoped>
.preview-layout { display:flex; justify-content:space-between; gap:10px; color:var(--muted); font-size:13px }
.preview-layout strong { color:var(--text) }
.layout-picker { display:flex; flex-wrap:wrap; gap:10px; min-width:0; padding:0; margin:0 0 18px; border:0 }
.layout-picker legend { margin-bottom:8px; font-size:14px }
.layout-picker label { display:flex; align-items:center; gap:8px; border:1px solid var(--border-strong); padding:10px; border-radius:8px; cursor:pointer }
.layout-picker label:has(:checked) { border-color:var(--primary-strong); background:var(--primary-soft) }
.layout-picker input { accent-color:var(--primary-strong); margin:0 }
.layout-picker i { width:14px; height:14px; border-radius:4px; background:#2359ef }
.layout-picker .amber i { background:#ffca42 }
</style>
