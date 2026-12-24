---
page: p3-provider-capability-contracts
title: P3 Provider 能力小接口
status: DETAILED
created: 2026-12-21
updated: 2026-12-21
depends_on:
  - ../frontend-backend-plugin-system/spec.md
  - ../frontend-backend-plugin-system/detail/architecture.md
  - ../frontend-backend-plugin-system/detail/api.md
---

# P3 Provider 能力小接口

## 范围

将现有同时承担检测、启动、持久化、运行时快照和历史统计的 `IAgentProvider` 拆成可独立复用的能力接口。Claude 和 Codex 继续由宿主内置注册，现有行为、Provider ID、面板映射和持久字段保持不变。

本需求只建立宿主内部的能力边界，并为后续第三方 Provider 设计可审查的最小契约。它不开放第三方 Provider 安装，不改变插件清单，不迁移 Agent 状态机，不处理消息 renderer 或主侧栏替换。

## 目标

- Provider 消费方只依赖自己需要的能力，避免把完整 Provider 对象作为所有模块的隐式依赖。
- 会话检测和恢复启动分别可以复用同一组小接口，Claude 与 Codex 均通过现有实现满足接口。
- 注册表继续提供兼容的完整 Provider 查询，同时提供按能力查询的类型安全入口。
- 缺少能力时在宿主边界返回可诊断的 `PROVIDER_CAPABILITY_MISSING`，不能通过类型断言或默认 Claude 继续执行。
- 不改变现有 Provider 的运行结果、持久化格式、认证流程和错误语义。

## 能力契约

Provider 能力拆分为以下接口。

- `IAgentProviderIdentity`：ID、显示名、面板类型、进程匹配和会话 ID 校验。
- `IAgentSessionDetection`：检测活动会话、判断运行状态、订阅会话变化。
- `IAgentSessionLaunch`：构造恢复命令和启动命令。
- `IAgentSessionPersistence`：读写 Tab 中的会话 ID、JSONL 路径和摘要，并从路径提取会话 ID。
- `IAgentRuntimeInspection`：读取运行时快照、历史统计和安装登录预检。
- `IAgentWorkspaceIntegration`：可选写入工作区提示词。

`IAgentProvider` 保留为这些能力的组合类型，官方 Claude/Codex 对象继续实现组合类型，旧调用方可以继续使用完整查询。

## 行为与边界

### 会话检测场景

调用方通过 `getProviderCapability(id, 'sessionDetection')` 获取检测能力。

- 能力存在时，按原有 Provider 实现完成进程匹配后的运行状态和活动会话检测。
- Provider 未注册或不具备该能力时，返回 `PROVIDER_CAPABILITY_MISSING`。
- 检测失败沿用原有错误和空结果处理，不能自动切换到其他 Provider。

### 恢复启动场景

调用方通过 `getProviderCapability(id, 'sessionLaunch')` 获取启动能力。

- 能力存在时，按原有 Provider 实现构造恢复或启动命令。
- Provider 未注册或不具备该能力时，返回 `PROVIDER_CAPABILITY_MISSING`。
- 会话 ID 仍由调用方先用 identity 和 persistence 能力校验，不能由启动接口推断其他工作区或其他 Provider 的会话。

### 生命周期

能力接口是 Provider 注册对象的一部分。Provider 注册和注销仍由宿主生命周期管理。能力查询不创建进程、不启动会话、不修改布局，也不授予插件权限。

## 验收标准

1. `IAgentProvider` 由六个小接口组合而成，Claude 和 Codex 通过编译检查满足全部能力。
2. 会话检测调用链使用 `IAgentSessionDetection`，恢复启动调用链使用 `IAgentSessionLaunch`，测试可以分别提供最小 mock。
3. 注册表可以按能力查询，未注册或能力缺失返回稳定的 `PROVIDER_CAPABILITY_MISSING`。
4. 既有 Provider 相关单元测试、完整 TypeScript 检查、Lint 和生产构建通过。
5. 规格、任务和验证记录明确说明第三方 Provider、消息 renderer、主侧栏替换仍属于后续 P3 切片。

## 关联基线

- [前后端插件机制与用户界面定制](../frontend-backend-plugin-system/spec.md)
- [架构、参考依据与实施分期](../frontend-backend-plugin-system/detail/architecture.md)
- [清单、SDK、协议与存储](../frontend-backend-plugin-system/detail/api.md)
