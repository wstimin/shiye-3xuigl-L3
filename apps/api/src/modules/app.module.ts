import { VpnModule } from './vpn/vpn.module.js';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { AuthModule } from './auth/auth.module.js';
import { CardsModule } from './cards/cards.module.js';
import { CustomersModule } from './customers/customers.module.js';
import { DiagnosticsModule } from './diagnostics/diagnostics.module.js';
import { FinanceModule } from './finance/finance.module.js';
import { HealthModule } from './health/health.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { NodesModule } from './nodes/nodes.module.js';
import { OverviewModule } from './overview/overview.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { SecurityModule } from './security/security.module.js';
import { SettingsModule } from './settings/settings.module.js';
import { SetupModule } from './setup/setup.module.js';
import { XuiModule } from './xui/xui.module.js';
import { SuiModule } from './sui/sui.module.js';
import { DatabaseLockModule } from '../shared/database-lock.module.js';
import { MaintenanceModule } from './maintenance/maintenance.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    DatabaseLockModule,
    SecurityModule,
    PrismaModule,
    HealthModule,
    SetupModule,
    AuthModule,
    SettingsModule,
    MaintenanceModule,
    CustomersModule,
    DiagnosticsModule,
    NodesModule,
    XuiModule,
    SuiModule,
    OverviewModule,
    CardsModule,
    FinanceModule,
    PaymentsModule,
    VpnModule,
    JobsModule
  ]
})
export class AppModule {}
