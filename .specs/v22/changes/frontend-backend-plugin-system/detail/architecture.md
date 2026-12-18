# 架构、参考依据与实施分期

## 1. 改造前的边界

以下记录改造起点。P0 已接入的面板和服务端调用范围见 [内置插件生命周期与 RPC](./p0.md)。

| 入口 | 已有能力或耦合 | 改造方向 |
| --- | --- | --- |
| [terminal.ts](../../../../../src/types/terminal.ts) | `TPanelType` 固定六类；`ITab.sessionName` 必填；Agent 绑定已有独立字段 | view、资源与 Agent 身份拆开，兼容旧字段 |
| [pane-container.tsx](../../../../../src/components/features/workspace/pane-container.tsx) | 直接引入多种业务面板并按类型分支 | `ViewRegistry` 选择 renderer，宿主管焦点/尺寸/卸载 |
| [terminal-page.tsx](../../../../../src/components/features/workspace/terminal-page.tsx) 与 [mobile-terminal-page.tsx](../../../../../src/components/features/mobile/mobile-terminal-page.tsx) | 两套组合树，复用布局与业务 store | 共享贡献与命令；桌面/移动分别负责几何布局 |
| [providers/registry.ts](../../../../../src/lib/providers/registry.ts) | 已有全局 Provider Map；重复 ID 覆盖，无注销返回值 | 增加 owner、冲突检查、生命周期；作为 Provider adapter 起点 |
| [providers/types.ts](../../../../../src/lib/providers/types.ts) | Provider 同时含检测、启动、历史、Tab 写入等能力 | 先包装，不直接发布为公共 SDK；后续拆小接口 |
| [layout-store.ts](../../../../../src/lib/layout-store.ts) 与 [Tab API](../../../../../src/pages/api/layout/pane/[paneId]/tabs/index.ts) | 多处以 `web-browser` 特判无 tmux，其余流程关联终端 | 按持久资源描述决策，不能把“未知类型”视作 terminal |
| [server.ts](../../../../../server.ts) 与 [sync-server.ts](../../../../../src/lib/sync-server.ts) | 自定义服务、WebSocket、内置后台任务；Next 双模块图 | 单一 PluginManager，统一生命周期及经授权的事件分发 |
| [proxy.ts](../../../../../src/proxy.ts) 与 [preload.ts](../../../../../electron/preload.ts) | 浏览器/CLI 认证与 Electron 能力均有既有入口 | 新网关复用认证，插件只获显式桥接能力 |

不应从把组件目录改名为 plugins 开始。第一步应建立不暴露 Zustand、Next request、Electron IPC、tmux 原始对象的公开契约，否则每次内部重构仍会影响所有插件。

## 2. DeepSeek Harness 的可借鉴部分

只读参考本机 `~/workspace/deepseek-harness`，检出提交 `b150a551b8d465e31e418e1b2eaf5e79bbb7d28e`。以下是源码/文档观察，不代表本次运行验证了该仓库。

