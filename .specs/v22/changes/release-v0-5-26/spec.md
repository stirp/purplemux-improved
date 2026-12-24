---
page: release-v0-5-26
title: 通过 GitHub Tag 发布 v0.5.26
status: DETAILED
created: 2026-12-24
depends_on:
  - ../release-v0-5-25/spec.md
  - ../frontend-backend-plugin-system/spec.md
  - ../../../v21/features/release-metadata/spec.md
---

# 通过 GitHub Tag 发布 v0.5.26

用户要求发布新版本。以远端 main 为基线发布补丁版 0.5.26，包含既有插件化和界面重构等已合并改动，不改变其功能规格；未完成的后续阶段不视为已验收。

## 验收标准

- 使用 `npm version 0.5.26 --no-git-tag-version` 更新包版本，不覆盖已有版本或移动已有标签。
- 运行冻结安装、完整 lint、TypeScript、单元测试、CLI 测试与生产构建，记录实际结果和限制。
- 推送匹配版本的 GitHub tag，并检查发布工作流、npm 官方包及公开 GitHub Release。
- 核对正式包版本、gitHead、完整性和 CLI；区分自动化验证与本轮未进行的实机验收。
