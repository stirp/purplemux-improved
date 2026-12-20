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

## P2 首个外部双端示例（2026-12-17）

按 [P2-01 至 P2-05](../spec.md#p2-首批外部插件验收)实现「工作区概览」，预览接口见[实际范围](../detail/api.md#p2-预览实现范围)。本次沿用已有写锁、认证、节点选择、设置框架和同步通道。运行时 API 与内置插件入口共用业务 RPC 路由，插件代码从运行目录加载，宿主编译图不引用示例。

| 入口 | 实施结果 |
| --- | --- |
| [清单](../../../../../src/lib/plugins/extensions.ts)、[包校验](../../../../../src/lib/plugins/extension-package.ts)、[安装](../../../../../src/pages/api/plugins/install.ts) | 严格清单与文件集合、预检语法、摘要绑定和不可变归档。未声明或暂未开放的贡献拒绝安装 |
| [管理动作](../../../../../src/lib/plugins/extension-management.ts)、[工作区存储](../../../../../src/lib/workspace-store.ts)、[设置](../../../../../src/components/features/settings/extension-settings.tsx) | 节点默认、工作区覆盖、权限确认、设置、版本冲突、回退、卸载和安全模式。同步仅广播失效通知 |
| [网关](../../../../../src/lib/plugins/extension-gateway.ts)、[进程管理](../../../../../src/lib/plugins/extension-runtime.ts)、[子进程](../../../../../src/lib/plugins/extension-runner.ts) | 按依赖顺序激活、作用域去重、限时取消和清理。按工作区真实布局汇总绑定终端的唯一会话名数量，忽略浏览器与未知面板。结果仅提供名称和计数 |
| [固定框架](../../../../../src/pages/api/plugin-frame.ts)、[通信桥](../../../../../src/components/plugins/extension-bridge.ts)、[视图入口](../../../../../src/components/plugins/extension-views.tsx) | 双重 CSP、独立端口和挑战、实例授权、侧栏命令路由、桌面右侧与手机全屏。宿主保留身份凭证和授权 |
| [双端样例](../../../../../examples/workspace-overview/README.md)、[安装包](../../../../../examples/workspace-overview/overview.pmux) | 开发者可自行打包并安装，无新增运行依赖。示例调用自有 RPC，演示客户端命令和配置变更 |

本批采用单归档和单级版本历史，控制预览协议范围。更新、回退需要重新授权，卸载保留磁盘归档。后台任务、终端生命周期、持久数据迁移、其他扩展点及外部窗口交接按后续 P2 任务跟进。

## P2-06～11 终端、任务和工作台面板（2026-12-17）

本批按[终端及任务验收](../spec.md#p2-终端资源关闭行为与后台管理)实施。新增两个独立安装包，[终端工具](../../../../../examples/terminal-tools/README.md)和[后台计时器](../../../../../examples/plugin-jobs/README.md)。两者均可从源码重新打包。

| 入口 | 本批行为 |
| --- | --- |
| [协议](../../../../../src/lib/plugins/terminal-contract.ts)、[资源管理](../../../../../src/lib/plugins/terminal-resources.ts)、[tmux 适配](../../../../../src/lib/plugins/terminal-tmux.ts) | 资源意图和绑定同文件提交，登记、引用保护、幂等、对账和身份核验集中管理。未知状态阻止结束及工作区删除。原生布局和历史继续用原路径。 |
| [资源接口](../../../../../src/pages/api/terminal-resources.ts)、[桥接](../../../../../src/components/plugins/extension-bridge.ts)、[终端服务](../../../../../src/lib/terminal-server.ts) | 实例凭证绑定工作区、视图和绑定代次。授权后按能力读写，插件只能请求宿主确认结束。宿主使用现有 PTY 与 WebSocket 重连。 |
| [面板](../../../../../src/components/plugins/terminal-binding.tsx)、[管理](../../../../../src/components/plugins/terminal-manager.tsx)、[设置](../../../../../src/components/features/settings/extension-settings.tsx) | 准备页、共享保护、每次确认、记住选择、输出查看、后台筛选及独立重连。移动端和桌面共用组件。 |
| [任务账本](../../../../../src/lib/plugins/extension-jobs.ts)、[进程管理](../../../../../src/lib/plugins/extension-runtime.ts)、[执行端](../../../../../src/lib/plugins/extension-runner.ts)、[任务管理](../../../../../src/components/plugins/job-manager.tsx) | 任务按工作区授权、持久登记和去重，执行信号与页面请求解耦。宿主维护任务终态，普通配置变更及删除复核活动任务。在设置中可跨工作区查询取消。 |
| [布局](../../../../../src/lib/plugins/workbench.ts)、[工作台设置](../../../../../src/components/features/settings/workbench-settings.tsx)、[展示](../../../../../src/components/plugins/extension-views.tsx) | 同一视图只改变位置样式，入口顺序、显隐和停靠位复用工作台作用域和修订号。修复桌面标题栏通知按钮遮挡关闭入口。 |
| [插件版本](../../../../../src/lib/plugins/extension-management.ts)、[工作区存储](../../../../../src/lib/workspace-store.ts) | 升级过滤不兼容的终端关闭策略，回退恢复相应版本的策略。先提交配置再撤销授权，资源索引可按清单版本和授权补做解绑。 |

本批预览覆盖单实例外部面板、工作区插件终端、可协作取消的后端任务及单版本恢复。其他开放位置、外部多实例 Tab、外部插件窗口交接、批量关闭、跨工作区移动、多文件数据迁移、完整停用屏障和依赖恢复按[任务清单](../task.md)继续追踪。

## P2-12 停用、清理与依赖恢复（2026-12-17）

- [管理接口](../../../../../src/pages/api/plugins/lifecycle.ts)和[停用协调](../../../../../src/lib/plugins/extension-stop.ts)处理准备、预览、放弃、确认、重试和重启恢复。准备时由任务账本排队建立预留，受影响的逆向依赖由宿主计算。确认时在[工作区存储](../../../../../src/lib/workspace-store.ts)原子保存意图，清理期间释放存储锁，最终提交时重新读取最新配置。
- [运行时](../../../../../src/lib/plugins/extension-runtime.ts)区分宿主请求结束与子进程退出执行，阻止迟到授权并传播故障。[子进程](../../../../../src/lib/plugins/extension-runner.ts)合并尚未完成的工作区清理，避免重试时重复调用。明确全安装停止时仅对已覆盖全部运行范围的进程执行进程级退出。宿主终端索引沿用既有保留逻辑。
- [设置页](../../../../../src/components/features/settings/extension-settings.tsx)和[停用确认](../../../../../src/components/plugins/stop-review.tsx)展示工作区、插件链、活动工作、保留的终端、倒计时和失败重试。11 种语言同步更新。[前端命令](../../../../../src/components/plugins/extension-bridge.ts)通过现有宿主客户端和授权控制通道登记与完成。
- 继续使用既有单工作区工具面板与按需激活策略。未变更用户逐次确认终止终端的规则。授权和取消约束仅覆盖经过宿主的调用，可信后端直接发起的系统操作仍受[既有边界](../detail/flow.md)限制。

## P2 评审修正（2026-12-18）

- [管理列表](../../../../../src/hooks/use-plugin-list.ts)统一管理 SWR 订阅和界面操作。相同节点与 URL 共享读取，最后一次退订后在微任务中复核订阅数，兼容 StrictMode 重挂载。每个界面独立取消变更、输出和策略保存，避免关闭弹窗中断另一个面板。[终端接口](../../../../../src/pages/api/terminal-resources.ts)与[资源变更](../../../../../src/lib/plugins/terminal-resources.ts)在开始操作前复查断连。
- [任务列表](../../../../../src/components/plugins/job-manager.tsx)和[终端详情](../../../../../src/components/plugins/terminal-manager.tsx)沿用工作区 dayjs 时间格式。[停用请求](../../../../../src/components/plugins/stop-review.tsx)显式传入取消信号，设置卸载时单独限时解冻。
- [扩展设置](../../../../../src/components/features/settings/extension-settings.tsx)与[服务端预检](../../../../../src/lib/plugins/extension-package.ts)共用归档字节上限。保留已有的文件选择器提示，在 11 种语言中补充专用错误。

## P2-13～14 外部 Tab 和独立窗口（2026-12-18）

- [清单](../../../../../src/lib/plugins/extensions.ts)和[停靠解析](../../../../../src/lib/plugins/workbench.ts)区分工具面板、`tab.views` 与 `window.detached`。桌面和手机共用[侧栏入口](../../../../../src/components/plugins/extension-links.tsx)及[视图宿主](../../../../../src/components/plugins/extension-views.tsx)。同类型的多个 Tab 在命令菜单中按名称和短 ID 定位。
- [专用 Tab 接口](../../../../../src/pages/api/plugins/tabs.ts)复用现有登录和节点校验。分屏使用专用接口在一次布局写入中创建新窗格及无绑定的新 Tab。布局层阻止普通接口新建、转换、整窗格移除插件 Tab，以及通过重复排序 ID 丢失标签。宿主以 Tab ID 标识逻辑实例，原生 tmux 恢复、Git 状态轮询和进程扫描跳过插件占位会话名。
- [目标校验](../../../../../src/lib/plugins/extension-target.ts)、[授权](../../../../../src/lib/plugins/extension-gateway.ts)和[资源索引](../../../../../src/lib/plugins/terminal-resources.ts)核对相同工作区、插件、视图和可选 Tab ID。旧记录继续匹配工具面板，关闭同类共享绑定只解绑目标。终端处置和布局关闭分步提交，布局移除前复查绑定。布局写失败保留 Tab，可重新关闭，不回放进程操作。
- [交接控制](../../../../../src/components/plugins/extension-windows.ts)与[独立窗口页](../../../../../src/pages/detached.tsx)使用同源页面和每次加载独立的通信端口。候选沙箱可先装载，[桥接层](../../../../../src/components/plugins/extension-bridge.ts)在激活前暂缓调用。可见位置放回失败保留子窗，系统关闭按当前布局恢复。插件通过 `setDirty` 阻止未保存内容交接。示例源码、归档及用法见[概览](../../../../../examples/workspace-overview/README.md)和[终端工具](../../../../../examples/terminal-tools/README.md)。

### P2-13～14 评审修正

- 第 1～3、8 项由[窗口映射](../../../../../src/components/plugins/extension-windows.ts)、[视图宿主](../../../../../src/components/plugins/extension-views.tsx)和[动作队列](../../../../../src/hooks/use-extensions.ts)处理。原位卸载前记录是否可交接，重挂后重新核验。窗口重新激活时通知来源，发送被拒时保留动作，放回失败仍由子窗接收。未就绪的待办最多保留 32 秒，关闭时按实例清除。
- 第 4 项在[桥接层](../../../../../src/components/plugins/extension-bridge.ts)按请求 ID 暂存，取消立即释放名额，激活时清空并投递，超限单独返回 `TOO_MANY_REQUESTS`。
- 第 5～7 项在[布局管理](../../../../../src/hooks/use-layout.ts)、[导航](../../../../../src/components/plugins/extension-tabs.ts)和[专用客户端](../../../../../src/lib/plugins/extension-tab-client.ts)处理。[服务端](../../../../../src/pages/api/plugins/tabs.ts)在终端锁内检查请求 ID，布局一次写入 Tab 和 ID，旧布局无需迁移。客户端按节点、工作区、窗格、插件、视图和分屏方向记住未核实的请求 ID，复查最新布局后才聚焦。关闭先由服务端复查绑定，仅需要终端处置时定位视图。保存焦点的响应只应用于发起时的布局。
- 第 9 项核实 `attach` 仅增加绑定，`reopen` 才修改资源顶层 `tabId`，保留原逻辑，补充[资源测试](../../../../../tests/unit/lib/plugin-terminal-resources.test.ts)。第 10 项在[命令菜单](../../../../../src/components/plugins/extension-links.tsx)区分失败提示，统一在操作结束后折叠并通知移动抽屉。

### P2-15～16 外部界面扩展位置（2026-12-18）

- [清单](../../../../../src/lib/plugins/extensions.ts)集中校验位置、命令、视图引用、配置声明与可用值。[配置写入](../../../../../src/lib/plugins/extension-management.ts)在所有字段通过后才更新。旧包无需补 `slots`。
- [动作路由](../../../../../src/components/plugins/extension-actions.tsx)复用原 Tab 创建、焦点复核和命令队列。[宿主控件](../../../../../src/components/plugins/extension-slots.tsx)统一桌面、右键及手机入口。状态由[桥接层](../../../../../src/components/plugins/extension-bridge.ts)按声明校验，独立窗口用已有通道回传。[状态存储](../../../../../src/components/plugins/extension-status.ts)按实例撤回。
- [工作台偏好](../../../../../src/lib/plugins/workbench.ts)复用已有 revision、覆盖和恢复机制。[插件设置](../../../../../src/components/features/settings/extension-settings.tsx)按字段引用分组并保留旧字段。补齐 11 个语言包。运行 `node examples/workspace-overview/pack.mjs` 更新[示例归档](../../../../../examples/workspace-overview/overview.pmux)。

### P2-15～16 轻微问题修正（2026-12-21）

| 入口 | 修正 |
| --- | --- |
| [扩展位置控件](../../../../../src/components/plugins/extension-slots.tsx) | `More` 新增显式 `mobile` 属性，桌面入口固定使用桌面动作路由，移动入口固定使用移动工作台作用域。 |
| [清单 schema](../../../../../src/lib/plugins/extensions.ts) | 为激活事件、命令/视图引用、入口权限、终端资源权限、依赖、设置默认值及其他清单自定义校验提供稳定的大写原因，并补充重复命令/视图 ID 检查。 |
| [包预检](../../../../../src/lib/plugins/extension-package.ts) | 自定义 Zod issue 只接受大写结构化原因，未知自定义原因统一显示 `INVALID_MANIFEST`，错误路径继续保留。 |
| [插件设置](../../../../../src/components/features/settings/extension-settings.tsx) | 整数字段拆为独立的 `react-hook-form` 表单，使用 Zod resolver 校验非空、安全整数和最小/最大值，表单设置 `noValidate` 让字段错误由宿主统一显示。11 个语言包补充范围提示。 |
| [回归测试](../../../../../tests/unit/lib/plugin-extensions.test.ts)、[设置测试](../../../../../tests/unit/lib/plugin-management.test.ts) | 覆盖清单结构化错误原因和整数设置 schema 的空值、小数、越界、安全整数边界及合法值。 |
