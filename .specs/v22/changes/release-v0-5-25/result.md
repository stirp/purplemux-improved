# v0.5.25 发布记录

## 发布前准备

- 发布基线：远端 main `ec9f4aaea581f21273a2204a7876789cd0f4afd2`；新增远程节点串联功能，关联规格见 [remote-node-chaining](../remote-node-chaining/spec.md)。npm 官方源 latest 为 0.5.24。
- 基线 [GitHub Actions 48202367633](https://github.com/stirp/purplemux-improved/actions/runs/48202367633) 的 check 通过。
- Node v24.14.1、pnpm 12.11.2；`pnpm install --frozen-lockfile`、完整 `pnpm lint`、`pnpm tsc --noEmit`、`pnpm build` 均通过。Lint 有 Browserslist 数据过期提示。
- `pnpm exec vitest run --maxWorkers=1`：279 个测试文件通过、1 个跳过；2860 项通过、14 项跳过。`pnpm test:cli`：175 项通过。
- 本轮未进行远程节点双实例或浏览器实机验收；现有功能规格的验证记录说明其覆盖范围。
- 当前尚未提交或发布，npm 正式包与 GitHub Release 待发布后验证。
