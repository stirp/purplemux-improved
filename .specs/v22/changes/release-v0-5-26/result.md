# v0.5.26 发布记录

## 发布前准备

- 发布基线：远端 main `be7be56dc2e64356b599ba71bc4d8990304fbbac`；npm 官方 latest 为 0.5.25。[插件化与界面定制](../frontend-backend-plugin-system/spec.md) 的后续阶段尚未全部完成。
- 本地检查时产品代码基线为 `b2de16399e8c6f6c5eb330196b0c31729b61bf70`；期间 main 新增的 `be7be56d` 仅添加历史发布文档。该最新 main 的 [GitHub CI 51529053209](https://github.com/stirp/purplemux-improved/actions/runs/51529053209) 通过。
- Node v24.14.1、pnpm 12.11.2；`pnpm install --frozen-lockfile`、`pnpm lint`、`pnpm tsc --noEmit`、`pnpm build` 通过。Lint 提示 Browserslist 数据过期。
- `pnpm exec vitest run --maxWorkers=2`：295 个测试文件通过、1 个跳过；2975 项通过、14 项跳过。`pnpm test:cli`：175 项通过。
- 构建提示插件安装接口触发 Turbopack 过宽文件追踪；本地 dry-run 包含额外源码和构建资源，检查未见 `.env`、密钥或规格文件，正式包仍待单独核验。
- 本轮未执行浏览器、Electron 或远程双节点实机验收；相关需求记录区分已有验收和未覆盖范围。
- 当前尚未发布，npm 正式包与 GitHub Release 待验证。
