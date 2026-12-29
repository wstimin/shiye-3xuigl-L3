import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Prisma, type VpnService, type VpnOffer, type VpnOrder } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import type { vpnPurchaseSchema, vpnRenewSchema } from '@shiye/shared';
import type { z } from 'zod';
import { DatabaseLockService } from '../../shared/database-lock.service.js';
import { maintenanceBackground } from '../../shared/maintenance-state.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { EncryptionService } from '../security/encryption.service.js';
import { availability, visiblePlan, VpnCatalog } from './vpn-catalog.service.js';
import { VpnPanelService, type SalesIdentity } from './vpn-panel.service.js';
import type { Outbound } from './vpn-outbound.js';
import { afterDays, array, billingCycle, bytes, object, serverLimit, serviceState } from './vpn-rules.js';

type Buy = z.infer<typeof vpnPurchaseSchema>;
type Extend = z.infer<typeof vpnRenewSchema> & { serviceId: string };
type Entry = VpnService & { offer: VpnOffer; customer: { status: string } };
type Target = { quota: number; expiry: string; held: boolean; packId?: string; cycleEnd: string; baseline?: number };
export const hashToken = (s: string) => createHash('sha256').update(s).digest('hex');
const include = { offer: true, customer: { select: { status: true } } } as const;
const json = (v: unknown) => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
const orderView = (o: VpnOrder) => ({ id: o.id, status: o.status, serviceId: o.serviceId });
const reject = (msg: string): never => {
  throw new BadRequestException(msg);
};
const failMessage = '远端执行待确认，系统会自动重试。请勿重复购买。';

@Injectable()
export class VpnOrders {
  constructor(
    private db: PrismaService,
    private locks: DatabaseLockService,
    private encryption: EncryptionService,
    private panel: VpnPanelService,
    private catalog: VpnCatalog,
  ) {}
  secret(s: VpnService): SalesIdentity & { link?: string } {
    return JSON.parse(this.encryption.decrypt(s.secretEnc));
  }
  private node(s: Entry) {
    return { serverId: s.offer.serverId, inboundId: s.inboundId, protocol: s.protocol };
  }
  private async locked<T>(serverId: string, fn: () => Promise<T>) {
    return this.locks.withLock(this.locks.panelOperationKey(serverId), fn);
  }
  private async charge(tx: Prisma.TransactionClient, customerId: string, order: VpnOrder, refund = false) {
    const amount = order.amount;
    const result = await tx.customer.updateMany({
      where: { id: customerId, ...(refund ? {} : { status: 'active', balance: { gte: amount } }) },
      data: { balance: refund ? { increment: amount } : { decrement: amount } },
    });
    if (result.count !== 1) reject('余额不足或账户已停用');
    const { balance } = await tx.customer.findUniqueOrThrow({ where: { id: customerId }, select: { balance: true } });
    const change = refund ? amount : amount.negated();
    const type = refund
      ? 'refund'
      : order.kind === 'buy'
        ? 'vpn_purchase'
        : order.kind === 'renew'
          ? 'vpn_renewal'
          : 'vpn_traffic';
    await tx.balanceLog.create({
      data: {
        customerId,
        type: refund ? 'refund' : 'renewal',
        amount: change,
        beforeBalance: balance.minus(change),
        afterBalance: balance,
        operator: refund ? 'system' : 'user',
        remark:
          (refund ? '' : '套餐订单 · ') +
          { refund: '退款', vpn_purchase: '购买套餐', vpn_renewal: '续期', vpn_traffic: '流量包' }[type] +
          ' · ' +
          order.id,
        detail: { vpnOrderId: order.id, vpnType: type },
      },
    });
  }
  async setOutbound(customerId: string, id: string, input: Outbound) {
    if (!customerId || !id) throw new NotFoundException('服务不存在');
    const where = { id, customerId };
    const source = await this.db.vpnService.findFirst({ where, select: { offer: { select: { serverId: true } } } });
    if (!source) throw new NotFoundException('服务不存在');
    return this.locked(source.offer.serverId, async () => {
      const s = await this.db.vpnService.findFirst({ where, include });
      if (!s || s.offer.serverId !== source.offer.serverId || s.state === 'cancelled' || s.customer.status !== 'active')
        throw new NotFoundException('服务不存在');
      if (input.mode === 'direct' && s.outboundMode === 'direct')
        return { id, outboundMode: s.outboundMode };
      if ((input.mode === 'socks' || s.outboundMode !== 'socks') && (!s.holdsSlot || s.state !== 'active' || s.syncError ||
          s.expireAt <= new Date() || this.expected(s) !== 'active')) reject('请在服务正常使用期间设置出站');
      if (s.state === 'provisioning' || await this.db.vpnOrder.count({ where: { serviceId: id, status: 'pending' } }))
        reject('服务开通或续费中，请稍后重试');
      if (input.mode === 'socks' && s.outboundMode === 'socks' && s.outboundChangedAt && Date.now() - s.outboundChangedAt.getTime() < 30000)
        reject('修改过于频繁，请在 30 秒后重试');
      const identity = this.secret(s);
      if (identity.name !== s.remoteName) reject('服务身份异常，请联系管理员');
      try {
        await this.panel.setOutbound(this.node(s), identity, input);
      } catch (error) {
        if (error instanceof BadRequestException && error.message.startsWith('面板策略顺序')) throw error;
        throw new BadRequestException('面板未确认出站变更，请检查代理配置或联系管理员核对路由');
      }
      return this.db.vpnService.update({
        where, data: { outboundMode: input.mode, outboundChangedAt: new Date() },
        select: { id: true, outboundMode: true },
      });
    });
  }

