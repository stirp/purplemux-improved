# 项目站维护

项目站沿用仓库的 Eleventy 构建与 GitHub Pages 工作流。只发布静态内容，浏览项目和下载示例无需运行 purplemux-improved 服务。

## 预览和检查

在仓库根目录使用 Node.js 24 和项目指定的 pnpm 版本。只维护站点时可跳过应用的安装脚本。

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm dev:landing
```

打开 [项目主页](http://localhost:8181/purplemux-improved/project/) 或 [插件开发指南](http://localhost:8181/purplemux-improved/plugins/)。链接包含仓库前缀。在另一个终端执行下面的检查前，先停止预览，避免两个进程同时写入 `_site`。

```bash
pnpm build:landing
node --import tsx --test tests/landing/plugin-pages.test.mjs
```

## 内容维护

| 目的 | 编辑入口 | 检查重点 |
| --- | --- | --- |
| 介绍新能力、调整启动方式和反馈入口 | [项目主页](../landing-src/project.njk) | 首屏场景是示意数据。版本与发布状态以仓库发布记录为准 |
| 更新 API 或教程 | [插件开发指南](./plugin-development.md) | [指南模板](../landing-src/plugins.njk)读取 Markdown。修改标题锚点时同步目录，代码片段按顺序试跑 |
| 增加或更新示例 | [示例目录](../examples/) 与项目主页的 `examples` | 运行对应的 `node examples/<目录>/pack.mjs`，连同源码交付归档。文件名在所有示例中保持唯一。卡片从包内读取清单，按包的实际字节计算校验值 |
| 调整导航、样式和站点地址 | [公共布局](../landing-src/_includes/layouts/project.njk)、[样式](../landing-src/project.css)、[站点配置](../landing-src/_data/site.js) | 检查桌面、手机、键盘、分享信息及 GitHub Pages 子路径 |

展示插件前先审阅前后端源码、权限和构建结果。`examples/*/*.pmux` 会被复制到下载目录，不能放私有包、凭据或未经审核的产物。发布检查会拒绝未收录的包，并对照源码检查包内的清单、脚本及独立样式文件。页面只提供文件下载，安装和信任由用户在宿主完成。

## 发布与运营

[部署工作流](../.github/workflows/deploy-landing.yml)使用 GitHub Actions 发布 `_site`。仓库的 Pages 来源需设为 GitHub Actions。`main` 上的站点源码、指南、示例目录、Eleventy 配置、站点检查或部署工作流变更会触发构建，也可手动触发。修改示例源码时需要重新打包。检查未通过时工作流会在上传前停止。

发布后从工作流给出的地址进入 `project/` 和 `plugins/`，检查下载与授权信息。每次发布新版时核对启动命令、API 兼容范围和示例。维护者可从 Issues 收集复现步骤，将常见问题补入指南，并通过 Pull Request 审核新的示例。新增的两个页面没有接入第三方分析服务。
