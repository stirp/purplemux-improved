# 工具结果 renderer 示例

这是一个无后端权限的第三方 Webview message renderer。安装并信任插件后，在「设置 → 工作台」的 renderer 选择区域，把 `tool-result.command` 设为此插件的实现。

renderer 运行在受限 iframe 中，读取 `window.pmux.renderer.context`，只能通过 `renderer.render()` 返回文本、Markdown 或有界 block。它不能调用宿主 RPC、终端、文件系统或登录凭据。插件停用、输出非法或 Webview 加载失败时，时间线自动回到官方工具结果渲染。

运行 `node examples/message-renderer/pack.mjs` 生成 `message-renderer.pmux`。
