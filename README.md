# 家庭资产统计系统

一个部署在 Cloudflare Workers 上的家庭资产账本：按成员、账户记录每次资产快照，自动计算家庭总资产、趋势曲线和目标完成度，并支持导出与坚果云自动备份。

## 功能

- **资产总览**：家庭总资产、环比变化、目标完成度、成员占比、资产趋势图（ECharts）
- **记一笔**：按成员录入各账户余额，负债类账户自动按负数计入总资产
- **历史记录**：按成员和日期查看、编辑、删除历史快照
- **账户 / 成员管理**：随时新增、停用；已产生历史记录的账户会被归档而非删除，保证历史数据完整
- **数据导出**：一键导出 CSV（Excel 可打开）或完整 JSON 备份
- **坚果云备份**：每月 10 日 09:00（北京时间）自动同步一次，也可在设置页手动触发；固定文件名覆盖，始终只保留最新一份
- **口令登录**：单个应用口令 + HMAC 签名会话 Cookie，30 天有效

## 技术栈

| 层 | 选型 |
| --- | --- |
| 运行时 | Cloudflare Workers |
| 后端框架 | Hono |
| 数据库 | Cloudflare D1 (SQLite) |
| 前端 | React 19 + Vite 6 + Tailwind CSS v4 + ECharts |
| 前端托管 | Workers Static Assets |
| 定时任务 | Cloudflare Cron Triggers |

## 目录结构

```
src/
├── worker/              # 后端（Worker 入口）
│   ├── index.ts         # 路由、鉴权、Cron 入口
│   ├── db.ts            # 快照/账户/成员的读写与看板聚合
│   ├── export.ts        # JSON / CSV 导出数据构造
│   ├── jianguoyun.ts    # 坚果云 WebDAV 同步
│   └── auth.ts          # 会话签名与校验
├── client/              # 前端（React）
│   ├── App.tsx          # 页面框架与标签切换
│   ├── api.ts           # 接口封装
│   └── components/      # 看板、录入手单、历史、设置、登录
└── shared/types.ts      # 前后端共享类型
migrations/              # D1 建表与初始数据
wrangler.toml            # Worker、D1、Cron 配置
```

## 本地开发

需要 Node.js 20+。

```bash
npm install

# 初始化本地 D1
npm run db:migrate:local
npm run db:seed:local      # 可选：导入初始账户与历史数据

cp .dev.vars.example .dev.vars   # 填入 APP_PASSCODE 等本地变量
npm run dev                      # 构建前端 + wrangler dev (127.0.0.1:8787)
```

只调前端时可另开一个终端跑 `npm run dev:client`（Vite，5173 端口，`/api` 会代理到 8787）。

其他命令：

```bash
npm run typecheck   # 前后端 TypeScript 检查
npm run build       # 只构建前端到 dist/client
```

## 环境变量

线上通过 `wrangler secret put <NAME>` 设置（加密存储，不进仓库），本地写在 `.dev.vars`。

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `APP_PASSCODE` | 是 | 网页登录口令；未设置时所有接口返回 500 |
| `SESSION_SECRET` | 否 | 会话签名密钥；不设则由口令派生 |
| `JIANGUOYUN_USERNAME` | 同步必需 | 坚果云登录邮箱 |
| `JIANGUOYUN_PASSWORD` | 同步必需 | 坚果云**应用密码**（非网页登录密码） |
| `JIANGUOYUN_DIR` | 否 | 备份目录，默认 `家庭资产备份` |

坚果云应用密码获取：坚果云网页版 → 账户信息 → 安全选项 → 添加应用密码。

## 部署

```bash
npx wrangler login

# 首次：创建 D1 并初始化远程表结构
npx wrangler d1 create family-assets-db          # 把返回的 database_id 写入 wrangler.toml
npm run db:migrate:remote
npm run db:seed:remote                           # 可选

# 配置密钥
npx wrangler secret put APP_PASSCODE
npx wrangler secret put JIANGUOYUN_USERNAME
npx wrangler secret put JIANGUOYUN_PASSWORD

npm run deploy
```

`npm run deploy` = `vite build` + `wrangler deploy`，会同时上传静态前端、Worker 代码和 `wrangler.toml` 里的 Cron 触发器。绑定自定义域名时取消 `wrangler.toml` 中 `routes` 的注释。

## 坚果云备份

- **定时**：`wrangler.toml` 中 `crons = ["0 1 10 * *"]`，即每月 10 日 01:00 UTC / 09:00 北京时间
- **手动**：设置页顶部「立即同步到坚果云」按钮，走 `POST /api/sync`
- **上传内容**：`family-assets-backup.json`（完整备份）与 `family-assets-backup.csv`（表格），每次同步覆盖同名文件，只保留最新一份；JSON 内的 `exportedAt` 记录生成时间
- **状态**：同步时间、结果与错误信息存在 `settings` 表，设置页会展示；失败不会影响定时任务继续执行

备份目录结构：

```
坚果云 / 家庭资产备份 /
├── family-assets-backup.json
└── family-assets-backup.csv
```

## API

除 `/api/auth/*` 外，所有 `/api/*` 接口都需要登录会话。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/auth/me` | 当前登录状态、服务端是否配置口令 |
| POST | `/api/auth/login` | 口令登录，签发会话 Cookie |
| POST | `/api/auth/logout` | 退出登录 |
| GET | `/api/dashboard` | 看板数据（总资产、趋势、成员汇总） |
| GET | `/api/meta` | 成员、账户、系统设置 |
| GET | `/api/snapshots?memberId=` | 快照列表（可按成员过滤） |
| GET | `/api/snapshots/latest/:memberId` | 指定成员最新快照 |
| POST | `/api/snapshots` | 新增快照 |
| PUT | `/api/snapshots/:id` | 修改快照 |
| DELETE | `/api/snapshots/:id` | 删除快照 |
| POST/PUT/DELETE | `/api/accounts`、`/api/accounts/:id` | 账户增改删（有历史引用时改为停用） |
| POST/PUT | `/api/members`、`/api/members/:id` | 成员增改 |
| PUT | `/api/settings` | 修改系统名称与目标金额 |
| GET | `/api/export?format=json\|csv` | 下载全量备份 |
| GET | `/api/sync/status` | 坚果云同步状态 |
| POST | `/api/sync` | 立即同步到坚果云 |

## 数据表

- `members`：家庭成员（名称、颜色、排序、是否启用）
- `accounts`：资金账户（名称、类别、颜色、排序、是否启用）
- `snapshots`：某成员某日的一条记录，`total_amount` 为各账户合计
- `snapshot_items`：快照明细，`(snapshot_id, account_id)` 唯一
- `settings`：键值配置，含系统名称、目标金额、最近同步状态
