# 实施记录

状态：已完成本切片。

## 变更入口

- `src/lib/message-renderers.ts` 定义 `tool-result`、`tool-result.command`、受限只读上下文、单 owner registry、官方 fallback 和 256 KiB payload 上限。
- `src/components/features/timeline/tool-result-content.tsx` 把官方工具结果渲染接入 registry，renderer 缺失、抛错或超限时继续使用官方实现。
- `src/lib/plugins/extensions.ts` 增加 `contributes.renderers` 清单声明，校验 renderer ID、kind、view 引用、activation 事件和重复 ID。
- `tests/unit/lib/message-renderers.test.ts` 覆盖注册冲突、幂等撤销、官方 fallback、payload 上限和 kind 顺序。
- `tests/unit/lib/plugin-extensions.test.ts` 覆盖有效声明、activation 缺失和 view 引用缺失。

## 设计决定

官方 renderer 使用独立 fallback 表，不占用可替换 registry 的 kind。这样内置实现始终可用，同时允许后续插件或其他内置模块注册同 kind 的 renderer。第三方 Webview renderer 尚未自动加载，当前清单只完成结构化预检。
