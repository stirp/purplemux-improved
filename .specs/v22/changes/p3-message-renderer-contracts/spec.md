---
name: p3-message-renderer-contracts
title: P3 消息内容 renderer 契约
status: COMPLETED
depends_on:
  - ../frontend-backend-plugin-system/spec.md
  - ../p3-provider-capability-contracts/spec.md
---

# P3 消息内容 renderer 契约

## 目标

建立会话消息内容的稳定宿主入口，使同一种消息内容可以由不同 Agent 会话复用同一 renderer 选择和回退逻辑。首个实现切片覆盖工具结果，验证 Claude 和 Codex 的工具结果都能进入同一条 renderer 管线。

## 范围

- 宿主定义受限的消息 renderer kind 和上下文结构。
- 宿主提供可注册、可撤销、按 kind 查询的 renderer registry。
- 内置 renderer 保留现有工具结果的 Markdown、命令元数据、错误和原始内容行为。
- `tool-result` 和可识别命令结果 `tool-result.command` 进入统一解析入口。
- renderer 未注册、执行异常或输出超出限制时回落官方 renderer，不影响时间线其他条目。
- 清单可声明 `contributes.renderers`，校验 renderer ID、kind、view 引用和 activation 事件，为后续受限 Webview renderer 接入建立结构化协议。

## 边界

- 本切片不把第三方 React 组件注入宿主 React 树。
- 本切片不把任意 HTML、CSS、脚本或未校验 payload 交给宿主 renderer。
- 第三方 Webview renderer 的 grant、消息通道、用户选择界面和安装后的实际渲染仍需后续任务完成。
- 不改变工具结果解析规则、时间线排序、会话资源生命周期或终端关闭策略。

## 确定行为

1. `tool-result` 是所有工具结果的通用 kind。解析出至少一个 command block 时，宿主同时尝试 `tool-result.command`。
2. registry 按 kind 返回一个当前 renderer。注册同一 kind 的新 renderer 会拒绝覆盖，除非调用方先撤销原 owner。
3. registry 的注册和撤销都是幂等的。插件或内置功能卸载后，已卸载 renderer 不再被调用。
4. renderer 接收只读上下文，包含原始工具结果、受宿主限制的 presentation 和稳定 kind。renderer 不获得 RPC、文件、终端或 DOM 访问能力。
5. renderer 返回空值时允许宿主显示空内容。renderer 抛错或超出 payload 限制时隔离该调用并使用官方 renderer。
6. 未知 kind、未知 renderer 声明或插件停用均使用官方 renderer，不丢弃原始结果。
7. 桌面端、移动端、浏览器和 Electron 共享同一 registry 契约。几何布局由各自宿主组件负责。

## 验收标准

- [ ] registry 能注册、查询、拒绝冲突并撤销 renderer。
- [ ] Claude 和 Codex 产生的工具结果都能经由同一 `ToolResultContent` renderer 入口处理。
- [ ] renderer 缺失、抛错、超限时官方 renderer 仍可用。
- [ ] 清单中的 renderer 声明错误能返回具体结构化原因。
- [ ] 相关单元测试、TypeScript、Lint 和生产构建通过。
- [ ] 验证记录明确区分宿主 registry 已实现和第三方 Webview renderer 尚未实现。
