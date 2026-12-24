# 主侧栏示例

这是一个只提供 Webview 内容区的主侧栏插件。安装并信任后，在「设置 → 工作台」的主侧栏选择区域选择此插件。宿主仍保留 AppLogo、节点切换、插件管理、运行中终端、设置、退出和核心回退入口。

主侧栏没有后端权限，也不绑定终端。插件停用、版本不兼容或 Webview 加载失败时，宿主自动显示核心侧栏。桌面和移动导航抽屉共用同一个 `sidebar.primary` 清单声明。

运行 `node examples/primary-sidebar/pack.mjs` 生成 `primary-sidebar.pmux`。
