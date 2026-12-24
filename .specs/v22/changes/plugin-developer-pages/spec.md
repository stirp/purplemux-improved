---
page: plugin-developer-pages
title: 项目独立 Pages 与插件开发指南
status: DETAILED
created: 2026-12-24
updated: 2026-12-24
depends_on:
  - ../../../v20/features/fork-platform/spec.md
  - ../frontend-backend-plugin-system/spec.md
  - ../p3-plugin-development-template/spec.md
  - ../p3-primary-sidebar/spec.md
  - ../p3-webview-message-renderers/spec.md
  - ../p3-message-renderer-review-fixes/spec.md
---

# 项目独立 Pages 与插件开发指南

> 这个项目的插件怎么写,有没有独立的文档? 请建立插件编写的文档, 并且设计项目独立的pages, 以达成项目运营的目的

## 范围

补充面向用户和开发者的中文入口。现有示例 README 各自介绍一个插件，新增 [开发指南](../../../../docs/plugin-development.md) 串起 API 0.1 预览版的实际开发流程。沿用 fork 标识、现有 Eleventy 工程、GitHub Pages 子路径和多语言站点。新增内容不替代插件契约，不修改宿主、信任流程、配置或插件包。不开放在线安装、市场、数据收集或自动执行示例。本次不部署。

## 验收标准

1. 中英文 README、站点首页及文档首页引导到独立内容。项目页 `/project/` 脱离登录和应用服务可访问，展示 Claude Code、Codex、Worktree、移动使用和扩展能力。提供源码启动、版本、反馈和贡献入口，区分示意和真实运行状态。
2. 项目页展示仓库六个可用示例，可按场景选择、查看源码、核对权限、后端和 SHA-256，下载同一构建的 `.pmux`。下载前说明本地信任风险。静态站不运行插件，未启用脚本时仍能阅读和下载。
3. `/plugins/` 由独立 Markdown 生成，提供可复现的最小插件、打包、安装、更新、回退、排错、扩展点与双端 RPC。明确已实现能力和权限边界，示例能通过宿主预检。
4. 两页有独立标题、摘要、规范地址和分享信息，支持桌面、窄屏和键盘导航。按 `/purplemux-improved/` 检查站内链接、锚点和资源。维护说明覆盖本地预览、示例更新和部署触发条件。
5. 构建与 Pages 工作流覆盖指南和示例的变动。上传前检查生成的正文、锚点、站内链接、下载文件和包预检结果。下载目录只允许收录的示例包，清单、视图和后端源码须与归档一致。中英文首页和入门文档的 Node 要求与仓库一致。验证静态构建、相关测试、完整类型检查、改动脚本和浏览器交互，分别记录本地证据及线上限制。
