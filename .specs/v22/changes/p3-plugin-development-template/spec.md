---
name: p3-plugin-development-template
title: P3 插件开发模板与示例
depends_on:
  - ../p3-webview-message-renderers/spec.md
  - ../p3-primary-sidebar/spec.md
---

# P3 插件开发模板与示例

补充可复制的外部插件开发模板，以及 message renderer 和 primary sidebar 的最小可运行示例，确保公开示例只使用宿主已经实现的能力。

## 验收标准

1. 模板包含最小清单、Webview bootstrap、打包脚本、README 和 `.pmux` 产物生成说明。
2. renderer 示例声明 `contributes.renderers`，使用结构化输出 API，不调用宿主 RPC。
3. primary sidebar 示例声明 `contributes.sidebar.primary`，说明核心入口仍由宿主保留。
4. 示例文档说明信任、权限、平台、版本和失败回退边界。
5. 示例打包脚本不依赖仓库运行时模块，能在 Node.js 24 以上执行。
