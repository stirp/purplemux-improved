---
name: p3-webview-message-renderers
title: P3 第三方 Webview 消息 renderer 运行时
depends_on:
  - ../p3-message-renderer-contracts/spec.md
---

# P3 第三方 Webview 消息 renderer 运行时

把 `contributes.renderers` 从清单预检接入受限 Webview 运行时。第三方 renderer 由宿主选择、加载和回退，插件脚本不能进入宿主 React 树，也不能获得宿主 RPC、终端、文件、登录凭据或 DOM。

## 范围

- renderer 复用现有插件授权、版本校验、Webview 包和 iframe MessageChannel。
- renderer 只能声明并处理 `tool-result` 或 `tool-result.command`。
- 宿主向 renderer 传递受限的工具结果、presentation 和必要的消息元数据。
- renderer 只能返回文本、Markdown 或有界 block 结构，宿主校验后渲染。
- 用户可以在工作台设置中为每个 kind 选择一个 renderer。选择按工作台层级保存，缺失或不可用时使用官方 renderer。
- 加载失败、超时、插件停用、失去信任、版本变化和输出超限都回退官方 renderer。

## 边界

- 不允许返回 ReactNode、HTML、CSS、脚本或任意 DOM 描述。
- renderer view 必须是 `resource.kind: none`，不能绑定终端。
- renderer 不增加新的后端权限和 RPC 方法。
- 官方 renderer 始终可用，远程节点或 Webview 不可用时不能让时间线空白。

## 验收标准

1. 同一 renderer 可处理 Claude 和 Codex 产生的工具结果，宿主传入同一结构化上下文。
2. 用户选择会被保存并在窗口重载后恢复，插件缺失时自动回退官方实现。
3. iframe 只能通过受限 renderer 通道返回结构化结果，非法结果、异常和超时都回退官方实现。
4. payload 和结果有大小、数量和文本长度上限，超限不进入宿主渲染。
5. renderer view 的清单引用、activation 事件、资源类型和 kind 都在安装预检阶段校验。
6. 自动化测试覆盖成功渲染、失败回退、选择解析和清单拒绝。
