# 十夜 · 3x-ui / S-UI 管理工作区

统一管理 3x-ui 与 S-UI 服务入站，复用用户、余额、卡密、续费、流量、自动停用、日志和支付；提供两种面板的资源管理、出站导入和路由关联。出站、路由和 SOCKS 模板收敛至单一网络工作区，管理端与用户端支持亮暗主题。生产入口以 `apps/*`、`packages/*`、`prisma/*` 为准，使用流程与验证边界见 [项目改造说明](./项目改造说明.md)。

当前版本可在管理后台查看，发布版本与升级说明见 [更新记录](./CHANGELOG.md)。下方安装地址使用本仓库通过构建验证后发布的最新安装包。

## 个人限购与节点出站

- 管理员进入「用户与手动分配」，新增或编辑用户时可开启「购买上限」。默认不限。上限按账号跨服务器计算，开通中、使用中和保留期内的自购服务各占一份。降低上限不会中断已有服务。续费已释放名额的服务会重新检查限购。
- 用户进入「我的服务 → 设置出站」，勾选自购节点，填写公网 IP、端口和可选的 SOCKS5 账号密码，点击「启用出站」。每个节点独立提交，成功项自动取消勾选。切换后请重新连接。
- 「关闭并直连」无需代理信息。系统将该用户的专属出站改为直连，保留按客户端匹配的规则，避免重新命中服务器的共享代理。管理员的拦截规则继续生效。旧版手动分配的共享节点不参与此功能。
- 代理凭据会写入对应的远端面板，管理此面板的人可以读取。请使用 HTTPS。3x-ui 写配置需要重启 Xray，同一服务器上的其他连接可能短暂重连。新版 S-UI 使用独立规则资源，旧版使用配置内路由。面板未确认时，请核对路由与实际出口后再重试。
- 源码部署时需先执行项目的数据库迁移流程。新增字段均可为空，已有账号默认不限购，节点沿用原线路。

## 架构

- 后端：NestJS + TypeScript
- 前端：Vue 3 + Vite + TypeScript
- 数据库：MySQL + Prisma
- 登录：HttpOnly Cookie + JWT
- 共享校验：Zod
- 3x-ui 接入：`packages/xui-client`
- 支付抽象：`packages/payment-core`

## 目录

- `apps/api`：后端 API
- `apps/admin-web`：管理员后台
- `apps/user-web`：用户端
- `packages/shared`：共享类型和校验 schema
- `packages/xui-client`：3x-ui API 客户端
- `packages/payment-core`：支付通道抽象
- `prisma`：数据库 schema、迁移和 seed
- `infra`：Nginx、systemd 示例配置
- `scripts`：安装检查和生产安装编排

## 一键部署

服务器上直接执行，默认安装到 `/opt/shiye`，服务名 `shiye-api`。下面命令默认在 `root` 用户下执行；如果当前不是 `root`，请先切换到 `root` 用户。脚本默认安装为 `IP:3388` 访问，安装完成后可通过 `shiye` 菜单第 6 项配置域名、Nginx 和 HTTPS。

一键脚本默认是精简运行目录：优先下载 Linux 预构建包，包不可用时回退源码构建。安装完成后 `/opt/shiye` 只保留运行必需文件，例如 `.env`、`dist`、`node_modules`、`package*.json`、`apps/api/dist`、`packages/*/dist`、`prisma/schema.prisma` 和迁移文件。README、部署文档、安装脚本、前端源码、后端源码和 `.git` 默认不会保留在服务器运行目录。

