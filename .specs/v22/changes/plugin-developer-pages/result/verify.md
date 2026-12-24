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
