# 独立更新验收记录

2026-12-25，按[验收标准](../spec.md)在本地完成以下验证。

| 验收项 | 操作与结果 |
| --- | --- |
| 1. 发布和分发 | 用进程内临时 Ed25519 密钥执行 `node scripts/plugin-registry.mjs public-key` 和 `publish`，分别签发 GitHub 与自建 HTTPS 的 `0.2.0` 插件，宿主预检、验签及包摘要比对通过。`buildRegistry` 对 6 个官方包生成独立索引与目录，无密钥时生成空目录，保留下载。临时签名产物已移出 `_site` |
| 2. 策略和交互 | 真实设置组件在隔离工作区订阅 `studio.counter`，自动发现 `0.2.0`。浏览器验证锁定、手动检查、跳过、恢复、预检、升级及回退。另一次启动确认受限自动升级成功。搜索官方包 `team.workspace-overview`、预检并安装。刷新后第三方 `auto` 和官方 `notify` 策略分别保留。定时器测试验证六小时检查、断连取消及安全模式 |
| 3. 来源和完整性 | 单测覆盖鉴权与同源限制、客户端额外参数拒绝、首次官方目录匹配、来源、公钥、签名、包摘要、同版本换包、数值排序、平台和 API。模拟 DNS 和 HTTPS 验证混合私网地址、固定连接地址、GitHub 附件跳转、跨仓库拒绝、声明和实际大小限制 |
| 4. 安装与恢复 | 真实归档和临时 `workspaces.json` 验证手动升级 `0.1.0 → 0.2.0`，回退恢复 `0.1.0` 并锁定。安装与升级后保持停用。自动化用例覆盖配置迁移、依赖冲突、工作区例外、活动终端、任务拒绝、写入失败、旧修订和取消。失败注入使用模拟事务 |
| 5. 官网和窄屏 | 本地 Chromium 检查项目页、`plugins/#updates` 与插件预检在 320、375、768、1280 像素宽下无横向页面溢出。首次切换运行方式未立即刷新，改用 `change` 后验证含后端 2/6、仅前端 4/6，关键词和类型组合过滤为 0/6，并补充站点回归测试 |

## 自动化与构建

