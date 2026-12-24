# 实施记录

## 变更入口

- `src/lib/providers/types.ts`
  - 将完整 `IAgentProvider` 拆成 identity、session detection、session launch、session persistence、runtime inspection 和 workspace integration 六个能力接口。
  - 保留 `IAgentProvider` 作为六个能力的组合类型，Claude/Codex 现有实现和调用方兼容。
- `src/lib/providers/registry.ts`
  - 增加按能力查询的 `getProviderCapability`。
  - 能力查询运行时校验方法集合，避免缺少能力时通过默认 Provider 继续执行。
  - 增加测试和生命周期使用的 `unregisterProvider`。
- `src/lib/providers/session-scan.ts`
  - 会话检测和运行状态扫描改用 `sessionDetection` 小接口。
- `src/lib/auto-resume.ts`
  - 恢复命令构造改用 `sessionLaunch` 小接口。
- `src/lib/plugins/rpc.ts`
  - 增加结构化错误码 `PROVIDER_CAPABILITY_MISSING`。
- `tests/unit/lib/provider-capabilities.test.ts`
  - 覆盖最小检测 mock、能力缺失和 Provider 不存在。

## 设计取舍

本批只拆分宿主内部 Provider 能力边界，未把第三方 Provider 接入外部插件清单。这样可以先验证小接口能被会话检测和恢复启动两个独立场景复用，同时保持现有 Agent 状态机和 Provider 兼容字段不变。
