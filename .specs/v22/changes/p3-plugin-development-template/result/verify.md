# 验证结果

状态：自动化验证通过，示例包的实际安装体验待用户执行。

- 执行 `node examples/message-renderer/pack.mjs`、`node examples/primary-sidebar/pack.mjs` 和 `node examples/plugin-template/pack.mjs`，均通过。
- 使用 `inspectPackage` 读取三个 `.pmux` 文件，三个清单均通过宿主安装预检。
- `git diff --check` 通过。
- `pnpm tsc --noEmit`、改动文件 ESLint、`pnpm test` 和 `pnpm build` 均通过。
- 未执行将示例安装到运行中的工作台、完成信任、选择主侧栏或 renderer 并进行视觉验收。该项保留给用户执行。
