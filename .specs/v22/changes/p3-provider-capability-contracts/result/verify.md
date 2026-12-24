# 验证记录

## 已执行

| 检查 | 结果 |
| --- | --- |
| `pnpm exec vitest run tests/unit/lib/provider-capabilities.test.ts tests/unit/lib/agent-provider-detection.test.ts tests/unit/lib/timeline-server-initial-delivery.test.ts` | 通过，24 项 |
| `pnpm exec eslint src/lib/plugins/rpc.ts src/lib/providers/types.ts src/lib/providers/registry.ts src/lib/providers/index.ts src/lib/providers/session-scan.ts src/lib/auto-resume.ts tests/unit/lib/provider-capabilities.test.ts` | 通过 |
| `pnpm tsc --noEmit` | 通过 |
| `pnpm lint` | 通过 |
| `pnpm tsc --noEmit`（完整检查复跑） | 通过 |
| `pnpm build` | 通过，Next.js、post-build 和 tsup 均完成 |
| `pnpm test` | 291 个文件通过，2962 项通过；1 个文件中的 2 项失败 |

## 失败项

`pnpm test` 的失败集中在既有 `tests/unit/lib/terminal-keys-ui.test.ts`。

- `cancels keyboard sorting without closing or changing the draft and blocks editing during a drag`
- `allows early swipes and short taps, cancels touch drags and can drag again`

两项均在测试默认 5 秒限制内超时。本次修改未触及 terminal keys、拖拽或触摸代码，Provider 定向测试和其余完整测试均通过。测试输出还包含 jsdom 对导航和 canvas 的既有未实现提示。

生产构建有 Turbopack 关于 `extension-package.ts` 动态文件追踪的既有 warning，构建仍成功。

## 范围限制

本记录只证明 Provider 小接口切片。没有执行第三方 Provider 安装、消息 renderer、主侧栏替换、物理设备或真实远程节点验收。