  async checkout(customerId: string, input: Buy | Extend) {
    const requestKey = customerId + ':' + input.requestId;
    const source =
      'planId' in input
        ? await this.db.vpnPlan.findUnique({ where: { id: input.planId }, include: { offer: true } })
        : await this.db.vpnService.findFirst({ where: { id: input.serviceId, customerId }, include: { offer: true } });
    if (!source) throw new NotFoundException('套餐或服务不存在');
    const serverId = source.offer.serverId;
    return this.locked(serverId, async () => {
      const existing = await this.db.vpnOrder.findUnique({
        where: { requestKey },
        include: { service: { select: { planId: true } } },
      });
      if (existing) {
        if (
          'planId' in input
            ? existing.kind !== 'buy' || existing.service.planId !== input.planId
            : existing.kind !== input.kind ||
              existing.serviceId !== input.serviceId ||
              (input.kind === 'traffic' &&
                (object(existing.target).packId !== input.packId ||
                  object(existing.target).cycleEnd !== input.cycleEnd))
        )
          reject('请求与原订单不一致');
        return orderView(existing);
      }
      const buy = 'planId' in input;
      // Re-read after taking the same lock as plan edits, before any panel or billing work.
      const selectedPlan = buy
        ? await this.db.vpnPlan.findFirst({ where: { id: input.planId, offerId: source.offerId, ...visiblePlan(customerId) } })
        : null;
      if (buy && !selectedPlan) throw new NotFoundException('套餐或服务不存在');
      const offer = await this.catalog.sample(source.offerId);
      const occupied = await this.db.vpnService.count({ where: { offerId: offer.id, holdsSlot: true } });
      let serviceId: string,
        amount: Prisma.Decimal,
        target: Target,
        create: Prisma.VpnServiceUncheckedCreateInput | undefined;
      const now = new Date();
      if (buy) {
        const plan = selectedPlan!;
        const reason = availability(offer, occupied);
        if (reason) reject(reason);
        if (input.revision !== plan.updatedAt.toISOString()) reject('套餐已调整，请刷新后重新确认');
        const name = 'vpn' + randomBytes(12).toString('hex');
        const { identity, protocol, inboundId } = await this.panel.prepare(serverId, name);
        const expiry = afterDays(now, plan.days),
          quota = bytes(plan.trafficGb);
        target = { expiry: expiry.toISOString(), quota, cycleEnd: expiry.toISOString(), held: false };
        create = {
          customerId,
          offerId: offer.id,
          planId: plan.id,
          remoteName: name,
          secretEnc: this.encryption.encrypt(JSON.stringify(identity)),
          subscriptionHash: hashToken(identity.token),
          inboundId,
          protocol,
          expireAt: expiry,
          reservedUntil: afterDays(expiry, offer.graceDays),
          quotaBytes: quota,
          baseBytes: quota,
          cycleEnd: expiry,
          snapshot: json({
            name: offer.name,
            plan: plan.name,
            days: plan.days,
            factor: Number(plan.displayFactor),
            renewalPrice: Number(plan.renewalPrice),
            packs: plan.trafficPacks,
          }),
        };
        amount = plan.price;
      } else {
        const s = await this.db.vpnService.findFirstOrThrow({ where: { customerId, id: input.serviceId } });
        if (s.adminDisabled || ['cancelled', 'provisioning'].includes(s.state) || s.syncError)
          reject('请等待服务恢复或联系管理员核对');
        if (await this.db.vpnOrder.count({ where: { serviceId: s.id, status: 'pending' } }))
          throw new ConflictException('存在处理中的订单');
        if (!object(offer.monitor).online || !object(offer.monitor).coreOnline || serverLimit(offer).servicesBlocked)
          reject('服务暂不可用');
        const snap = object(s.snapshot),
          renew = input.kind === 'renew';
        if (!s.holdsSlot && (!renew || occupied >= offer.capacity || serverLimit(offer).salesBlocked))
          reject('名额已释放，需在有空位时先续期');
        const packId = input.kind === 'traffic' ? input.packId : undefined;
        const pack = array(snap.packs).find((p) => p.id === packId);
        if (input.kind === 'traffic' && input.cycleEnd !== s.cycleEnd.toISOString())
          reject('计费周期已变更，请刷新后确认本期流量包');
        if (!renew && s.cycleEnd <= now) reject('本周期已结束，请先续期或等待新周期同步');
        if (!renew && !pack) reject('流量包不存在');
        const expiry = renew ? afterDays(s.expireAt > now ? s.expireAt : now, snap.days) : s.expireAt;
        const cycleEnd = billingCycle(s.cycleEnd, expiry, snap.days, now);
        target = {
          expiry: expiry.toISOString(),
          cycleEnd: cycleEnd.toISOString(),
          quota: Number(cycleEnd > s.cycleEnd ? s.baseBytes : s.quotaBytes) + (renew ? 0 : bytes(pack!.trafficGb)),
          held: s.holdsSlot,
          packId,
        };
        if (!Number.isSafeInteger(target.quota)) reject('额度超过可用范围');
        amount = new Prisma.Decimal(renew ? snap.renewalPrice : pack!.price);
        serviceId = s.id;
      }
      const order = await this.db.$transaction(async (tx) => {
        // A customer may buy on two different panels concurrently. Serialize slot reservations before counting.
        if (!target.held) {
          const [account] = await tx.$queryRaw<Array<{ purchaseLimit: number | null }>>`
            SELECT purchaseLimit FROM customers WHERE id = ${customerId} FOR UPDATE
          `;
          if (!account) throw new NotFoundException('账号不存在');
          if (account.purchaseLimit != null &&
              await tx.vpnService.count({ where: { customerId, holdsSlot: true } }) >= account.purchaseLimit)
            reject('已达到个人购买上限，暂不能新增服务');
        }
        if (create) serviceId = (await tx.vpnService.create({ data: create })).id;
        else await tx.vpnService.update({ where: { id: serviceId }, data: { holdsSlot: true } });
        const o = await tx.vpnOrder.create({
          data: { customerId, serviceId, requestKey, kind: buy ? 'buy' : input.kind, amount, target: json(target) },
        });
        await this.charge(tx, customerId, o);
        return o;
      });
      return this.complete(order);
    });
  }

