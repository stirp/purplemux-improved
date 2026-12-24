---
name: p3-message-renderer-review-fixes
title: P3 消息 renderer 评审问题修复
status: DETAILED
created: 2026-12-22
updated: 2026-12-22
depends_on:
  - ../p3-webview-message-renderers/spec.md
  - ../p3-message-renderer-contracts/spec.md
---

# P3 消息 renderer 评审问题修复

## 范围

修复 P3 消息 renderer 运行时评审发现的生命周期、响应式设备作用域、目标授权、测试和性能问题，并清理误纳入分支的临时探针文件。

本需求覆盖以下行为：

- renderer bridge 在组件清理、iframe 重载和启动失败后都能重新建立连接。
- bridge 的续期定时器在同步或异步清理路径中都安全可用。
- 工具结果的工作台设备作用域使用响应式、SSR 安全的移动端 hook。
- 无终端无资源视图只有在允许的面板或侧栏位置打开时才可省略 `tabId`。
- Zod 4 探针测试符合实际输出语义。
- 临时 `tmp-*` 调试目录不进入版本控制。
- renderer payload 体积检查避免每次渲染创建 `Blob`。

## 不变边界

- 保留官方 renderer 作为所有第三方 renderer 失败路径的回退。
- 不改变 renderer 输出协议、payload 限制值、插件授权协议和工作台选择存储格式。
- 不改变 `sidebar.primary`、`tab.views` 或面板位置的清单约束。
- 不执行 Git 提交、推送、分支操作或真实插件安装验收。

## 验收标准

1. renderer 组件清理后释放 bridge 引用，iframe 按新内容 hash 重载后能够重新连接。
2. bridge 的 `dispose` 在续期定时器尚未创建或已清理时不抛异常，启动失败不会留下续期定时器。
3. 工具结果通过 `useIsMobile` 获取设备作用域，SSR 首帧与窗口尺寸变化不会触发直接 `matchMedia` 渲染调用。
4. `verifyTarget` 对无 `tabId` 的视图仅放行面板停靠或 `sidebar.views`、`sidebar.primary`，纯 `tab.views` 视图必须拒绝。
5. Zod optional key 测试断言符合 Zod 4.3.6 的真实行为，临时调试文件被删除且 `tmp-*` 目录被忽略。
6. payload 体积检查保留 256 KiB 护栏和异常拒绝语义，同时避免每次调用都创建 `Blob`。
7. 相关单测、完整 TypeScript 检查、改动文件 ESLint、生产构建和差异格式检查通过。
