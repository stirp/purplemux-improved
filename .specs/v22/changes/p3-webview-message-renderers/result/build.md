# 实施结果

状态：代码已实现。

- `src/lib/plugins/extensions.ts` 支持 `sidebar.primary` 位置，并校验 renderer view 必须是 `resource.kind: none`。
- `src/lib/plugins/workbench.ts` 增加主侧栏和按 renderer kind 的工作台层级选择，支持显式 `null` 回到核心或官方实现。
- `src/components/plugins/message-renderer-bridge.ts` 复用插件授权和 `MessageChannel`，向受限 iframe 发送 renderer context。
- `src/pages/api/plugin-frame.ts` 增加 renderer 专用 bootstrap，只暴露 `window.pmux.renderer.context` 和 `render()`。
- `src/lib/message-renderers.ts` 增加文本、Markdown、block 输出校验，并限制段长、block 数量和 payload 大小。
- `src/components/features/timeline/tool-result-content.tsx` 接入第三方 renderer 选择，加载中保留官方内容，成功后替换，失败时继续使用官方 renderer。
- `src/components/features/settings/workbench-settings.tsx` 增加主侧栏和 message renderer 选择入口。
- `src/lib/plugins/workbench.ts` 与 `src/lib/workspace-store.ts` 对工作台 API 的主侧栏和 renderer 选择执行服务端声明校验。
