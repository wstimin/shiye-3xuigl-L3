import { Module } from '@nestjs/common';
import { XuiModule } from '../xui/xui.module.js';
import { SuiModule } from '../sui/sui.module.js';
import { VpnController } from './vpn.controller.js';
import { VpnCatalog } from './vpn-catalog.service.js';
import { VpnOrders } from './vpn-orders.service.js';
import { VpnPanelService } from './vpn-panel.service.js';

@Module({
  imports: [XuiModule, SuiModule],
  providers: [VpnCatalog, VpnOrders, VpnPanelService],
  controllers: [VpnController],
})
export class VpnModule {}
