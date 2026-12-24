# v0.5.13 实施与验证记录

## 实施

- 发布前 main：`43d7e7387b56e2976f244b1908ab0764b38024f1`，与 origin/main 一致，工作区干净。
- npm latest 和 GitHub 最新 Release 均为 0.5.12；本次发布合并的 PR #93、#94。
- 复用发布流程与包布局（KISS/DRY），不新增产品行为或依赖（YAGNI）。新规格按当前 .gitignore 约定只保留本地。

## 验证

- 本机 Node v24.14.1、pnpm 12.11.2。
- 使用 `npm version 0.5.13 --no-git-tag-version`，结构化比较确认 package.json 仅版本变化，锁文件未变。
- 完整 `pnpm lint`、`pnpm tsc --noEmit` 均退出 0；Browserslist 数据过期提示不影响检查结果。
- `pnpm exec vitest run --maxWorkers=1`：244 文件通过、2 文件跳过；2460 项通过、14 项跳过，退出 0，耗时 246.25 秒。
- `pnpm test:cli`：160 项通过、0 失败，退出 0。
- 本地日志 `/tmp/purplemux-v0.5.13-{lint,types,unit,cli}.log`。
- 文档链接、规格依赖路径与 `git diff --check` 通过；提交前远端 main 未推进，v0.5.13 标签不存在。


## 远端发布

- 发布提交 `b76dafd9bc54f96c875fadaad08e1affde6d2d16`，只更新 package.json 版本。
- 附注标签对象 `347bb611baca0e6b3f21f8aa4ce5afd7b84e2061`；远端解引用为发布提交，main 与标签已原子推送。
- [Actions 45163097579](https://github.com/stirp/purplemux-improved/actions/runs/45163097579) 的 check、publish-npm、github-release 均成功。
- 远端单元测试 2452 项通过、15 项跳过；CLI 测试 160 项通过、0 失败；冻结安装、静态检查、生产构建、标签校验及 provenance 发布成功。
- npm 于 2026-11-23 11:16:50 UTC 返回 HTTP 202；registry 正式公开时间为 2026-11-23 11:23:00.736 UTC（北京时间 19:23:00）。
- [GitHub Release v0.5.13](https://github.com/stirp/purplemux-improved/releases/tag/v0.5.13) 于 2026-11-23 11:17:06 UTC（北京时间 19:17:06）公开，非草稿、非预发布。
- 远端日志 `/tmp/purplemux-v0.5.13-ci-{check,publish}.log`。

## 正式包与限制

- 官方 registry 的 version、latest 均为 0.5.13，gitHead 与发布提交一致。
- 正式 tarball 下载成功，SHA-512 与 dist.integrity 一致；包含 1282 个条目，未发现 `.env*` 文件。
- package.json、LICENSE、两个 CLI、server-supervisor、process-lifecycle、autostart、离线 Skill、dist/server.js、standalone/server.js 和 tmux.conf 均存在。
- Node >=24、两个 bin、Koffi 2.15.2 符合约定；生产 dependencies 不含 electron-updater 或 lodash.isequal。
- 在临时目录运行两个 CLI 的 `--help` 和 `skill`，4 项检查退出 0 且无 stderr，Skill 输出与随包文件逐字节一致；使用测试端口和 token，不连接用户服务。
- 验证脚本 `/tmp/purplemux-v0.5.13-verify.py`，结果 `/tmp/purplemux-v0.5.13-verification.json`，正式包 `/tmp/purplemux-improved-0.5.13.tgz`。
- registry 等待期间遇到临时 TLS 读取失败，重试后成功；未重复发布或移动标签。
- 本地记录链接及 `git diff --check` 通过；记录按现有忽略约定留在本地。
- 未执行完整全局安装、浏览器或桌面实机验证，包和 CLI 验证不代表这些验收。
