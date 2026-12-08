# v0.5.24 发布记录

- 发布基线：远端 main `64e4a633dde4f3b70bc1abdc895a889f46d9bb34`；npm latest 和 GitHub Release 均为 0.5.23。
- 基线 CI 失败：临时探针写入不存在的 `/tmp/pmux-review-probe/out2.txt`。探针还暴露输入状态误判，修正过程见[防重复需求](../duplicate-message-on-send/spec.md)验收 20。
- Node v24.14.1、pnpm 12.11.2；冻结安装、完整 lint 和 TypeScript 通过；输入检测与队列相关 96 项测试通过。
- 首次完整 `pnpm test` 与 lint、类型检查并行运行：2753 项通过、14 项跳过，`terminal-keys-ui` 的触摸测试在 5 秒超时，CLI 阶段未执行。单 worker 重跑全部单元测试 2754 项通过、14 项跳过；CLI 测试 175 项通过。之后补充一个 Context 伪装边界，最终代码相关 97 项测试、完整 TypeScript 和改动文件 ESLint 通过；最终提交仍由 GitHub Actions 执行完整测试。
- 最终代码生产构建成功，`git diff --check` 通过；版本变更仅涉及 package.json。提交前尚未创建标签或发布。

## 发布与正式包

- 发布提交 `84a373c7499ae40e01d2546f8ef8460a58a52f70`；附注标签 `v0.5.24` 指向该提交。
- [GitHub Actions 48042042742](https://github.com/stirp/purplemux-improved/actions/runs/48042042742) 的 check、publish-npm 和 github-release 全部成功；最终提交的远端单元测试及 175 项 CLI 测试通过。
- [GitHub Release v0.5.24](https://github.com/stirp/purplemux-improved/releases/tag/v0.5.24) 已公开，非草稿、非预发布。npm 发布携带 provenance，返回 HTTP 202；官方索引同步后 latest 为 0.5.24，gitHead 与发布提交一致。
- 从 npm 官方源下载正式包，SHA-512 与官方 integrity 一致，共 1315 项；包内容、两种 CLI 的帮助及离线 skill 检查通过。验证时 `registry.npmmirror.com` 仍为 0.5.23，镜像尚待同步。
- 正式包位于 `/tmp/pmux-release-0.5.24-npm/purplemux-improved-0.5.24.tgz`；未执行浏览器或桌面实机验收，也未重启或升级任何运行中的服务。
