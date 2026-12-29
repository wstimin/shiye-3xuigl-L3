ALTER TABLE `vpn_plans` ADD COLUMN `visibility` VARCHAR(12) NOT NULL DEFAULT 'all';

CREATE TABLE `_PlanAudience` (
    `A` VARCHAR(191) NOT NULL,
    `B` VARCHAR(191) NOT NULL,
    UNIQUE INDEX `_PlanAudience_AB_unique`(`A`, `B`),
    INDEX `_PlanAudience_B_index`(`B`),
    CONSTRAINT `_PlanAudience_A_fkey` FOREIGN KEY (`A`) REFERENCES `customers`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `_PlanAudience_B_fkey` FOREIGN KEY (`B`) REFERENCES `vpn_plans`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