默认构建包地址：`https://github.com/wstimin/shiye-3xuigl-L3/releases/latest/download/shiye-3xuigl.zip`

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/wstimin/shiye-3xuigl-L3/main/install.sh)"
```

安装完成后脚本会写入管理菜单命令，服务器上可随时执行：

```bash
shiye
```

菜单标题只显示“管理面板”，包含安装/更新项目、查看当前配置、查看状态、重启服务、查看日志、配置或取消域名、更新/重装运行文件、数据库迁移、备份和卸载入口。

也可以提前带入域名和 HTTPS 参数，直接部署：

```bash
curl -fsSL https://raw.githubusercontent.com/wstimin/shiye-3xuigl-L3/main/install.sh | env DOMAIN=panel.example.com ENABLE_NGINX=yes ENABLE_HTTPS=yes CERTBOT_EMAIL=admin@example.com bash
```

服务器项目根目录执行：

```bash
bash install.sh
```

带域名和 HTTPS：

```bash
DOMAIN=panel.example.com ENABLE_NGINX=yes ENABLE_HTTPS=yes bash install.sh
```

一键卸载，默认保留数据库：

```bash
curl -fsSL https://raw.githubusercontent.com/wstimin/shiye-3xuigl-L3/main/uninstall.sh | bash
```

彻底卸载并删除默认数据库：

```bash
curl -fsSL https://raw.githubusercontent.com/wstimin/shiye-3xuigl-L3/main/uninstall.sh | env DELETE_DATABASE=yes bash
```

详细说明见 [DEPLOY.md](./DEPLOY.md)。

## 宝塔 / 1Panel

上传最新发布包并解压，在面板创建 Node.js 20.19+ 项目，工作目录指向 `package.json` 所在目录，以 `npm start` 启动，端口默认 3388。打开整站反向代理后的地址即可进入安装向导，填写数据库和管理员信息；完成后在面板重启项目即可进入正式网站。[完整安装与更新迁移说明](./DEPLOY.md#3-宝塔--1panel-网页向导与手动部署)。

## 手动部署

```bash
npm ci --include=dev
cp .env.example .env
npm run install:prod
npm prune --omit=dev
npm start
```

编辑 `.env` 时至少替换：

- `DATABASE_URL`
- `PUBLIC_WEB_URL`
- `SESSION_SECRET`
- `ENCRYPTION_KEY`
- `CARD_HASH_SECRET`
- `DEFAULT_ADMIN_PASSWORD`

生成 32 字节 base64 密钥：

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

## 常用命令

```bash
npm run dev:api
npm run dev:admin
npm run dev:user
npm run typecheck
npm run build
npm run deploy:check
npm run db:deploy
npm run install:check
```

## 访问入口

- 用户端：`/`
- 管理端：`/admin/`
- API：`/api`

## 节点业务

- 一个客户可以绑定多个不同服务节点，每个绑定记录都有独立的到期时间、流量限制和续费记录。
- 管理员绑定、解绑、删除节点和续费时，会按对应节点同步到远端 3x-ui。
- 用户端按节点单独续费；节点链接不明文展示，只提供复制按钮和基于真实节点链接生成的二维码。
- 系统每 10 分钟检查一次已到期且仍启用的用户节点，远端 3x-ui 停用成功后才更新本地状态；管理员也可以在概览页手动执行。
- 已停用或已到期的用户节点允许继续续费，续费成功后本地状态恢复为启用，并同步启用远端 3x-ui 客户端。

## 支付业务

本项目支付只用于用户充值余额。用户可输入任意充值金额，支付成功后系统增加用户余额，用户再使用余额去续费节点。

当前后台可配置并可发起下单的在线支付通道：易支付、BEpusdt、支付宝官方接口、微信支付 V2 Native 扫码。支付宝官方接口支持当面付扫码、PC 网站支付、手机网站支付，均只用于充值余额。支付回调地址格式：

```text
https://你的域名/api/payments/epay/notify
https://你的域名/api/payments/bepusdt/notify
https://你的域名/api/payments/alipay/notify
https://你的域名/api/payments/wechat/notify
```

支付宝官方通道需要配置 AppID、应用私钥、支付宝公钥，并在后台选择接口类型 `precreate`、`page` 或 `wap`；微信官方通道需要配置 AppID、商户号、V2 API 密钥。支付宝/微信官方通道必须使用公网可访问的完整回调地址，建议部署 HTTPS 域名并设置 `PUBLIC_WEB_URL`。

## 安全说明

- 3x-ui 密码和 Token 使用 `ENCRYPTION_KEY` 加密保存。
- `SESSION_SECRET`、`ENCRYPTION_KEY`、`CARD_HASH_SECRET` 生产环境必须使用强随机值。
- 安装后请修改默认管理员密码。
- 生产环境建议通过 Nginx 提供 HTTPS，只暴露 `80/443`。
- 备份时必须同时保留 MySQL 数据和 `.env`，否则加密字段无法恢复。

### 更新与网站迁移

安装后的管理后台新增「更新与迁移」。页面显示当前版本，点击「检测最新版」后才会出现手动更新按钮；更新校验发布包并保留原版本，通过检查后自动刷新。更新失败时主进度停止，回滚状态单独显示。

迁移时在旧站生成并下载 `.shiye` 备份；在新服务器安装相同或更新版本后，上传备份校验，停用旧站，再确认恢复。备份包括全部数据库记录、品牌设置及解密密钥；新服务器的地址、端口、数据库连接与后台路径保持新站配置。后台账号恢复为备份时的账号，恢复后需重新登录。远端 3x-ui/S-UI 面板本身不在备份中，不会重新创建入站或客户端。

此功能依赖 Linux/systemd 安装的独立维护服务。维护执行器和任务状态位于应用目录之外，网站重启不影响进度。开始维护前暂停新业务并等待在途操作完成，未完成的计费记录会阻止维护。备份在服务器保留 7 天，包含凭据，请及时下载并妥善保存。自建反向代理需允许备份上传；随安装程序生成的 Nginx 配置支持 2 GB 上传。
