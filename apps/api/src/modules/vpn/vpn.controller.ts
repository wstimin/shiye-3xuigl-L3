import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  NotFoundException,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { paginationQuerySchema, vpnPurchaseSchema, vpnRenewSchema, vpnPlanSchema, vpnOfferSchema } from '@shiye/shared';
import { z } from 'zod';
import { AuthGuard } from '../../shared/auth.guard.js';
import { CurrentUser } from '../../shared/current-user.decorator.js';
import type { SessionUser } from '../../shared/auth.types.js';
import { Roles } from '../../shared/roles.decorator.js';
import { ZodValidationPipe } from '../../shared/zod-validation.pipe.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { VpnCatalog } from './vpn-catalog.service.js';
import { VpnOrders, hashToken } from './vpn-orders.service.js';
import { outboundSchema, type Outbound } from './vpn-outbound.js';
import { clashSubscription } from './vpn-subscription.js';
import { object, array, bytes, displayedTraffic, serverLimit } from './vpn-rules.js';

@Controller()
export class VpnController {
  constructor(
    private db: PrismaService,
    private catalog: VpnCatalog,
    private orders: VpnOrders,
  ) {}
  @Get('admin/vpn/offers')
  @UseGuards(AuthGuard)
  @Roles('admin')
  async offers(@Query('serverId') serverId?: string) {
    return { offers: await this.catalog.list('sales', serverId) };
  }
  @Get('admin/vpn/customers')
  @UseGuards(AuthGuard)
  @Roles('admin')
  async customers(@Query(new ZodValidationPipe(paginationQuerySchema)) query: z.infer<typeof paginationQuerySchema>) {
    const { keyword, page, pageSize } = query;
    const items = await this.db.customer.findMany({
      where: keyword ? { OR: [{ name: { contains: keyword } }, { loginUsername: { contains: keyword } }] } : {},
      select: { id: true, loginUsername: true, name: true },
      orderBy: { loginUsername: 'asc' },
      skip: (page - 1) * pageSize,
      take: pageSize + 1,
    });
    return { items: items.slice(0, pageSize), more: items.length > pageSize };
  }
  @Get('admin/vpn')
  @UseGuards(AuthGuard)
  @Roles('admin')
  async dashboard() {
    const [offers, services, orders] = await Promise.all([
      this.catalog.list('admin'),
      this.db.vpnService.findMany({
        select: {
          id: true,
          offerId: true,
          state: true,
          expireAt: true,
          reservedUntil: true,
          holdsSlot: true,
          adminDisabled: true,
          usedBytes: true,
          quotaBytes: true,
          snapshot: true,
          syncError: true,
          lastSyncedAt: true,
          remoteName: true,
          customer: { select: { loginUsername: true, status: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.db.vpnOrder.findMany({
        select: {
          id: true,
          serviceId: true,
          amount: true,
          kind: true,
          createdAt: true,
          status: true,
          error: true,
          attempts: true,
          customer: { select: { loginUsername: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return { offers, services, orders };
  }
  @Post('admin/vpn/server/:id')
  @UseGuards(AuthGuard)
  @Roles('admin')
  save(@Param('id') id: string, @Body(new ZodValidationPipe(vpnOfferSchema)) data: z.infer<typeof vpnOfferSchema>) {
    return this.catalog.configure(id, data);
  }
  @Post('admin/vpn/server/:id/plan')
  @UseGuards(AuthGuard)
  @Roles('admin')
  plan(@Param('id') id: string, @Body(new ZodValidationPipe(vpnPlanSchema)) data: z.infer<typeof vpnPlanSchema>) {
    return this.catalog.plan(id, data);
  }
  @Post('admin/vpn/server/:id/plan/:plan')
  @UseGuards(AuthGuard)
  @Roles('admin')
  edit(
    @Param('id') id: string,
    @Param('plan') plan: string,
    @Body(new ZodValidationPipe(vpnPlanSchema)) data: z.infer<typeof vpnPlanSchema>,
  ) {
    return this.catalog.plan(id, data, plan);
  }
  @Post('admin/vpn/monitor/:id')
  @UseGuards(AuthGuard)
  @Roles('admin')
  monitor(@Param('id') id: string) {
    return this.catalog.sample(id);
  }
  @Post('admin/vpn/service/:id')
  @UseGuards(AuthGuard)
  @Roles('admin')
  async control(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(z.object({ disabled: z.boolean().optional() }))) data: { disabled?: boolean },
  ) {
    return (await this.orders.sync(id, data.disabled)) || { state: 'released' };
  }
  @Get('user/vpn')
  @UseGuards(AuthGuard)
  @Roles('user')
  @Header('Cache-Control', 'private, no-store')
  async store(@CurrentUser() user: SessionUser) {
    const customerId = user.customerId!;
    const [offers, account, records, orders] = await Promise.all([
      this.catalog.list({ customerId }),
      this.db.customer.findUniqueOrThrow({
        where: { id: customerId },
        select: { balance: true, purchaseLimit: true, _count: { select: { nodes: true } } },
      }),
      this.db.vpnService.findMany({
        where: { customerId, state: { not: 'cancelled' } },
        include: { offer: true },
        orderBy: { createdAt: 'desc' },
      }),
      this.db.vpnOrder.findMany({
        where: { customerId },
        orderBy: { createdAt: 'desc' },
        select: { id: true, serviceId: true, kind: true, createdAt: true, status: true, amount: true },
      }),
    ]);
    const services = records.map((s) => {
      const snap = object(s.snapshot),
        secret = this.orders.secret(s),
        usable = this.usable(s);
      return {
        id: s.id,
        outboundMode: s.outboundMode,
        name: snap.name,
        plan: snap.plan,
        days: snap.days,
        renewalPrice: snap.renewalPrice,
        packs: array(snap.packs).map((p) => ({
          name: p.name,
          id: p.id,
          price: p.price,
          totalBytes: Math.round(bytes(p.trafficGb) * snap.factor),
        })),
        ...displayedTraffic(Number(s.quotaBytes), Number(s.usedBytes), snap.factor),
        cycleEnd: s.cycleEnd,
        expireAt: s.expireAt,
        reservedUntil: s.reservedUntil,
        state: s.adminDisabled
          ? 'admin_disabled'
          : s.cycleEnd <= new Date()
            ? s.expireAt <= new Date()
              ? 'expired'
              : 'provisioning'
            : serverLimit(s.offer).servicesBlocked
              ? 'server_limited'
              : s.state,
        holdsSlot: s.holdsSlot,
        syncPending: !!s.syncError,
        lastSyncedAt: s.lastSyncedAt,
        ...(usable ? { link: secret.link, subscription: '/api/sub/' + secret.token } : {}),
      };
    });
    return {
      limitReached: account.purchaseLimit != null && records.filter(s => s.holdsSlot).length >= account.purchaseLimit,
      offers: offers.filter((o) => o.plans.length),
      services,
      orders,
      balance: account.balance,
      customerId,
      legacy: account._count.nodes > 0,
    };
  }
  @Post('user/vpn/buy')
  @UseGuards(AuthGuard)
  @Roles('user')
  buy(
    @CurrentUser() user: SessionUser,
    @Body(new ZodValidationPipe(vpnPurchaseSchema)) data: z.infer<typeof vpnPurchaseSchema>,
  ) {
    return this.orders.checkout(user.customerId!, data);
  }
  @Post('user/vpn/:id/outbound')
  @UseGuards(AuthGuard)
  @Roles('user')
  outbound(
    @Param('id') id: string,
    @CurrentUser() user: SessionUser,
    @Body(new ZodValidationPipe(outboundSchema)) data: Outbound,
  ) {
    return this.orders.setOutbound(user.customerId!, id, data);
  }
  @Post('user/vpn/:id/extend')
  @UseGuards(AuthGuard)
  @Roles('user')
  extend(
    @Param('id') id: string,
    @CurrentUser() user: SessionUser,
    @Body(new ZodValidationPipe(vpnRenewSchema)) data: z.infer<typeof vpnRenewSchema>,
  ) {
    return this.orders.checkout(user.customerId!, { ...data, serviceId: id });
  }
  private usable(s: import('@prisma/client').VpnService & { offer: import('@prisma/client').VpnOffer }) {
    return (
      s.state === 'active' &&
      !s.adminDisabled &&
      s.cycleEnd > new Date() &&
      s.usedBytes.lt(s.quotaBytes) &&
      !serverLimit(s.offer).servicesBlocked
    );
  }
  @Get('sub/:token/:format')
  async subscription(@Param('token') token: string, @Param('format') format: string, @Res() res: Response) {
    res.setHeader('Cache-Control', 'private, no-store');
    if (!/^[\w-]{43}$/.test(token) || !['clash', 'base64'].includes(format)) throw new NotFoundException();
    const s = await this.db.vpnService.findUnique({
      where: { subscriptionHash: hashToken(token) },
      include: { offer: true, customer: { select: { status: true } } },
    });
    if (!s || s.customer.status !== 'active' || !this.usable(s)) throw new NotFoundException('订阅不可用');
    const { link, token: actual } = this.orders.secret(s),
      snap = object(s.snapshot);
    if (!link || actual !== token) throw new BadRequestException('服务尚未完成交付');
    const t = displayedTraffic(Number(s.quotaBytes), Number(s.usedBytes), snap.factor);
    res.setHeader(
      'Subscription-Userinfo',
      'upload=0; download=' +
        t.usedBytes +
        '; total=' +
        t.totalBytes +
        '; expire=' +
        Math.floor(s.cycleEnd.getTime() / 1000),
    );
    if (format === 'clash') res.type('text/yaml').send(clashSubscription(link, snap.name + ' · ' + snap.plan));
    else res.type('text/plain').send(Buffer.from(link).toString('base64'));
  }
}
