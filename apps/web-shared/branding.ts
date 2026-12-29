import { onMounted, onUnmounted, reactive } from 'vue';
import type { ApiOptions } from './api-client';
import type { Layout } from '@shiye/shared';

export type Branding = { brandName: string; logoDataUrl: string; adminLayout: Layout; userLayout: Layout };
export const defaultBrand: Branding = { brandName: '十夜服务中心', logoDataUrl: '', adminLayout: 'amber', userLayout: 'cloud' };
export const emblem = 'M6 23C13 20 19 14 21 6L26 8C23 18 16 25 8 28ZM11 31C20 28 27 21 29 13L34 15C30 26 23 32 14 35ZM30 4L31.5 7.5L35 9L31.5 10.5L30 14L28.5 10.5L25 9L28.5 7.5Z';

const revisionKey = 'shiye:branding-revision';
const updatedEvent = 'shiye:branding-updated';

export function publishBranding(brand: Branding) {
  window.dispatchEvent(new CustomEvent(updatedEvent, { detail: brand }));
  try { localStorage.setItem(revisionKey, String(Date.now())); } catch { /* Storage is optional. */ }
}

export function useBranding(api: <T>(path: string, options?: ApiOptions) => Promise<T>) {
  const branding = reactive({ ...defaultBrand });
  let generation = 0;
  function apply(settings: Branding) {
    Object.assign(branding, defaultBrand, settings);
    applyBranding(branding);
  }
  async function refresh() {
    const id = ++generation;
    try {
      const payload = await api<{ settings: Branding }>('/api/public/branding', { cache: 'no-store' });
      if (generation === id) apply(payload.settings);
    } catch {
      if (generation === id) applyBranding(branding);
    }
  }
  function updated(event: Event) {
    ++generation;
    apply((event as CustomEvent<Branding>).detail);
  }
  function sync(event: StorageEvent) {
    if (event.key === revisionKey) void refresh();
  }
  onMounted(() => {
    window.addEventListener(updatedEvent, updated);
    window.addEventListener('storage', sync);
    void refresh();
  });
  onUnmounted(() => {
    window.removeEventListener(updatedEvent, updated);
    window.removeEventListener('storage', sync);
  });
  return branding;
}

function applyBranding(settings: Branding) {
  const root = document.documentElement;
  const layout = root.dataset.themeEntry === 'admin' ? settings.adminLayout : settings.userLayout;
  root.dataset.layout = layout;
  const cloud = layout === 'cloud';
  const mark = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect rx="11" width="40" height="40" fill="' + (cloud ? '#2359ef' : '#ffcc46') + '"/><path fill="' + (cloud ? 'white' : '#211d15') + '" d="' + emblem + '"/></svg>';
  document.title = settings.brandName || defaultBrand.brandName;
  let icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!icon) { icon = document.createElement('link'); icon.rel = 'icon'; document.head.appendChild(icon); }
  icon.type = settings.logoDataUrl ? '' : 'image/svg+xml';
  icon.href = settings.logoDataUrl || `data:image/svg+xml,${encodeURIComponent(mark)}`;
}
