import { ref, type Component } from 'vue';
import { createRouter, createWebHistory } from 'vue-router';
import { cancelPendingReadRequests } from './api';

const viewLoaders: Record<string, () => Promise<{ default: Component }>> = {
  '/': () => import('./views/OperationsView.vue'),
  '/orders': () => import('./views/OperationsView.vue'),
  '/services': () => import('./views/OperationsView.vue'),
  '/sales': () => import('./views/SalesView.vue'),
  '/reports': () => import('./views/DashboardView.vue'),
  '/customers': () => import('./views/CustomersView.vue'),
  '/panels': () => import('./views/PanelServersView.vue'),
  '/panel-resources': () => import('./views/PanelResourcesView.vue'),
  '/nodes': () => import('./views/NodesView.vue'),
  '/network-config': () => import('./views/NetworkConfigView.vue'),
  '/sync-logs': () => import('./views/SyncLogsView.vue'),
  '/diagnostics': () => import('./views/DiagnosticsView.vue'),
  '/finance': () => import('./views/FinanceView.vue'),
  '/cards': () => import('./views/CardsView.vue'),
  '/payments': () => import('./views/PaymentsView.vue'),
  '/settings': () => import('./views/SettingsView.vue'),
  '/maintenance': () => import('./views/MaintenanceView.vue')
};

export const routeLoading = ref(false);
export const routeLoadError = ref('');

export const router = createRouter({
  history: createWebHistory(adminBasePath()),
  scrollBehavior: () => ({ top: 0 }),
  routes: [
    { path: '/socks-nodes', redirect: '/network-config?tab=library' },
    { path: '/xui-servers', redirect: to => ({ path: '/panels', query: { ...to.query, provider: 'xui' } }) },
    { path: '/sui-servers', redirect: to => ({ path: to.query.serverId ? '/panel-resources' : '/panels', query: { ...to.query, provider: 'sui' } }) },
    { path: '/xui-native', redirect: to => ({ path: '/panel-resources', query: { ...to.query, provider: 'xui' } }) },
    ...Object.entries(viewLoaders).map(([path, component]) => ({ path, component }))
  ]
});

router.beforeEach((_to, from) => {
  if (from.matched.length) cancelPendingReadRequests();
  routeLoading.value = true;
  routeLoadError.value = '';
  return true;
});

router.afterEach(() => {
  routeLoading.value = false;
});

router.onError((error) => {
  routeLoading.value = false;
  routeLoadError.value = '页面加载失败，请刷新重试';
  console.error('Admin route loading failed', error);
});

export function preloadRoute(path: string) {
  void viewLoaders[path]?.().catch(() => undefined);
}

function adminBasePath() {
  const runtimeBase = (window as Window & { __SHIYE_ADMIN_BASE__?: string }).__SHIYE_ADMIN_BASE__;
  if (runtimeBase) return runtimeBase;
  return import.meta.env.BASE_URL === './' ? '/' : import.meta.env.BASE_URL || '/admin/';
}
