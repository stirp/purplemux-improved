# v0.5.26 发布记录

## 发布前准备

- 发布基线：远端 main `be7be56dc2e64356b599ba71bc4d8990304fbbac`；npm 官方 latest 为 0.5.25。[插件化与界面定制](../frontend-backend-plugin-system/spec.md) 的后续阶段尚未全部完成。
- 本地检查时产品代码基线为 `b2de16399e8c6f6c5eb330196b0c31729b61bf70`；期间 main 新增的 `be7be56d` 仅添加历史发布文档。该最新 main 的 [GitHub CI 51529053209](https://github.com/stirp/purplemux-improved/actions/runs/51529053209) 通过。
- Node v24.14.1、pnpm 12.11.2；`pnpm install --frozen-lockfile`、`pnpm lint`、`pnpm tsc --noEmit`、`pnpm build` 通过。Lint 提示 Browserslist 数据过期。
- `pnpm exec vitest run --maxWorkers=2`：295 个测试文件通过、1 个跳过；2975 项通过、14 项跳过。`pnpm test:cli`：175 项通过。
- 构建提示插件安装接口触发 Turbopack 过宽文件追踪；本地 dry-run 包含额外源码和构建资源，检查未见 `.env`、密钥或规格文件，正式包仍待单独核验。
- 本轮未执行浏览器、Electron 或远程双节点实机验收；相关需求记录区分已有验收和未覆盖范围。
## 发布结果

- 发布提交 `f4c41cbe3d27de4964b6fa59c48a0ee2fbfd879e`，附注标签 `v0.5.26` 指向该提交。
- [GitHub Actions 51531558774](https://github.com/stirp/purplemux-improved/actions/runs/51531558774) 的 check、publish-npm 和 github-release 全部成功。npm 发布返回 HTTP 202；生成变更日志失败后工作流采用 GitHub 自动生成说明。
- [GitHub Release v0.5.26](https://github.com/stirp/purplemux-improved/releases/tag/v0.5.26) 已公开，非草稿、非预发布。
- npm 官方索引同步后 `latest` 为 0.5.26，`gitHead` 与发布提交一致；国内 npm 镜像查询同样返回 0.5.26。从官方源下载正式包，SHA-512 与官方 integrity 一致，校验 2394 个包条目、必要文件与两个 CLI 的帮助入口通过。包内未发现 `.env`、密钥或规格文件；由于构建追踪范围过宽，standalone 中包含 742 项源码文件。