| 参考机制 | 源码或文档（固定提交） | 本项目选择 |
| --- | --- | --- |
| Context、`inject`、`apply`、effect disposer | [Cordis primer](https://github.com/deepseek-ai/deepseek-harness/blob/b150a551b8d465e31e418e1b2eaf5e79bbb7d28e/docs/cordis-primer.zh.md) | 借鉴显式依赖与成组撤销；对外使用自有小型 SDK |
| 壳与业务 UI 插槽分离，single/list、作用域 | [sidebar 插件](https://github.com/deepseek-ai/deepseek-harness/blob/b150a551b8d465e31e418e1b2eaf5e79bbb7d28e/packages/client/ui-sidebar/src/client/index.ts)、[插槽契约](https://github.com/deepseek-ai/deepseek-harness/blob/b150a551b8d465e31e418e1b2eaf5e79bbb7d28e/packages/client/ui-sidebar/src/client/contract/slots.ts) | 借鉴有归属的插槽；首期仅开放明确列出的扩展点 |
| 注册自动绑定 effect 生命周期、条目失败隔离 | [slots.ts](https://github.com/deepseek-ai/deepseek-harness/blob/b150a551b8d465e31e418e1b2eaf5e79bbb7d28e/packages/client/runtime/src/client/slots.ts) | 所有注册返回幂等 disposer；实例和服务端状态分别诊断 |
| Node 汇总客户端清单、bundle hash、代码依赖与服务依赖分开 | [client modules](https://github.com/deepseek-ai/deepseek-harness/blob/b150a551b8d465e31e418e1b2eaf5e79bbb7d28e/docs/subsystems/client-modules.zh.md) | 借鉴不可变 revision 与公开启动清单，不复制 lazy CJS 模块系统 |
| 小启动内核、依赖激活审计 | [boot.ts](https://github.com/deepseek-ai/deepseek-harness/blob/b150a551b8d465e31e418e1b2eaf5e79bbb7d28e/packages/client/web/src/boot.ts) | 保留核心启动；可选插件失败不能像整体启动审计那样阻止工作台 |
| 远程服务与事件显式选入客户端 | [api-remotes](https://github.com/deepseek-ai/deepseek-harness/blob/b150a551b8d465e31e418e1b2eaf5e79bbb7d28e/packages/api/remotes/README.zh.md) | 借鉴白名单和双端契约；不把任意后端 Service 反射成 HTTP API |
| 动态包有 host/client 两半、revision 与页面运行状态 | [host runner](https://github.com/deepseek-ai/deepseek-harness/blob/b150a551b8d465e31e418e1b2eaf5e79bbb7d28e/packages/extensions/cordis-host-runner/README.zh.md)、[client runner](https://github.com/deepseek-ai/deepseek-harness/blob/b150a551b8d465e31e418e1b2eaf5e79bbb7d28e/packages/extensions/cordis-client-runner/README.zh.md) | 借鉴两半和代次；不把 `node:vm` 当作不可信代码安全边界 |

参考仓库既有持久的包级组合，也有模型动态定义的运行包；两者不是同一种安装机制。本设计以持久安装包为主，暂不支持模型直接提交代码执行。

## 3. 总体结构

```mermaid
flowchart TB
  U[用户设置与布局预设] --> F[工作台宿主]
  B[内置 React 插件] --> R[贡献注册表]
  D[声明式扩展] --> R
  R --> F
  F --> W[第三方 Webview]
  W <-->|MessageChannel| C[浏览器 SDK 与能力代理]
  F --> C
  C <-->|受控 RPC 与事件| G[插件网关]
  G --> M[服务端 PluginManager]
  M <-->|IPC| P[每插件独立后端进程]
  M --> A[宿主领域服务适配器]
  A --> S[工作区 / 会话 / 终端 / Git / 存储]
  M --> I[安装目录与版本状态]
```

宿主始终拥有：认证、导航/焦点、布局持久化、tmux 会话归属、Agent 根身份、网关、安装管理和救援入口。终端/聊天的默认视图作为官方插件提供，但终端连接和会话资源生命周期属于宿主。

宿主拥有生命周期表示由宿主执行用户选择的策略，并非所有关闭动作都保留终端。插件逐视图声明终端绑定与后台能力，用户在插件设置选择关闭行为；独立资源索引和固定管理入口保证无视图时仍可重连/结束，详见 [终端协议](./terminal.md)。开放位置按 [扩展点目录](./extension-points.md) 校验，未列入的宿主区域不接受注册。

插件拥有：自身业务 UI、命令、配置 schema、自有数据、后台逻辑。只消费公开服务；不得导入 `@/hooks/use-*-store`，不得写宿主 JSON 文件，不得依赖 DOM 选择器覆盖别的插件。

先在当前仓库建立 `src/lib/plugins/`、`src/components/plugins/` 和边界明确的协议模块；发布外部开发能力时再拆出 `@purplemux/plugin-protocol`、`@purplemux/plugin-client`、`@purplemux/plugin-server`、`@purplemux/plugin-dev`。这些是拟议名称，不表示包已发布。不为每个按钮建立独立 npm 包。

## 4. 三类插件与运行边界

| 类别 | 运行方式 | 能力与限制 |
| --- | --- | --- |
| 声明式 | 宿主渲染 JSON 描述的命令入口、设置表单、主题及预设 | 无任意 JS、无任意 HTML、`when` 使用有限条件结构，不执行表达式 |
| 官方内置 | 与应用一起构建，React 组件直接注册 | 同版本、同 React；遵循 SDK，但不是安全隔离单元 |
| 外部功能包 | 前端可选 Webview，后端可选独立 Node 进程，可两端同时存在 | Webview 通过 bridge 调用宿主；后端安装时明确属于受信任本地代码 |

第三方前端不动态导入宿主 React 树。Webview 内可自带 React/Vue/Svelte，不共享宿主 React；避免 React 重复实例和运行时 Next 打包边界问题。宿主工具栏、菜单和设置仍由声明式贡献绘制，只有完整视图进入 Webview，避免每个小按钮一个 iframe。

Webview 使用 `sandbox="allow-scripts"`，不加 `allow-same-origin`、顶层导航、弹窗或 Electron preload。浏览器仅导航到宿主固定 bootstrap；其 HTTP 响应还强制 `Content-Security-Policy: sandbox allow-scripts`，因此直接导航或装入既有浏览器 Tab 也不能恢复同源权限。原始插件 HTML/JS 不作为可执行 HTTP 资源暴露。

P2 采用单一 `webview-v1` 资源包：一个自包含 classic IIFE、CSS 和有界图片/字体数据；开发工具负责把模块依赖打入包，不支持浏览器运行时 import。宿主页面鉴权获取 JSON 资源包，经专用 MessagePort 送入 opaque iframe；iframe 不发送带 cookie 的子资源请求，也不通过放宽 CORS 解决加载。bootstrap 的响应策略、握手和撤销协议以 [接口中的资源装载约定](./api.md#31-webview-资源装载协议) 为准。

通信握手核对 `event.source`、一次性 challenge 和预期父页面来源，并移交 MessagePort；opaque origin 的 `"null"` 不能用作身份认证。授权绑定插件/内容版本/进程代次/工作区代次/视图实例，实例销毁立即撤回。任意网络需求通过受控能力接口提供。

这提供 DOM/能力接口隔离，不宣称完全防止恶意插件泄露已授权数据或消耗浏览器资源。浏览器 iframe 不保证独立 OS 进程。只有可信内置代码可进入主 React 树；不引入第三方主线程执行权限。

Node 子进程可被单独终止、限流和监控，但同一 OS 用户的代码仍能直接访问该用户的文件/网络。SDK 权限只能约束通过 broker 的操作，不能承诺阻止直接 `fs`/`child_process`。因此首期后端包必须明确接受“以本机用户权限运行”；不满足这一信任条件时拒绝启用后端。真正不可信后端需另行设计容器/OS sandbox，不能靠 worker、vm 或删几个环境变量替代。

插件包不能自称“官方”而得到主线程权限；内置身份来自应用构建清单。校验和保证内容一致性，不等于作者身份可信。

## 5. 生命周期内核选择

推荐首期使用少量专用 registry + `DisposableScope` + 显式依赖图。首期需要解决的是确定的贡献注册、启停与 IPC，不需要完整动态 DI、waterfall 拦截、脚本表达式配置或自定义模块解释器。

公共 SDK 保留进程级 `activate(ctx)` / `deactivate()`，增加工作区级 `activateWorkspace(ctx)` / `deactivateWorkspace(ctx)`；两级注册分别纳入 scope。一个插件进程可服务多个工作区，局部禁用只关闭目标工作区接纳入口并撤回该 scope，不能调用进程级 deactivate。后台任务统一登记到宿主任务账本；生命周期、工作区删除和业务启动共用接纳屏障，详见 [流程](./flow.md)。

若后续实际出现服务动态替换、复杂依赖重启，再以兼容适配器评估上游 Cordis。不会依赖 DeepSeek 的 vendor 私有 API，也不在首期同时维护两套生命周期实现。此取舍减少拥有的框架概念，但仍必须实现并验证依赖解析、激活回滚、反向释放和故障收敛。

服务端唯一 PluginManager 放在 `globalThis.__ptPluginManager`，与项目现有约定一致。自定义服务器负责启动和关闭，Next API 仅调用 accessor，不能因模块重复求值/HMR 再启动进程。该共享仅适用于当前同一 Node 进程；未来独立 Web worker 必须改为 IPC，不能假设跨进程共享 globalThis。

不在每次请求重新扫插件目录，不在客户端等待所有插件就绪，不让插件启动阻塞 tmux attach。生产更新以版本切换和受控重启生效，开发热更新不是首期承诺。

## 6. 分期与退出条件

| 阶段 | 交付 | 完成后才进入下一阶段 |
| --- | --- | --- |
| P0：建立边界 | 清单校验、注册/撤销、命令、视图、领域适配器；现有面板映射 | 默认功能回归；无外部插件时行为等价；基线性能记录 |
| P1：用户定制 | 桌面/移动共同贡献、显隐/排序/区域、保存/恢复、官方功能试点 | 完成 PL-01/02/06/08 及 PL-27 官方视图试点，用户无需写代码即可定制工作台 |
| P2：外部插件闭环 | 本地包安装、Webview、后端进程、RPC、启停、更新回退、终端绑定/后台管理、固定扩展目录、SDK 示例 | 一个完整外部插件不改核心即可安装；PL-03 至 PL-27 对应验证完成 |
| P3：深化生态 | Provider 小接口、工具结果 renderer、可替换侧栏实现、开发模板完善 | 至少两个独立场景证明接口可复用，再承诺 API v1 稳定 |
| 后续单独需求 | 插件市场、签名发布、远程仓库更新、多用户授权、OS 沙箱 | 不作为 P1/P2 前置条件 |

推荐第一条纵向用例：“工作区概览”插件读取宿主工作区摘要，在侧栏贡献入口，在内容区显示面板，并调用自身后端生成只读概览。它能验证双端和配置闭环，又不需要修改 Agent 状态机。第二条采用现有 Git 侧面板的界面适配，验证真实复杂 UI；Git 执行仍由宿主服务负责。最后才迁移 Claude/Codex Provider，避免把最复杂的兼容逻辑作为首个试验。

## 7. 成本与成功指标

记录每次示例或真实扩展所改的宿主业务文件数、增加扩展点数、插件兼容失败数、安装到首次可用的步骤数和故障恢复耗时。目标是第二个独立插件能仅用已有 SDK 交付，普通用户不必理解依赖图。

性能在同机器、数据集、构建模式下比较中位数和 P95：默认冷启动、缓存切换、打开插件、禁用后的资源回落。首期性能预算建议为默认工作台关键路径不因可选插件新增串行等待；数值阈值在 P0 基线测量后确定，不宣称未经验证的提速或维护成本下降比例。

SOLID 落到宿主/插件职责和小服务接口；DRY 落到单一协议、共享贡献和既有领域服务；KISS/YAGNI 落到固定扩展点、单一加载方式以及推迟市场和动态依赖注入。