  private async complete(order: VpnOrder) {
    const s = await this.db.vpnService.findUniqueOrThrow({ where: { id: order.serviceId }, include });
    if (order.attempts >= 3) return this.reverse(order, s);
    const identity = this.secret(s),
      node = this.node(s),
      target = object(order.target) as Target;
    const expireAt = new Date(target.expiry),
      buy = order.kind === 'buy';
    const cycleEnd = new Date(target.cycleEnd);
    if ((order.kind === 'traffic' || buy) && cycleEnd <= new Date()) {
      await this.db.vpnOrder.update({ where: { id: order.id }, data: { attempts: 3 } });
      return this.reverse(order, s);
    }
    try {
      const usage = buy ? { usedBytes: 0, remoteUsedBytes: 0 } : await this.usage(s);
      if (cycleEnd > s.cycleEnd) {
        if (target.baseline === undefined) {
          target.baseline = usage.remoteUsedBytes;
          await this.db.vpnOrder.update({ where: { id: order.id }, data: { target: json(target) } });
        }
        usage.usedBytes =
          usage.remoteUsedBytes >= target.baseline ? usage.remoteUsedBytes - target.baseline : usage.remoteUsedBytes;
      }
      const state = this.expected(s, usage.usedBytes, target.quota, cycleEnd);
      const patch = {
        enabled: state === 'active',
        quotaBytes: Math.max(1, target.quota - usage.usedBytes + usage.remoteUsedBytes),
        expireAt: cycleEnd,
      };
      await this.panel.apply(node, identity, patch, buy);
      if (buy) identity.link = await this.panel.links(node, identity, object(s.snapshot).name);
      return await this.db.$transaction(async (tx) => {
        const done = await tx.vpnOrder.update({
          where: { id: order.id, status: 'pending' },
          data: { status: 'success', error: null },
        });
        await tx.vpnService.update({
          where: { id: s.id },
          data: {
            state,
            cycleEnd,
            quotaBytes: target.quota,
            expireAt,
            reservedUntil: afterDays(expireAt, s.offer.graceDays),
            secretEnc: this.encryption.encrypt(JSON.stringify(identity)),
            usedBytes: usage.usedBytes,
            remoteUsedBytes: usage.remoteUsedBytes,
            lastSyncedAt: new Date(),
            syncError: null,
          },
        });
        return orderView(done);
      });
    } catch {
      const latest = await this.db.vpnOrder.findUniqueOrThrow({ where: { id: order.id } });
      if (latest.status !== 'pending') return orderView(latest);
      await this.db.vpnOrder.update({
        where: { id: order.id },
        data: { attempts: { increment: 1 }, error: failMessage },
      });
      if (latest.attempts >= 2) return this.reverse(order, s);
      return orderView(latest);
    }
  }
  private async reverse(order: VpnOrder, s: Entry) {
    const node = this.node(s),
      identity = this.secret(s),
      buy = order.kind === 'buy';
    try {
      const remote = await this.panel.remote(node, identity);
      if (!remote.row && !buy) throw Error('未找到客户端');
      if (remote.row) {
        const used = buy ? { usedBytes: 0, remoteUsedBytes: 0 } : await this.usage(s);
        await this.panel.apply(node, identity, {
          enabled: !buy && this.expected(s, used.usedBytes) === 'active',
          quotaBytes: Math.max(1, Number(s.quotaBytes) - used.usedBytes + used.remoteUsedBytes),
          expireAt: s.cycleEnd,
        });
      }
    } catch {
      await this.db.vpnOrder.update({ where: { id: order.id }, data: { error: '远端撤销待核对，仍保留名额和订单' } });
      return orderView(order);
    }
    return this.db.$transaction(async (tx) => {
      const refunded = await tx.vpnOrder.update({
        where: { id: order.id, status: 'pending' },
        data: { status: 'refunded', error: '未能完成交付，款项已退回余额' },
      });
      await this.charge(tx, s.customerId, order, true);
      await tx.vpnService.update({
        where: { id: s.id },
        data: { holdsSlot: object(order.target).held, ...(buy ? { state: 'cancelled' } : {}) },
      });
      return orderView(refunded);
    });
  }
  private expected(s: Entry, used = Number(s.usedBytes), quota = Number(s.quotaBytes), expireAt = s.cycleEnd) {
    return serviceState({
      adminDisabled: s.adminDisabled,
      accountActive: s.customer.status === 'active',
      serverLimited: serverLimit(s.offer).servicesBlocked,
      used,
      quota,
      expireAt,
    });
  }
  private async usage(s: Entry) {
    const remote = await this.panel.traffic(this.node(s), this.secret(s));
    const previous = Number(s.remoteUsedBytes);
    return {
      remote,
      remoteUsedBytes: remote.usedBytes,
      usedBytes: Number(s.usedBytes) + remote.usedBytes - (remote.usedBytes >= previous ? previous : 0),
    };
  }
  async sync(id: string, disabled?: boolean) {
    const entry = await this.db.vpnService.findUniqueOrThrow({ where: { id }, include });
    return this.locked(entry.offer.serverId, async () => {
      const pending = await this.db.vpnOrder.findFirst({ where: { serviceId: id, status: 'pending' } });
      if (pending) {
        if (disabled !== undefined) reject('存在待核对订单，请先完成核对');
        return this.complete(pending);
      }
      const s = await this.db.vpnService.findUniqueOrThrow({ where: { id }, include });
      if (s.state === 'cancelled' || !s.holdsSlot) return;
      if (disabled !== undefined) {
        await this.db.vpnService.update({ where: { id }, data: { adminDisabled: disabled } });
        s.adminDisabled = disabled;
      }
      try {
        const usage = await this.usage(s);
        const { remote, remoteUsedBytes } = usage;
        const cycleEnd = billingCycle(s.cycleEnd, s.expireAt, object(s.snapshot).days);
        const rolled = cycleEnd > s.cycleEnd;
        const quota = Number(rolled ? s.baseBytes : s.quotaBytes);
        const usedBytes = rolled ? 0 : usage.usedBytes;
        const state = this.expected(s, usedBytes, quota, cycleEnd),
          enabled = state === 'active';
        const quotaBytes = Math.max(1, quota - usedBytes + remoteUsedBytes);
        // Persist the counter baseline before re-enabling. A retry must count
        // traffic consumed if the remote write succeeded but its reply was lost.
        if (rolled)
          await this.db.vpnService.update({
            where: { id },
            data: { cycleEnd, quotaBytes: quota, usedBytes, remoteUsedBytes, syncError: '正在切换计费周期' },
          });
        if (
          remote.enabled !== enabled ||
          remote.quotaBytes !== quotaBytes ||
          Math.abs(remote.expireAt - cycleEnd.getTime()) > 1000
        )
          await this.panel.apply(this.node(s), this.secret(s), { enabled, quotaBytes, expireAt: cycleEnd });
        await this.db.vpnService.update({
          where: { id },
          data: {
            state,
            usedBytes,
            remoteUsedBytes,
            syncError: null,
            lastSyncedAt: new Date(),
            holdsSlot: s.reservedUntil > new Date() || enabled,
          },
        });
        return { state };
      } catch {
        if (this.expected(s) !== 'active') {
          await this.panel
            .apply(this.node(s), this.secret(s), {
              enabled: false,
              quotaBytes: Number(s.quotaBytes),
              expireAt: s.cycleEnd,
            })
            .catch(() => undefined);
        }
        await this.db.vpnService.update({ where: { id }, data: { syncError: '远端状态待确认，将自动重试' } });
        return { pending: true };
      }
    });
  }
  onApplicationBootstrap() {
    // Never block web startup on a slow or offline panel.
    void maintenanceBackground(async () => {
      const fresh = await this.catalog.addUnmonitored();
      await Promise.allSettled(fresh.map((o) => this.catalog.sample(o.id)));
    }).catch(() => undefined);
  }
  private busy = false;
  @Cron('0 */10 * * * *')
  async check() {
    if (this.busy) return;
    this.busy = true;
    try {
      await maintenanceBackground(async () => {
        await this.catalog.addUnmonitored();
        for (const { id } of await this.db.vpnOffer.findMany({ select: { id: true } })) {
          const offer = await this.catalog.sample(id).catch(() => null);
          if (!offer || !object(offer.monitor).online) continue;
          const services = await this.db.vpnService.findMany({
            where: { offerId: id, holdsSlot: true },
            select: { id: true },
          });
          for (const service of services) await this.sync(service.id).catch(() => undefined);
        }
      });
    } finally {
      this.busy = false;
    }
  }
  @Cron('30 * * * * *')
  async recover() {
    await maintenanceBackground(async () => {
      const due = await this.db.vpnService.findMany({
        where: { holdsSlot: true, cycleEnd: { lte: new Date(), lt: this.db.vpnService.fields.expireAt } },
        select: { id: true },
      });
      for (const s of due) await this.sync(s.id).catch(() => undefined);
      const orders = await this.db.vpnOrder.findMany({
        where: { status: 'pending', updatedAt: { lt: new Date(Date.now() - 60000) } },
        take: 30,
        orderBy: { updatedAt: 'asc' },
      });
      for (const order of orders) await this.sync(order.serviceId).catch(() => undefined);
    });
  }
}
