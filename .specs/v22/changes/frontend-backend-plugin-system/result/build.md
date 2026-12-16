# P0 首批实施记录

2026-12-15，按[本次规格](../spec.md)和[内置契约](../detail/p0.md)实施。使用锁定依赖 `pnpm install --frozen-lockfile --ignore-scripts`，读取本地 Next 16.2.6 的 Pages API Routes、Proxy 和 basePath 文档。未更新依赖版本。

| 入口 | 本次行为 |
| --- | --- |
| [插件宿主](../../../../../src/lib/plugins/host.ts)、[作用域](../../../../../src/lib/plugins/scope.ts) | 统一校验依赖、按需激活、暂存注册、逆序释放、取消和并发去重。内置代码随应用编译 |
| [面板声明](../../../../../src/lib/plugins/panels.ts)、[布局](../../../../../src/lib/layout-store.ts)、[视图映射](../../../../../src/components/plugins/panel-views.ts) | 两端共用终端绑定和旧面板映射，保留原布局文件和交互语义。桌面与移动按实例注册 [面板命令](../../../../../src/components/plugins/use-panel-command.ts) |
| [宿主客户端](../../../../../src/lib/plugins/rpc-client.ts)、[终端元数据](../../../../../src/components/plugins/use-terminal-metadata.ts) | 共用调用、登录跳转、节点绑定和迟到响应保护。桌面读取目录与命令，移动端只更新目录 |
| [共享契约](../../../../../src/lib/plugins/rpc.ts)、[宿主路由](../../../../../src/pages/api/plugins/[id]/rpc/[method].ts)、[请求鉴权](../../../../../src/lib/request-auth.ts) | 采用现有会话或 CLI 身份，服务端按工作区核验 Tab；前后端共用输入输出校验 |
| [服务器](../../../../../server.ts)、[工作区存储](../../../../../src/lib/workspace-store.ts)、[RPC 服务](../../../../../src/lib/plugins/rpc-server.ts)、[终端插件](../../../../../src/lib/plugins/terminal-plugin.ts) | 进程唯一宿主，工作区删除后释放对应实例，服务退出统一清理。新请求在转发前核对节点 |
| [.gitignore](../../../../../.gitignore) | 删除两处 `/.specs/`，保留其他忽略规则 |

本次以单一面板声明、共享调用契约和现有认证服务减少重复。注册表只处理贡献归属，生命周期只负责激活和释放，终端业务仍交给领域适配器。P0 限于可信内置代码。外部安装、进程隔离、动态视图、窗口交接以及终端关闭设置按原分期推进。

## P0 收尾实施

