# 插件兼容性本地验收

2026-12-25，按[规格](../spec.md)进行验收。

| 条目 | 验证结果 |
| --- | --- |
| 1. 声明和旧包 | 验证 `0.5.9` 与 `0.5.10` 数值排序、下界包含、上界排除、空区间及错误格式。原有前端包缺少宿主声明时可验签和预检，受限自动升级返回 `review`，不发布归档 |
| 2. 版本选择 | 模拟 `0.5.25`、`0.5.26`、`0.6.0` 三种节点，同一索引分别得到无兼容版、`1.1.0`、`1.2.0`。签名被改动或合法签名与归档声明不一致均失败。预下载、自动升级、直接提交预检和安装均不能绕过范围检查 |
| 3. 节点与持久化 | 验证管理接口报告构建版本、客户端伪造 `host` 返回 400、离线归档预检报错、不兼容的已存记录仍可读、依赖解析及启用和回退受阻 |
| 4. 市场 | 本地 Chromium 使用临时主目录、真实设置组件和更新服务，通过测试装置让节点报告并按 `0.5.25`、API `0.1.0` 执行。订阅 `studio.counter` 后开启受限自动升级。官方模板 `0.1.1` 和第三方新版 `0.2.0` 均要求 `>=0.5.26`，页面显示节点、API 和要求，无预检按钮。模拟网络日志只有索引和目录请求，无包请求。落盘仍为 `0.1.0`。组件测试将快照切至 `0.5.26` 后恢复预检入口 |
| 5. 官网和布局 | 官网显示项目 `0.5.26` 和 API `0.1.0`，模板展示最低版本，五个旧包标注未声明。应用和官网在 320、375、768、1280 像素宽的页面横向溢出均为 0。11 种语言的更新文案键集一致，当前数量见[渠道与跳过回归](../../plugin-independent-updates/result/verify.md#渠道与跳过回归) |

## 命令和边界

- `pnpm exec vitest run tests/unit/lib/plugin-*.test.ts tests/unit/lib/message-renderers.test.ts tests/unit/api/plugin-*.test.ts` 通过 114 项。`pnpm tsc --noEmit` 和 `pnpm exec eslint --no-ignore` 对本次修改的脚本和 TS/TSX 文件检查通过。
- `pnpm build:landing --quiet` 写入 355 个文件，复制 40 个文件。`node --import tsx --test tests/landing/plugin-pages.test.mjs` 在空目录和临时签名目录下均通过 7 项。工作流 YAML 解析通过。测试签名产物已移出 `_site`，恢复空索引。
- `pnpm exec next build`、`pnpm build:server` 成功。Turbopack 仍报告一条 NFT 文件追踪范围警告，链路为 `next.config.ts`、`src/lib/plugins/extension-package.ts` 和 `src/pages/api/plugins/index.ts`。
- 规格跟踪、本地文档链接和 `git diff --check` 通过。

旧节点验证使用当前代码模拟旧版本号，未安装历史发行版。未访问生产插件源、部署 Pages 或修改真实节点，未做跨节点实机或 Electron 验证。未声明宿主范围的旧包需要人工判断，发布工具默认生成单版本索引，多版本回选通过构造的版本列表验证。

## 2026-12-26 评审回归

- 验收 6。修复前 `~0.1.0` 在 API `0.1.1`、`>=0.5.26` 在宿主 `0.5.27-beta.0` 分别返回不兼容。`tests/unit/lib/plugin-updates.test.ts` 覆盖补丁上下界、跨主次版本、预发布与稳定版本顺序、非法预发布标识、构建元数据及服务端依赖校验。
- 验收 7。`tests/unit/lib/plugin-management.test.ts` 覆盖缺失 `host`、已知不兼容和恢复兼容时的预检、订阅、启用与回退。`agent-browser` 在本机 Chromium 加载独立 `PluginCatalog` 组件和模拟目录，确认目标节点请求头为 `fixture`。缺少 `host` 时显示 `—` 并保留预检和订阅，`0.5.25` 隐藏两项操作，`0.5.27-beta.0` 搭配 API `0.1.2` 恢复两项操作。未调用真实旧版节点。
- `pnpm exec next build` 与 `pnpm build:server` 成功。最终构建仍有一条 Turbopack NFT 文件追踪范围警告。检查 `.next/static` 的 126 个 JavaScript 文件，设置对话框保留 `0.5.26`，未命中 `pluginApiVersion`、项目描述或 `prepublishOnly`。类型检查、ESLint、全量测试及站点验证见[独立更新回归记录](../../plugin-independent-updates/result/verify.md)。

## 2026-12-26 完整评审清单复核

- B4、B5。三态单测和 `plugin-management.test.ts` 通过。旧节点提示由目标节点检查，取代此前的 `—`。本机 Chromium 复核模拟节点，版本缺失时有预检入口，`0.5.25` 隐藏，`0.5.27-beta.0` 和 API `0.1.2` 恢复。启用、回退和首次订阅的旧节点行为由组件测试验证。
- B6、B7。补丁下限和预发布边界测试通过。预发布节点按版本顺序比较稳定端点，不允许低于最低稳定版的同号预发布构建。
- B9。别名在 Vitest、`node --import tsx`、Next 和 tsup 下均可解析。生产构建的 126 个客户端 JS 文件中包含版本号，未命中项目描述、`pluginApiVersion` 或 `prepublishOnly`。隔离组件的 esbuild 输入也未包含根清单。最新翻译键数及全量命令见[独立更新验收](../../plugin-independent-updates/result/verify.md)。

## 2026-12-27 旧客户端互操作

- 验收 8。用 `git show HEAD:src/lib/plugins/extensions.ts` 读取旧版源码并用 esbuild 在内存加载，旧 `extensionSnapshot` 拒绝 `host`、`subscription` 以及当前和回退版本中的 `updates`、`engines.purplemux`。转换后的快照和预检结果分别通过旧 `extensionSnapshot` 和 `releaseSchema`，新解析器也接受旧响应，原始状态深比较不变。
- `tests/unit/api/plugin-updates.test.ts` 覆盖默认格式、`format=2`、当前与回退版本、无法表示的 API 声明和原记录不变。`tests/unit/lib/plugin-management.test.ts` 验证新客户端带参数并可读取无 `host` 响应。未启动历史版本浏览器或真实跨节点服务。自动化命令见[渠道与跳过回归](../../plugin-independent-updates/result/verify.md#渠道与跳过回归)。
