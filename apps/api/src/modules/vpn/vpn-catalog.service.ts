import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma, type VpnOffer } from '@prisma/client';
import type { vpnOfferSchema, vpnPlanSchema } from '@shiye/shared';
import type { z } from 'zod';
import { DatabaseLockService } from '../../shared/database-lock.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { VpnPanelService } from './vpn-panel.service.js';
import { accumulateMonitor, bytes, monthlyPeriod, object, serverLimit } from './vpn-rules.js';

// Keep the storefront and checkout on the same access rule.
export function visiblePlan(customerId: string): Prisma.VpnPlanWhereInput {
  if (!customerId) throw new BadRequestException('请先登录');
  return {
    enabled: true,
    OR: [
      { visibility: 'all' },
      { visibility: 'include', audience: { some: { id: customerId } } },
      { visibility: 'exclude', audience: { none: { id: customerId } } },
    ],
  };
}

export function availability(offer: VpnOffer, occupied: number) {
  const m = object(offer.monitor);
  if (!offer.published) return '未上架';
  if (occupied >= offer.capacity) return '名额已满';
  if (!m.online || !m.coreOnline || !m.ready || !(Date.parse(m.checkedAt) > Date.now() - 15 * 60000))
    return '服务暂不可用';
  if (Number(offer.monthlyGb) && m.counterError) return '流量待核对';
  return serverLimit(offer).salesBlocked ? '本周期暂停新购' : '';
}
@Injectable()
export class VpnCatalog {
  constructor(
    private db: PrismaService,
    private panel: VpnPanelService,
    private locks: DatabaseLockService,
  ) {}

  async addUnmonitored() {
    const servers = await this.db.xuiServer.findMany({
      where: { enabled: true, vpnOffer: null },
      select: { id: true, name: true },
    });
    if (!servers.length) return [];
    await this.db.vpnOffer.createMany({
      data: servers.map((server) => ({ serverId: server.id, name: server.name, description: '', published: false })),
      skipDuplicates: true,
    });
    return this.db.vpnOffer.findMany({
      where: { serverId: { in: servers.map((s) => s.id) }, monitor: { equals: Prisma.DbNull } },
      select: { id: true },
    });
  }
  async list(scope: 'admin' | 'sales' | { customerId: string }, serverId?: string) {
    const admin = typeof scope === 'string';
    const offers = await this.db.vpnOffer.findMany({
      where: admin ? { serverId } : { published: true, server: { enabled: true } },
      include: {
        plans: {
          where: admin ? {} : visiblePlan(scope.customerId),
          include: {
            audience: scope === 'sales' && { select: { id: true, loginUsername: true, name: true } },
          },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        },
        _count: { select: { services: { where: { holdsSlot: true } } } },
        server: { select: { enabled: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return offers.map((o) => {
      const occupied = o._count.services,
        reason = o.server.enabled ? availability(o, occupied) : '连接已停用';
      if (admin)
        return {
          ...o,
          occupied,
          reason: reason || (o.plans.some((p) => p.enabled) ? '' : '暂无在售规格'),
          ...serverLimit(o),
        };
      return {
        name: o.name,
        id: o.id,
        description: o.description,
        reason: reason === '名额已满' ? '已售罄' : reason,
        graceDays: o.graceDays,
        plans: o.plans.map((p) => ({
          id: p.id,
          name: p.name,
          days: p.days,
          price: Number(p.price),
          renewalPrice: Number(p.renewalPrice),
          totalBytes: Math.round(bytes(p.trafficGb) * Number(p.displayFactor)),
          revision: p.updatedAt,
        })),
      };
    });
  }
  async configure(serverId: string, data: z.infer<typeof vpnOfferSchema>) {
    return this.locks.withLock(this.locks.panelOperationKey(serverId), async () => {
      const offer = await this.db.vpnOffer.upsert({ where: { serverId }, create: { ...data, serverId }, update: data });
      return this.sample(offer.id);
    });
  }
  async plan(serverId: string, data: z.infer<typeof vpnPlanSchema>, id?: string) {
    return this.locks.withLock(this.locks.panelOperationKey(serverId), async () => {
      const offer = await this.db.vpnOffer.findUnique({ where: { serverId } });
      if (!offer) throw new BadRequestException('请先保存销售设置');
      const { customerIds, ...fields } = data;
      const selected = (customerIds ?? []).map(id => ({ id }));
      if (selected.length) {
        const count = await this.db.customer.count({ where: { id: { in: customerIds } } });
        if (count !== selected.length) throw new BadRequestException('所选用户已变更，请刷新后重试');
      }
      // Legacy edits without visibility must not make a private plan public.
      return id
        ? this.db.vpnPlan.update({
            where: { id, offerId: offer.id },
            data: { ...fields, audience: fields.visibility ? { set: selected } : undefined },
          })
        : this.db.vpnPlan.create({
            data: { ...fields, offerId: offer.id, audience: { connect: selected } },
          });
    });
  }
  async sample(id: string) {
    const original = await this.db.vpnOffer.findUniqueOrThrow({ where: { id } });
    return this.locks.withLock(this.locks.panelOperationKey(original.serverId), async () => {
      const offer = await this.db.vpnOffer.findUniqueOrThrow({ where: { id } });
      const prev = object(offer.monitor),
        now = new Date(),
        checkedAt = now.toISOString();
      let monitor: Record<string, any> = {
        ...prev,
        online: false,
        coreOnline: null,
        ready: false,
        checkedAt,
        error: '面板连接失败，请检查地址和凭据',
      };
      const sample = await this.panel.monitor(offer.serverId).catch(() => null);
      if (sample) {
        Object.assign(monitor, {
          online: true,
          coreOnline: sample.coreOnline,
          lastSuccess: checkedAt,
          error: sample.coreOnline ? '' : '内核未运行或状态未知',
        });
        if (sample.coreOnline) {
          try {
            await this.panel.prepare(offer.serverId, 'availability');
            monitor.ready = true;
          } catch {
            monitor.error = '没有适合自动交付的入站或读取权限不足';
          }
        }
        try {
          const next = accumulateMonitor(prev, sample, monthlyPeriod(now, offer.resetDay, offer.timeZone), now);
          const seconds = (now.getTime() - Date.parse(prev.sampledAt)) / 1000;
          const rate = (value: number, before: number) =>
            seconds > 0 && value >= before ? Math.round((value - before) / seconds) : null;
          monitor = {
            ...next,
            ...Object.fromEntries(
              ['online', 'coreOnline', 'ready', 'checkedAt', 'lastSuccess', 'error'].map((k) => [k, monitor[k]]),
            ),
            rxRate: sample.rxRate ?? rate(sample.rx, prev.rx),
            txRate: sample.txRate ?? rate(sample.tx, prev.tx),
            counterError: false,
          };
        } catch {
          monitor.counterError = true;
        }
      }
      if (monitor.error) monitor.since = prev.error === monitor.error ? prev.since || checkedAt : checkedAt;
      else monitor.since = null;
      return this.db.vpnOffer.update({ where: { id }, data: { monitor } });
    });
  }
}
