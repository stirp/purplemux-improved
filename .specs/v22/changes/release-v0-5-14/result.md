# v0.5.14 实施与验证记录

## 实施

- 发布前 main：`30c190d2bb9216a8c52f4c1fee350dfaff9912e0`，与 origin/main 一致，工作区干净，无中断的发布任务。
- npm latest、GitHub 最新 Release 和包版本均为 0.5.13；本次发布合并的 PR #95，修正更新下载子进程的 cwd。
- 复用发布流程与包布局（KISS/DRY），不新增产品行为或依赖（YAGNI）；新规格按 .gitignore 约定只保留本地。

## 验证

- 本机 Node v24.14.1、pnpm 12.11.2。
- `npm version 0.5.14 --no-git-tag-version` 更新版本，结构化比较确认 package.json 仅版本变化、锁文件未变。
- 完整 `pnpm lint`、`pnpm tsc --noEmit` 均退出 0。
- `pnpm exec vitest run --maxWorkers=1`：244 文件通过、2 文件跳过，2460 项通过、14 项跳过，退出 0，耗时 246.27 秒；jsdom 导航未实现提示未导致测试失败。
- `pnpm test:cli`：160 项通过、0 失败，退出 0。
- 本地日志 `/tmp/purplemux-v0.5.14-{lint,types,unit,cli}.log`。
- 规格链接、版本元数据及 `git diff --check` 通过；推送前远端 main 未推进、v0.5.14 标签不存在。


## 远端发布

- 发布提交 `8893f42b0dd57109ffff20d3c9262c3b1ceb15c7`，只更新 package.json 版本。
- 附注标签对象 `be581ebdb86f57663bf63ac4b6ab6351de03dae3`，远端解引用为发布提交；main 与标签已原子推送。
- [Actions 45350407657](https://github.com/stirp/purplemux-improved/actions/runs/45350407657) 的 check、publish-npm、github-release 均成功。
- 远端单元测试 2452 项通过、15 项跳过；CLI 测试 160 项通过、0 失败。冻结安装、静态检查、标签版本校验、生产构建及 provenance 发布成功。
- npm 于 2026-11-24 07:49:51 UTC 返回 HTTP 202；registry 正式公开时间为 2026-11-24 07:54:01.417 UTC（北京时间 15:54:01）。
- [GitHub Release v0.5.14](https://github.com/stirp/purplemux-improved/releases/tag/v0.5.14) 于 2026-11-24 07:50:10 UTC（北京时间 15:50:10）公开，非草稿、非预发布。
- 远端日志 `/tmp/purplemux-v0.5.14-ci-{check,publish}.log`。

## 正式包与限制

- 官方 registry 的 version、latest 均为 0.5.14，gitHead 与发布提交一致。
- 首次 tarball 下载发生连接读取不完整，重试成功；最终 SHA-512 与 dist.integrity 一致。正式包包含 1282 个条目，未发现 `.env*` 文件。
- package.json、LICENSE、两个 CLI、server-supervisor、process-lifecycle、autostart、离线 Skill、dist/server.js、standalone/server.js 和 tmux.conf 均存在。
- Node >=24、两个 bin、Koffi 2.15.2 符合约定；生产 dependencies 不含 electron-updater 或 lodash.isequal。
- 两个 CLI 的 `--help` 与 `skill` 共 4 项检查退出 0 且无 stderr，Skill 输出与随包文件逐字节一致；使用测试端口和 token，不连接用户服务。
- 验证脚本 `/tmp/purplemux-v0.5.14-verify.py`，结果 `/tmp/purplemux-v0.5.14-verification.json`，正式包 `/tmp/purplemux-improved-0.5.14.tgz`。
- 本地记录链接及 `git diff --check` 通过，记录按现有忽略约定留在本地。
- 未执行完整全局安装、浏览器或桌面实机验证；包和 CLI 验证不代表这些验收。