- P0-05 在平台视图注册表中检查声明和重复项，支持作用域撤销。桌面和移动端为未知面板提供重试和关闭入口，切断旧连接与输入，布局层阻止重启、重建和关闭其终端。三个 Git 入口共用[差异视图](../../../../../src/components/features/workspace/diff-panel.tsx)和[视图生命周期](../../../../../src/components/plugins/use-git-view.ts)。
- P0-06 [终端绑定解析](../../../../../src/lib/plugins/bound-session.ts)由两个服务端插件共用。[Git 插件](../../../../../src/lib/plugins/diff-plugin.ts)与[原 API](../../../../../src/pages/api/layout/diff.ts)复用命令实现。完整补丁和同步通过宿主客户端调用原接口，保留旧节点、二进制文件和错误分类。协议见 [Git 接入](../detail/p0.md#4-git-面板接入)。
- P0-07 采用独立服务数据目录、私有 tmux 和测试凭证，分别构建基线和本工作树。复核范围和测量数据见[验证记录](./verify.md)。
- P0-08 [工作台操作栏](../../../../../src/components/features/workspace/content-header.tsx)在 Electron 内和先渲染的透明标题栏使用同一层级，操作栏出现在上方。保留空白拖动区及操作组的 `no-drag` 声明。Web 继续使用 `z-40`。

## 2026-12-16 P0 评审修正

- 1、5、10 沿用服务端并发上限。两个查询在共享契约中声明 429 重试，客户端在同一超时信号下指数退避并加入随机延迟。慢抓取使用共享 60 秒时限，自动抓取按尝试时间限频。401 跳转按三秒窗口去重。
- 2、3、9 [移动全屏](../../../../../src/components/features/mobile/mobile-git-fullscreen.tsx)与桌面侧栏区分空态和绑定解析中。补丁和变更检查独立取消、去重，初读失败可自动恢复。
- 4、8 保留隐藏时断开连接，在 [tmux 指南](../../../../../docs/TMUX.md)说明浏览器滚动缓冲无法自动恢复。元数据按 Tab 取消重复请求，完成时检查布局绑定。移动端把查询移到页面层，避免按 Tab 挂载的子视图销毁请求。
- 6、7 桌面快捷键、标签栏和移动端共用 `canSwitchMode`。移动标题栏与终端视图使用同一实例命令。切换锁和服务端布局校验保持不变。
- 11～13 激活超时后阻止同一作用域重入，迟到成功仍执行停用。宿主区分删除与普通停止。代理完成鉴权后才比较目标节点。

## 2026-12-16 P1 工作台定制和 Git 试点

| 入口 | 实施内容 |
| --- | --- |
| [偏好契约](../../../../../src/lib/plugins/workbench.ts)、[设置页](../../../../../src/components/features/settings/workbench-settings.tsx) | 预设、合法动作、位置和解析规则由前后端共用。设置页仅保留本次草稿，预览和服务端保存共用合并函数。补齐 11 套设置翻译。 |
| [工作台 API](../../../../../src/pages/api/workbench.ts)、[工作区存储](../../../../../src/lib/workspace-store.ts) | 沿用现有认证和原子写锁，按版本合并偏好，工作区删除清理对应覆盖。协议见[接口详情](../detail/api.md#p1-工作台偏好接口)。 |
| [客户端](../../../../../src/hooks/use-workbench.ts)、[同步](../../../../../src/hooks/use-sync.ts) | 公用宿主 RPC 登录和节点处理。同步连接成功时读取，250 ms 内未启动读取则主动请求。同步事件只通知失效，网络恢复和页面可见时重读，取消旧请求并校验版本。 |
| [桌面工作台](../../../../../src/components/features/workspace/terminal-page.tsx)、[移动工作台](../../../../../src/components/features/mobile/mobile-terminal-page.tsx) | 工具栏、左侧导航与手机抽屉读取同一份有效偏好。Git 位置变化保留主 Pane 与终端实例，按比例调整，分隔条交互后保存原有布局字段。布局写回检查当前工作区和乐观更新对象。 |
| [分离控制](../../../../../src/components/plugins/use-detached-git.ts)、[子页面](../../../../../src/pages/detached.tsx)、[Electron](../../../../../electron/main.ts) | 复用现有 Git 差异组件，来源与子页确认身份后切换渲染。窗口生命周期独立于工作区的切换，沿用来源节点约束。子页不启动 Agent 状态订阅，不注入桌面桥。见[交接流程](../detail/flow.md#8-自由窗口交接)。 |

本轮可定制项为内置声明。未开放外部包、终端或 Agent 的窗口交接，未更改会话关闭策略和存储格式。新字段和独立窗口的验证范围见[验证记录](./verify.md)。

分隔条回归中发现两种问题。拖动热区由组件库在原生事件捕获阶段处理，改为检查分隔条实际焦点，区分用户调节和布局自动调整。左右互换时，组件库按面板注册顺序解释尺寸值。现在按 DOM 顺序设置尺寸，跨主区域时更新分隔条和布局目标 ID，保留 React 视图键，在重新注册完成后应用布局。取消过期的帧回调和跨工作区保存定时器。

## P1 评审修正（2026-12-17）

| 反馈 | 实施入口与决定 |
| --- | --- |
| 1、4、8、9 | [来源窗口](../../../../../src/components/plugins/use-detached-git.ts)持有绑定，持续接收就绪消息并取消过期复核。[子页](../../../../../src/pages/detached.tsx)每次加载独立握手，未激活时也检查来源存活与超时。先前刷新还可能因 pagehide 而直接关窗。绑定后串行保存，延迟重叠复核。刷新来源或切换节点按 P1-04 恢复停靠。 |
| 2、10 | [Git 视图](../../../../../src/components/plugins/use-git-view.ts)在完整补丁和轻量检查中共用离仓清理逻辑，完整读取失败后台退避。 |
| 3 | [Electron 主进程](../../../../../electron/main.ts)的开窗和导航改用可返回空值的 URL 解析，处理外部打开失败。 |
| 5、6、11、12、13 | [工作台 Hook](../../../../../src/hooks/use-workbench.ts)统一初次显示规则和快照更新条件。[设置页](../../../../../src/components/features/settings/workbench-settings.tsx)静默处理取消，[移动端](../../../../../src/components/features/mobile/mobile-terminal-page.tsx)隐藏即退出全屏，[桌面标题栏](../../../../../src/components/features/workspace/content-header.tsx)按相邻组别分隔。 |
| 7 | [偏好解析](../../../../../src/lib/plugins/workbench.ts)单独处理存储兼容。[存储写锁](../../../../../src/lib/workspace-store.ts)内合并偏好并避免缓存误跳过写入。 |
| 14、15 | 桌面和移动端原先已有重试，现移除不可用面板的删除入口。[客户端](../../../../../src/hooks/use-layout.ts)在清草稿和乐观移除前检查声明，[布局存储](../../../../../src/lib/layout-store.ts)拒绝删除未知类型和包含它的窗格。布局和 CLI 删除接口报告冲突，闲置回收仅将明确成功计为已删除。 |
