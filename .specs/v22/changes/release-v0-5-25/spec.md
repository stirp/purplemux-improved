---
page: release-v0-5-25
title: 通过 GitHub Tag 发布 v0.5.25
status: DETAILED
created: 2026-12-09
depends_on:
  - ../release-v0-5-24/spec.md
  - ../remote-node-chaining/spec.md
  - ../../../v21/features/release-metadata/spec.md
---

# 通过 GitHub Tag 发布 v0.5.25

用户要求发布最新代码。基于远端 main 发布补丁版 0.5.25，包含远程节点串联功能；不改变其功能规格或兼容边界。

## 验收标准

- 使用 `npm version 0.5.25 --no-git-tag-version` 更新包版本；不覆盖已有版本或移动现有标签。
- 通过冻结安装、完整 lint、TypeScript、单元测试、CLI 测试与生产构建；如实记录未通过或未执行的检查。
- 提交发布版本并推送同名 GitHub tag；发布工作流的检查、npm 发布与 GitHub Release 成功。
- 检查 npm 官方包的版本、gitHead、完整性及 CLI，记录实际结果和实机验收限制。
