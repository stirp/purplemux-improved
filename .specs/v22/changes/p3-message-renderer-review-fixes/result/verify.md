# 验证结果

状态：自动化验证通过，真实插件安装验收沿用 P3 原有计划由用户执行。

## 定向验证

- `pnpm exec vitest run tests/unit/lib/tool-result-content.test.ts tests/unit/lib/message-renderers.test.ts tests/unit/lib/extension-target.test.ts tests/unit/lib/zt.test.ts`
  - 29 个测试通过。
- 改动文件 ESLint 通过。

## 完整验证

- `pnpm exec vitest run --maxWorkers=1`
  - 296 个测试文件，其中 293 个通过、1 个跳过。
  - 2,975 个测试项通过，14 个跳过。
- `pnpm test:cli`
  - 175 个测试全部通过。
- `pnpm tsc --noEmit`
  - 通过。
- `pnpm lint`
  - 通过。
- `pnpm build`
  - 通过，Next.js、standalone post-build 和 tsup server bundle 均完成。
  - 构建仍报告既有的 Turbopack NFT 动态文件追踪警告，未阻止构建。
- `git diff --check`
  - 通过。
- `git ls-files --error-unmatch` 已确认本需求的 `spec.md` 和 `task.md` 在 Git 索引中可追踪。
- `tmp-zcheck/t1.mjs` 已删除，`git check-ignore --no-index` 确认 `tmp-*` 规则生效。

## 运行说明

首次使用默认并行配置运行 `pnpm test` 时，两个既有终端压力/UI 测试因并行资源争用失败。随后单独串行运行 `terminal-keys-ui.test.ts` 和 `terminal-write-queue.test.ts` 均通过，并以 `--maxWorkers=1` 完成全量 Vitest。该并行失败没有复现到本次修改涉及的测试文件。
