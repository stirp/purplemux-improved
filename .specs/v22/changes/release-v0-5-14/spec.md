---
page: release-v0-5-14
title: 通过 GitHub Tag 发布 v0.5.14
status: DETAILED
created: 2026-11-24
updated: 2026-11-24
depends_on:
  - ../release-v0-5-13/spec.md
---

# 通过 GitHub Tag 发布 v0.5.14

## 用户需求与范围

用户要求“继续发布新版本”。当前 main 已合并 PR #95：更新下载时的安装和语法检查命令显式使用暂存目录作为 cwd；npm latest、GitHub 最新 Release 和包版本均为 0.5.13，将当前 main 发布为 0.5.14。

## 行为约定

- 使用 `npm version 0.5.14 --no-git-tag-version`，检查通过后提交版本、创建附注标签并原子推送 main 和 v0.5.14。
- 继承上一版 Node 24、冻结依赖安装、check → publish-npm → github-release、OIDC/provenance 和暂停 Electron 自动发布的流程。
- 保留两个 CLI、离线 Skill、Koffi 布局及生产依赖分类；不新增产品行为或升级依赖。
- 本地静态检查结束后运行单 worker 单元测试和 CLI 测试，远端工作流保持不变。
- 遵循当前 .gitignore：新发布规格及结果仅保留本地，不强制纳入 Git。发布提交只包含版本元数据。
- 不覆盖已发布版本、不移动已发布标签或强制推送；阻断问题先更新规格再修正。
- 分别核验 npm 接收、registry 公开和正式 tarball；HTTP 202 不代表正式包可安装。

## 验收标准

1. package.json 仅版本变化，依赖及锁文件未变。
2. 完整 ESLint、TypeScript、单元和 CLI 测试通过；远端构建及发布成功。
3. 标签指向发布提交，Release 公开且非预发布，npm latest、版本及 gitHead 一致。
4. 正式包 SHA-512、必要文件及元数据通过验证，bin/process-lifecycle.cjs 继续随包存在；两个 CLI 的帮助及离线 Skill 检查通过。
5. 记录实际结果及未执行项，不将包验证等同于完整安装或实机验收。

见[任务](./task.md)和[实施与验证](./result.md)。