- `pnpm exec vitest run tests/unit/lib/plugin-*.test.ts tests/unit/lib/message-renderers.test.ts tests/unit/api/plugin-*.test.ts` 通过 106 项。
- `pnpm tsc --noEmit` 和 `pnpm exec eslint --no-ignore` 针对本次改动的 TypeScript、TSX 和 JavaScript 文件检查通过。11 份 `settings.json` 的 `pluginUpdates` 键集和通知占位符一致，当前数量见[渠道与跳过回归](#渠道与跳过回归)。
- `pnpm exec next build` 成功，生成 `/api/plugins/updates`。Turbopack 有一条 NFT 文件追踪范围警告，涉及 `next.config.ts`、`src/lib/plugins/extension-package.ts` 和 `src/pages/api/plugins/index.ts`。`pnpm build:server` 成功。未运行正式安装包打包和发布。
- `pnpm build:landing --quiet` 写入 355 个文件、复制 40 个文件。`node --import tsx --test tests/landing/plugin-pages.test.mjs` 在临时签名目录和空目录下分别通过 6 项。工作流 YAML 解析通过。
- 规格跟踪、文档相对路径与 `git diff --check` 检查通过。

## 验证边界

浏览器测试在本机回环地址使用临时主目录、真实组件、更新服务与归档存储。路由和 DNS、HTTPS 响应由本地测试装置提供，鉴权和同源逻辑通过单独的接口测试验证。未访问真实用户节点、真实远程更新源或生产发布凭据。未在 Electron、手机实机或跨节点环境执行升级。尚未触发 GitHub Actions 或线上 Pages 发布。上线前需按[站点维护指南](../../../../../docs/project-pages.md)配置 `PMUX_PLUGIN_SIGNING_KEY`，并通过独立渠道公布公钥。

## 2026-12-26 评审回归

| 验收项 | 本次验证 |
| --- | --- |
| 6. 视口和批量更新 | `pnpm exec vitest run tests/unit/lib/page-shell-viewport.test.ts` 在修正前因缺少翻译上下文失败 2/2。修正后与 `tests/unit/lib/plugin-management.test.ts` 合跑通过 12 项。五个自动安装依次发送修订号 0–4。模拟同步通知抢占刷新，修正前第二项携带旧修订号，修正后等待修订号 1。 |
| 7. 来源和依赖 | 实测 Zod 解析后补写渠道会改变序列化结果。`plugin-updates.test.ts` 验证两种第三方来源调整默认渠道仍可安装并保留用户渠道，同公钥同域变更索引路径仍会拒绝。依赖键序变化允许，版本变化拒绝自动安装。 |
| 8. 取消和失败恢复 | `plugin-update-download.test.ts` 覆盖请求前、DNS 等待、HTTPS 过程取消。`plugin-updates.test.ts` 验证最后一个读者取消、重试、活动终端拒绝和持久化失败。使用临时主目录及真实归档文件，模拟工作区写入失败，确认没有遗留新目录且已有归档不变。未清理历史目录。 |
| 9. 发布和文案 | 修正前临时签名列出六个 ID，含占位模板。`pnpm build:landing --quiet` 写入 355 个文件并复制 40 个。`node --import tsx --test tests/landing/plugin-pages.test.mjs` 通过 7 项，临时密钥签发五个索引，核对六个离线下载。PyYAML 解析并核对工作流触发路径。Node 核对各语言键集一致且均有 `{names}`。 |

`pnpm lint`、`pnpm tsc --noEmit`、改动脚本与 TS/TSX 的 `pnpm exec eslint --no-ignore`、`git diff --check` 和规格跟踪检查通过。ESLint 提示浏览器数据过期。未部署、未使用生产密钥或真实节点。未逐项列出的其他一般问题不计入验收。

最终按 CI 原命令运行 `pnpm test`，Vitest 3011 项通过、14 项跳过，CLI 175 项通过。此前全量运行中 `terminal-keys-ui.test.ts` 出现过 5 秒超时，该文件独立运行 10 项通过，`pnpm exec vitest run --maxWorkers=2` 及最终默认并发复跑均通过。未修改终端按键测试或超时设置。两份需求目录的 49 个文档相对链接均可解析。

## 2026-12-26 完整评审清单复核

| 评审项 | 本轮结果 |
| --- | --- |
| A1、B2、B3 | 撤去测试临时添加的 Provider 后，两项原始视口测试均复现 `useTranslations` 报错。修改监控钩子后原文件与 HEAD 一致，两项通过。组件用例核对通知插值、命名空间非字符串回退、五项连续安装和替换刷新。 |
| B1、C1、C3、C4 | 重跑更新、下载与归档测试，覆盖来源字段、渠道变更、依赖键序、取消传播和失败清理。B4–B7、B9 见[宿主兼容验收](../../plugin-host-compatibility/result/verify.md)。 |
| B8、C6、C8 | `pnpm build:landing --quiet` 写入 355 个文件，复制 40 个。`node --import tsx --test tests/landing/plugin-pages.test.mjs` 通过 7 项。临时签名排除模板，保留六个下载。解析工作流核对清单、归档、版本和 tsconfig 触发路径。逐字段核对 `unknownHost`、`disabled`、`officialKey`、`keyMismatch` 和通知占位符。 |
| C2、C7 | 预检测试区分缺失、循环、宿主及平台不兼容，设置界面测试确认不兼容和停用不显示缺依赖。真实 Node 检查语法，另以子进程事件模拟 `EPIPE` 早于关闭，验证语法错误 400、启动或输入故障 503、超时 504。 |
| C5 | 设置测试覆盖官方首次安装和订阅的空值、匹配公钥及提交值，并验证安装时错误公钥不可确认。服务端用临时密钥验证公钥不符时拒绝安装。带外公钥需发布者独立分发，无法自动确认用户粘贴的公钥来自何处。 |
| C9 | 在本机 Chromium 中渲染真实目录和策略组件，模拟节点请求。320 像素暗色界面下触发器高 40 像素，取消不发请求，确认发送 `auto`，切换 `beta` 保留策略。西班牙语最长选项曾超过菜单宽度，修正后五项均无水平溢出，菜单宽 247 像素。 |

`pnpm exec vitest run --maxWorkers=2` 通过 3016 项，跳过 14 项。`pnpm test:cli` 通过 175 项。`pnpm tsc --noEmit`、`pnpm lint`、改动文件 `pnpm exec eslint --no-ignore`、`pnpm build:server` 通过。Browserslist 提示数据过期。未连接真实旧节点、使用生产密钥、发布站点或触发远端 CI。

最终 `next build` 成功，生成 24 个静态页面和 `/api/plugins/updates`，报告两条同源的 Turbopack NFT 文件追踪范围警告，涉及 `next.config.ts`、`extension-package.ts` 和 `api/plugins/index.ts`。最终用默认并发复跑视口、插件管理、更新、语法、扩展、下载和更新 API 七个文件，60 项全部通过。规格跟踪、53 个本地文档链接及 `git diff --check` 通过。

## 渠道与跳过回归

2026-12-27，验收 13、14。

- Node 遍历 `messages/*/settings.json` 并比较 `Object.keys(pluginUpdates).sort()`，11 种语言各有 **31 个键**，全部为非空字符串，包含新增的 `stable`、`beta`，通知保留 `{names}`。
- `plugin-updates.test.ts` 验证跳过后自动和手动检查均不下载包，显式预检成功，错误摘要被拒，跳过标记保留。手动安装成功后清除标记。`plugin-management.test.ts` 覆盖状态、按钮和中文渠道选中值。
- 本机 Chromium 使用真实组件和模拟接口。320 像素暗色窗口显示「取消跳过」和「下载并预检」，直接完成 `check → preview → install`。菜单显示「稳定版」「测试版」，切换后显示「测试版」，请求值为 `beta`，页面宽度仍为 320 像素。
- `pnpm exec vitest run tests/unit/lib/page-shell-viewport.test.ts tests/unit/lib/plugin-*.test.ts tests/unit/api/plugin-*.test.ts` 通过 128 项。`pnpm tsc --noEmit` 和改动文件 `pnpm exec eslint --no-ignore` 通过。`pnpm build:landing --quiet`、`pnpm build:server` 成功，`node --import tsx --test tests/landing/plugin-pages.test.mjs` 通过 7 项。本轮未执行生产部署或连接真实更新源。
- `next build` 成功生成 24 个静态页面及插件 API，仍有两条涉及 `next.config.ts`、`extension-package.ts`、`api/plugins/index.ts` 的 Turbopack NFT 文件追踪范围警告。两份规格已跟踪，61 个本地文档链接和 `git diff --check` 通过。本轮未重跑全仓测试或远端 CI。
