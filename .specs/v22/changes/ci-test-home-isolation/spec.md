# CI 测试目录隔离

## 范围

修复 `session-workflow-storage` 单元测试在 GitHub Actions runner 上因使用根目录 mock home 而触发的未处理文件系统异常。

## 行为

- 测试使用系统临时目录下的专用 mock home。
- 内存文件 mock 继续控制业务存储读写。
- 任何日志或其他未被 mock 的文件系统初始化只能落在可写的临时目录中。
- 不改变生产环境的存储路径和业务行为。

## 验收标准

- `tests/unit/lib/session-workflow-storage.test.ts` 在独立运行时通过。
- 全量 `pnpm test` 通过。
- TypeScript 检查和改动文件 ESLint 通过。
- 测试不再尝试创建根目录 `/workflow-test`。
