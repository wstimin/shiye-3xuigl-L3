import { BadRequestException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service.js';

export async function assertNoSoldServices(db: PrismaService, serverId: string) {
  if (await db.vpnService.findFirst({ where: { offer: { serverId }, holdsSlot: true }, select: { id: true } }))
    throw new BadRequestException('仍有套餐占用名额，请保留原连接以便核对远端额度和到期状态');
}

export async function removePanel(db: PrismaService, serverId: string) {
  await db.$transaction(async (tx) => {
    if (await tx.vpnService.count({ where: { offer: { serverId } } }))
      throw new BadRequestException('该面板有历史套餐订单，请保留记录并下架停售');
    await tx.vpnPlan.deleteMany({ where: { offer: { serverId } } });
    await tx.vpnOffer.deleteMany({ where: { serverId } });
    await tx.xuiServer.delete({ where: { id: serverId } });
  });
}
