# 验证记录

2026-12-24，本地 Node.js 24.14.1。按[需求规格](../spec.md)逐项核对。

| 验收项 | 操作与结果 |
| --- | --- |
| 1. 发现和使用 | 核对中英文 README 和四个生成的首页入口。`pnpm dev:landing --quiet` 在 `localhost:8181/purplemux-improved/` 独立预览。Chromium 中用方向键及点击切换三种场景 |
| 2. 示例 | 临时目录排除原包后运行六个 `pack.mjs`，输出与仓库归档逐字节一致，`inspectPackage` 与 `checkBackend` 通过。桌面下载概览，移动视口下载终端工具，两个文件分别经 `cmp` 比对一致 |
| 3. 教程 | 提取指南代码块，在临时目录执行打包脚本。基础版及清零版通过宿主预检。JSDOM 点击两次显示 2，注册并触发清零命令后显示 0。RPC 示例通过后端语法检查，用模拟上下文返回工作区名称和会话数，拒绝非空输入 |
| 4. 页面 | `agent-browser` 使用 Chromium 检查 320、375、768、920、1280、1440 像素宽的两个页面，均只有一个主标题，整页横向溢出为 0。复查指南 RPC 锚点、下载跳转、6 张卡片和终端权限详情。首次跨页检查取到旧文档，滚动到链接并等待导航后复查通过 |
| 5. 发布检查 | `pnpm build:landing --quiet` 写出 355 个文件、复制 40 个文件。`node --import tsx --test tests/landing/plugin-pages.test.mjs` 两项通过，覆盖正文、锚点、链接、包清单与源码一致性、权限、哈希和预检。工作流 YAML 解析通过 |

首轮构建发现异步短代码在模板变量中产生空正文，改用 `renderContent` 直接渲染 Markdown，重新检查生成内容并加入回归测试。

- `pnpm exec vitest run tests/unit/lib/plugin-*.test.ts tests/unit/lib/message-renderers.test.ts tests/unit/api/plugin-rpc.test.ts` 通过 87 项。
- `pnpm tsc --noEmit` 通过。站点默认被 ESLint 忽略，使用 `pnpm exec eslint --no-ignore eleventy.config.js landing-src/_data/site.js tests/landing/plugin-pages.test.mjs` 检查通过。
- `git diff --check`、规格跟踪检查和本地文档路径检查通过。

未在用户节点安装或授权插件，未用真实移动设备或 Electron 验收。未改变应用代码，构建范围为静态站点。未触发线上部署，未核验 GitHub Pages 仓库设置、外部链接或线上访问状态。

## 2026-12-25 官网入口与插件能力

| 验收项 | 本地检查和结果 |
| --- | --- |
| 6. 多语言导航 | `pnpm build:landing --quiet` 生成 355 个文件、复制 40 个文件。`node --import tsx --test tests/landing/plugin-pages.test.mjs` 通过 4 项，包含 11 种语言的首页、页脚、手册首页和快速开始页，项目导航、指南锚点与 6 个示例包 |
| 6. 浏览器 | `pnpm dev:landing --quiet` 和 `agent-browser` 使用 Chromium，仅允许本地资源。11 种首页分别在 320、375、768、1024、1280、1440 像素宽验证两个入口位于首屏、未被固定导航遮挡。除 1024 外的五档宽度实测中文首页 Tab、Enter 进入指南、三个新增目录锚点和英文首页进入示例区。375 像素宽从快速开始页抽屉成功进入指南 |
| 7. 插件说明 | 对照 `slotCatalog`、`panels`、`server.ts`、工作台和插件设置实现。产物测试将帮助视图、清零命令、设置和两个设置入口合并到计数器，宿主预检得到默认值 `step = 1`。另用指南中的脚本片段组合两个视图并通过 `inspectPackage`，JSDOM 模拟步长 3，点击两次得到 6，清零得到 0。帮助标签显示说明且未注册清零命令 |

首次键盘跳转后工具等待 URL 通配符超时，实际已进入指南。窄屏连续点目录时第二个链接已滚出视口。改为等待页面元素、将目标滚入视口后点击并核对实际 URL 和标题位置，五档复测通过。拆短配置示例后，1440 像素宽下该代码块横向溢出为 0。

- `pnpm exec vitest run tests/unit/lib/plugin-*.test.ts tests/unit/lib/message-renderers.test.ts tests/unit/api/plugin-rpc.test.ts` 通过 87 项。
- `pnpm tsc --noEmit`、`pnpm exec eslint --no-ignore landing-src/_data/i18n.js landing-src/_data/site.js tests/landing/plugin-pages.test.mjs`、`git diff --check`、规格文件跟踪和本地 Markdown 链接检查通过。
- 本次验证仅覆盖本地静态站、宿主预检和模拟视图。未在实际工作区安装或启用示例，未做手机实机、Electron 或线上部署验证。
