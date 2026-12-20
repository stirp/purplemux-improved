# 工作区概览插件

这是 Purplemux 外部插件 API 0.1 的可运行示例。需要支持 P2 预览的宿主和 Node.js 24 及以上版本。宿主负责登录、节点选择、工作区绑定、超时和权限撤销。

## 试用

1. 打开设置 → 插件，在当前节点选择 [overview.pmux](./overview.pmux)。核对来源、版本、SHA-256 和权限，选择安装。此时插件处于停用状态。
2. 核对后端源码。后端以服务端用户身份在独立进程运行，可直接访问文件和网络。仅对信任的包选择当前工作区的「信任并启用」并确认。选择全局默认时，已有显式覆盖的工作区保留各自的选择。
3. 在桌面侧栏或手机菜单中打开「工作区概览」。点击标题旁的加号可新建多个标签页。在侧栏菜单中按标签名和短 ID 选择刷新目标。桌面可从视图把手拖出或点击「在独立窗口打开」。关闭系统窗口可回到工作台。
4. 在工作区工具栏点击「刷新工作区概览」，或在任一标签上右键选择「在概览中查看此标签」。标签工具栏也可打开概览。手机使用标签栏的「…」。底部状态项可点击刷新，关闭最后一个实例后显示默认标题。设置 → 工作台可分别隐藏或排序这些入口。
5. 打开设置 → 插件 → 概览显示，选择是否显示会话数、提醒阈值和显示密度。整数输入后点击「应用」。点击「查看效果」下的视图按钮打开概览。设置作用于当前节点的所有工作区。关闭视图只释放视图授权。停用某工作区会撤销该工作区的调用，安全模式会暂停整个节点的外部插件。
6. 重新选择修改过的包可显式更新。更新和回退会停用插件，重新确认后才可运行。回退保留上一个版本对应的设置。卸载移除安装记录和授权，磁盘上的归档保留。

## 修改与打包

从仓库根目录运行 `node examples/workspace-overview/pack.mjs`，生成同目录的 `overview.pmux`。示例无需安装依赖，打包后可直接加载到已部署的宿主。自行开发时修改清单的命名空间、名称、版本和贡献，按需移除后端入口、权限和打包脚本中的后端文件。

- [plugin.json](./plugin.json) 声明双端入口、权限、扩展位置、命令和配置。概览示例使用 `resource.kind: none`，可在右侧面板、Tab 和独立窗口打开。宿主提供 `window.pmux.tabId`，工具面板中该值为空。依赖使用精确版本。
- [view.js](./view.js) 是单个自执行脚本，在隔离页面的 `#root` 内渲染。`window.pmux` 提供 `viewId`、`settings.get()`、`commands.register(id, handler)` 和 `rpc.call(method, payload, { signal })`。加载期间同步注册当前视图声明的无参命令。视图脚本不能直接访问宿主 DOM 和凭证。样式放在 [view.css](./view.css)。
- [server.mjs](./server.mjs) 导出 `activate({ scope, rpc })`，以 `rpc.register(method, { input, output }, handler)` 注册方法。两个校验器均实现 `parse(value)`，输入输出违规时抛错。处理器接收 `(input, context)`，从 `context.host.workspace.getSummary()` 获得授权摘要。`context.signal` 传递取消，`context.settings.get()` 读取当前配置。
- 模块还可导出 `activateWorkspace(ctx)`、`deactivateWorkspace(ctx)` 和 `deactivate()`。`ctx.workspaceId` 由宿主指定，`ctx.scope.add(dispose)` 登记逆序清理操作。请勿启动脱离作用域的后台工作。

`commands.register` 注册的处理函数可读取可选的 `context?.sourceTabId`，仅来自标签动作。`status.update` 更新已声明的状态项。可用位置见 `window.pmux.slots` 和[扩展点协议](../../.specs/v22/changes/frontend-backend-plugin-system/detail/extension-points.md#4-预览协议)。[预览协议与实现边界](../../.specs/v22/changes/frontend-backend-plugin-system/detail/api.md)列出了归档格式、运行限制和后续计划。
