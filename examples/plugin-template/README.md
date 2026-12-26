# Purplemux 插件开发模板

复制此目录后修改 `plugin.json`、`view.js` 和打包脚本。运行 `node pack.mjs` 生成 `.pmux` 文件，在「设置 → 插件」导入并完成来源核对、信任和启用。

在 `engines.purplemux` 填写实际验证过的最低 purplemux-improved 版本，例如 `>=0.5.26`。如有明确的不兼容上界，可写 `>=0.5.26 <0.6.0`。`engines.pluginApi` 独立声明所需的插件 API。修改范围后递增插件版本，重新打包并[签发更新索引](../../docs/plugin-development.md#updates)。

Webview 运行在 `iframe sandbox="allow-scripts"` 中。普通视图可使用宿主提供的 `window.pmux` 能力，能力范围由清单、视图资源和权限决定。宿主负责登录、节点选择、工作区绑定、版本校验、超时和授权撤销。

message renderer 使用 `contributes.renderers` 关联一个 `resource.kind: none` 的 view。renderer 只能读取 `window.pmux.renderer.context`，并通过 `renderer.render({ type: 'text' | 'markdown' | 'blocks', ... })` 返回结构化结果。禁止返回 HTML、脚本或 React 组件。

主侧栏使用 `contributes.sidebar.primary` 关联一个 `placements: ["sidebar.primary"]` 的无资源 view。它只覆盖宿主侧栏的内容区，核心导航和恢复入口由宿主保留。插件停用或加载失败时宿主自动回退。

外部插件是受信任的本地代码。后端入口运行在独立 Node 进程，仍应只安装和信任自己审核过的包。未在清单、SDK 或示例中出现的能力不能假设为已支持。
