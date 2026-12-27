-- AlterTable
ALTER TABLE `balance_logs` MODIFY `type` ENUM('vpn_purchase', 'vpn_renewal', 'vpn_traffic', 'card_redeem', 'recharge', 'renewal', 'admin_add', 'admin_subtract', 'admin_set', 'refund') NOT NULL;

-- CreateTable
CREATE TABLE `vpn_offers` (
    `id` VARCHAR(191) NOT NULL,
    `serverId` VARCHAR(191) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `description` TEXT NOT NULL,
    `published` BOOLEAN NOT NULL DEFAULT false,
    `capacity` INTEGER NOT NULL DEFAULT 100,
    `graceDays` INTEGER NOT NULL DEFAULT 3,
    `monthlyGb` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    `resetDay` INTEGER NOT NULL DEFAULT 1,
    `direction` VARCHAR(12) NOT NULL DEFAULT 'both',
    `limitAction` VARCHAR(24) NOT NULL DEFAULT 'pause_sales',
    `warningAt` INTEGER NOT NULL DEFAULT 80,
    `timeZone` VARCHAR(80) NOT NULL DEFAULT 'Asia/Shanghai',
    `monitor` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `vpn_offers_serverId_key`(`serverId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `vpn_plans` (
    `id` VARCHAR(191) NOT NULL,
    `offerId` VARCHAR(191) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `trafficGb` DECIMAL(14, 2) NOT NULL,
    `displayFactor` DECIMAL(8, 3) NOT NULL DEFAULT 2,
    `days` INTEGER NOT NULL DEFAULT 30,
    `price` DECIMAL(12, 2) NOT NULL,
    `renewalPrice` DECIMAL(12, 2) NOT NULL,
    `trafficPacks` JSON NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `vpn_plans_offerId_enabled_idx`(`offerId`, `enabled`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `vpn_services` (
    `id` VARCHAR(191) NOT NULL,
    `customerId` VARCHAR(191) NOT NULL,
    `offerId` VARCHAR(191) NOT NULL,
    `planId` VARCHAR(191) NOT NULL,
    `snapshot` JSON NOT NULL,
    `state` VARCHAR(24) NOT NULL DEFAULT 'provisioning',
    `remoteName` VARCHAR(80) NOT NULL,
    `inboundId` INTEGER NOT NULL,
    `protocol` VARCHAR(40) NOT NULL,
    `secretEnc` TEXT NOT NULL,
    `subscriptionHash` VARCHAR(64) NOT NULL,
    `baseBytes` DECIMAL(22, 0) NOT NULL,
    `cycleEnd` DATETIME(3) NOT NULL,
    `quotaBytes` DECIMAL(22, 0) NOT NULL,
    `usedBytes` DECIMAL(22, 0) NOT NULL DEFAULT 0,
    `remoteUsedBytes` DECIMAL(22, 0) NOT NULL DEFAULT 0,
    `expireAt` DATETIME(3) NOT NULL,
    `reservedUntil` DATETIME(3) NOT NULL,
    `holdsSlot` BOOLEAN NOT NULL DEFAULT true,
    `adminDisabled` BOOLEAN NOT NULL DEFAULT false,
    `syncError` VARCHAR(600) NULL,
    `lastSyncedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `vpn_services_remoteName_key`(`remoteName`),
    UNIQUE INDEX `vpn_services_subscriptionHash_key`(`subscriptionHash`),
    INDEX `vpn_services_holdsSlot_cycleEnd_idx`(`holdsSlot`, `cycleEnd`),
    INDEX `vpn_services_offerId_holdsSlot_idx`(`offerId`, `holdsSlot`),
    INDEX `vpn_services_customerId_createdAt_idx`(`customerId`, `createdAt`),
    INDEX `vpn_services_state_reservedUntil_idx`(`state`, `reservedUntil`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `vpn_orders` (
    `id` VARCHAR(191) NOT NULL,
    `customerId` VARCHAR(191) NOT NULL,
    `serviceId` VARCHAR(191) NOT NULL,
    `requestKey` VARCHAR(160) NOT NULL,
    `kind` VARCHAR(16) NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'pending',
    `target` JSON NOT NULL,
    `error` VARCHAR(600) NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `vpn_orders_requestKey_key`(`requestKey`),
    INDEX `vpn_orders_status_updatedAt_idx`(`status`, `updatedAt`),
    INDEX `vpn_orders_customerId_createdAt_idx`(`customerId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `vpn_offers` ADD CONSTRAINT `vpn_offers_serverId_fkey` FOREIGN KEY (`serverId`) REFERENCES `xui_servers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `vpn_plans` ADD CONSTRAINT `vpn_plans_offerId_fkey` FOREIGN KEY (`offerId`) REFERENCES `vpn_offers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `vpn_services` ADD CONSTRAINT `vpn_services_customerId_fkey` FOREIGN KEY (`customerId`) REFERENCES `customers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `vpn_services` ADD CONSTRAINT `vpn_services_offerId_fkey` FOREIGN KEY (`offerId`) REFERENCES `vpn_offers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `vpn_services` ADD CONSTRAINT `vpn_services_planId_fkey` FOREIGN KEY (`planId`) REFERENCES `vpn_plans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `vpn_orders` ADD CONSTRAINT `vpn_orders_customerId_fkey` FOREIGN KEY (`customerId`) REFERENCES `customers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `vpn_orders` ADD CONSTRAINT `vpn_orders_serviceId_fkey` FOREIGN KEY (`serviceId`) REFERENCES `vpn_services`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
