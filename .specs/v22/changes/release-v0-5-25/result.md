# v0.5.25 发布记录

## 发布前准备

- 发布基线：远端 main `ec9f4aaea581f21273a2204a7876789cd0f4afd2`；新增远程节点串联功能，关联规格见 [remote-node-chaining](../remote-node-chaining/spec.md)。npm 官方源 latest 为 0.5.24。
- 基线 [GitHub Actions 48202367633](https://github.com/stirp/purplemux-improved/actions/runs/48202367633) 的 check 通过。
- Node v24.14.1、pnpm 12.11.2；`pnpm install --frozen-lockfile`、完整 `pnpm lint`、`pnpm tsc --noEmit`、`pnpm build` 均通过。Lint 有 Browserslist 数据过期提示。
- `pnpm exec vitest run --maxWorkers=1`：279 个测试文件通过、1 个跳过；2860 项通过、14 项跳过。`pnpm test:cli`：175 项通过。
- 本轮未进行远程节点双实例或浏览器实机验收；现有功能规格的验证记录说明其覆盖范围。
## 发布结果

- 发布提交 `f3f70f011da2f884a77f06b0008f31f4f71e7f90`；附注标签 `v0.5.25` 指向该提交。
- [GitHub Actions 48207511592](https://github.com/stirp/purplemux-improved/actions/runs/48207511592) 的 check、publish-npm 和 github-release 均成功；npm 发布返回 HTTP 202。
- [GitHub Release v0.5.25](https://github.com/stirp/purplemux-improved/releases/tag/v0.5.25) 已公开，非草稿、非预发布。变更日志生成失败，工作流使用 GitHub 自动生成的说明。
- 发布后多次检查 npm 官方源：latest 仍为 0.5.24，0.5.25 的版本元数据和安装包请求均返回 404。发布请求已被接受，但公开可用性尚未确认；因此正式包的 gitHead、SHA-512、包内容及 CLI 验证尚未执行。不得将工作流成功等同于包已可安装。
