# 清单、SDK、协议与存储

本文描述外部插件目标接口。P0 已实现的内置契约及其精简信封见 [P0 生命周期与 RPC](./p0.md)。首个公开 SDK 使用 `0.1` 预览契约；待独立插件验证后再发布稳定 v1。本文代码片段用于说明边界。

## P2 预览实现范围

本节记录截至 2026-12-18 的实际契约。后文是完整目标接口，示例包含尚未开放的能力。可以直接安装的归档、源码和打包步骤见[工作区概览示例](../../../../../examples/workspace-overview/README.md)。

管理请求随界面作用域取消。`/api/terminal-resources` 在取得终端锁和工作区快照后检查断连，变更还在读取索引和检查会话后复查。已开始写入或执行的操作沿用原有收尾和恢复逻辑，断连不保证回滚。退出停用确认时使用独立的 5 秒请求发送 `abort`，未成功送达时由服务端按原有 120 秒期限释放预留。

- `.pmux` 为 UTF-8 JSON，包含 `formatVersion: 1` 和 `files` 数组。每项只有 `path` 和 `content` 两个字符串。文件集合固定为 `plugin.json`、`dist/webview.json` 及按需声明的 `dist/server.mjs`。整个归档最多 8 MiB，清单 32 KiB，内联资源每项 2 MiB。预检检查路径、重复项、清单、脚本语法和常见外部资源引用。包检查不执行插件代码，不安装依赖。运行时隔离依赖响应级 CSP 和专用通信端口。
- SDK 范围固定为 `~0.1.0`，Node `>=24`，平台为 Web 或 Electron。命名空间不能占用 `core` 或 `builtin`。依赖按精确版本解析，缺失、版本不符或循环拒绝安装。每个节点最多 64 个安装记录。开放 `workspace.read`、`jobs.start` 及[终端协议](./terminal.md)列出的五项终端权限。`resource.kind` 支持 `none` 与 `terminal`，按侧栏入口打开右侧面板，手机 `fullscreen` 或 `hidden`。支持普通布尔配置、无参客户端命令、单例工具面板、多实例 Tab 及其自有后端方法。
- `GET /api/plugins` 返回管理快照。`POST /api/plugins/install` 传 `{ source, text }` 进行静态预检，传 `{ expectedRevision, id, hash, change }` 显式安装或更新，`change` 含 `action`、`source`、`text`。`PATCH /api/plugins` 使用相同版本信封，动作有 `enable`、`disable`、`inherit`、`settings`、`rollback`、`uninstall` 及节点级 `safeMode`。启用须 `trust: true`，`scope` 为工作区 ID 或全局默认 `null`。配置跟随版本，更新与回退清除授权及范围。卸载移除记录，保留归档。相同内容安装不变更 revision。
- `POST /api/plugins/:id/grants` 开启实例，也通过 `action` 支持 `renew`、`release` 和 `cancel`。授权有效期 120 秒，前端每 45 秒续期，释放幂等。资源地址和 RPC 地址沿用下方目标协议，宿主通过 `x-pmux-plugin-grant` 传递授权。插件代码拿不到此头。服务端在进程和工作区激活阶段分别使用 10 秒期限，普通 RPC 30 秒，退出 5 秒。并发上限每工作区每插件 8 个调用，单次 RPC 1 MiB。
- 管理快照保存在 `workspaces.json` 的 `extensions` 字段，使用既有写锁和原子替换。包按 ID、版本和 SHA-256 作为不可变 JSON 数据存放。安全模式、停用、升级、卸载、删除工作区会撤销受影响的授权。同步事件只传失效通知。重新连接后刷新快照，用户可重新打开视图，旧命令不重放。
- `jobs.start` 仅对后端 RPC 开放。`await ctx.jobs.start({ title, idempotencyKey }, run)` 返回 jobId，执行函数接收 `{ jobId, workspaceId, signal, settings }`。同一工作区、插件和内容版本在保留记录内按键去重。每插件每工作区最多 8 个活动任务，每节点最多 128 个，后续登记时保留最近约 1000 条终态。宿主 `GET /api/plugin-jobs` 列出全节点摘要，`POST /api/plugin-jobs` 传 `{ action: 'cancel', jobId }`。与运行中终端分别管理。见[计时器示例](../../../../../examples/plugin-jobs/README.md)。
- P2-10 起，外部单实例工具面板的 `placements` 必须包含 `sidebar.views` 和至少一个 `panel.right` 或 `panel.bottom`。默认位置取第一个声明的工具面板。工作台 `PATCH` 的 `patch.views` 以 `pluginId/viewId` 为键存储 `visible` 和 `dock`，`patch.viewOrder` 为完整键的有序数组。服务端按已安装清单验证引用和位置。手机作用域不写入停靠位置。隐藏仅影响入口。
- P2-11 起，宿主在 `extensions` 安装项内保存 `closePolicies` 及单级 `previousClosePolicies`。新版终端声明不支持旧后台策略时将该层显式设为询问，避免意外继承其他层的结束策略。回退交换版本及对应策略。终端资源与工作台布局独立持久化。
- P2-12 起，直接 `PATCH` 停用以及导致停用的 `inherit` 需改走下述生命周期接口。前端命令投递前通过原实例 grant 登记 `command`，完成时用 `complete` 释放。续期、主动释放和取消走原控制通道。
- P2-13 增加 `tab.views`。宿主 `POST /api/plugins/tabs` 传 `workspaceId`、`pluginId`、`viewId`。`action: create` 另传 `paneId`、`expectedRevision`、`platform` 和 `mobile`，返回 `panelType: extension`、`extension: { pluginId, viewId }` 的 Tab。分屏增加 `orientation: horizontal | vertical`，返回新布局，新增窗格使用全新 Tab ID。`action: close` 另传 `tabId`，按当前布局定位，仍有绑定时拒绝。授权和绑定操作传相同 `tabId`，省略时只匹配工具面板。Webview 可读 `window.pmux.tabId`，它是逻辑标识，不授予操作权限。
- 新版宿主创建和分屏传 `requestId`，随 `extension` 一起保存。相同工作区内重复请求复用仍存在的同一插件和视图的 Tab，分屏返回当前布局。标识冲突拒绝。兼容省略该字段的旧请求和布局。关闭时返回 `TERMINALS_ACTIVE` 表示必须先按终端策略处理绑定。
- P2-14 增加 `window.detached`。宿主为分离实例申请新授权时带 `detached: true`。插件通过 `window.pmux.setDirty(true)` 声明临时编辑，保存或放弃后传 `false`。宿主阻止带草稿的主动交接。插件不得依赖临时 DOM 跨挂载保存。见[交接流程](./flow.md#8-自由窗口交接)。
- P2-15～16 增加 `contributes.slots`、更丰富的普通设置和 `window.pmux.slots` 只读目录。见[贡献协议](./extension-points.md#4-预览协议)，覆盖上述仅布尔配置的初始限制。客户端命令不接受插件自定义参数。由 Tab 工具栏或菜单触发时，宿主额外传入 `{ sourceTabId }`，与执行实例的 `window.pmux.tabId` 分开。登记 `command` 时由服务端在授权所属工作区复核来源标签，已删除则返回 `NOT_FOUND`，不投递。
- `PATCH /api/workbench` 的 `patch.slots` 以动作或状态位置为键。每个位置接受 `visible` 的部分更新和 `order` 的有序数组，均使用 `pluginId/slotId`。服务端只接受已安装清单在该位置声明的条目。移动端不能写入手机隐藏的视图命令。保存排序保留该层暂缺条目的相对位置，重置沿用作用域清除流程。
- 本批不提供业务数据迁移、跨版本持久视图状态、主题和预设贡献或任意扩展点。后端子进程拥有服务用户的系统权限，启用前必须信任包作者。静态检查不承担判定代码可信性的职责。

## 1. 插件包

包为预构建归档，至少包含 `plugin.json` 和被清单引用的资源，可同时包含 `dist/server.mjs` 与 Webview 资源。前后端共用插件 ID、版本和发布 revision，不能分别漂移。外部包依赖自行打包，首期不支持安装时跑 lifecycle scripts、native addon 或自动执行 npm install。

```json
{
  "manifestVersion": 1,
  "id": "team.workspace-overview",
  "name": "工作区概览",
  "version": "0.1.0",
  "engines": { "pluginApi": "~0.1.0", "node": ">=24" },
  "platforms": ["web", "electron"],
  "entry": {
    "server": "dist/server.mjs",
    "webview": "dist/webview.json"
  },
  "activation": ["onView:overview", "onCommand:refresh"],
  "dependencies": {},
  "permissions": ["workspace.read", "storage.self"],
  "contributes": {
    "views": [{
      "id": "overview",
      "title": "工作区概览",
      "renderer": "webview",
      "placements": ["sidebar.views", "panel.right", "tab.views", "window.detached"],
      "mobile": "fullscreen",
      "resource": { "kind": "none" },
      "state": { "version": 1, "readableVersions": [1] }
    }],
    "commands": [{
      "id": "refresh", "title": "刷新工作区概览",
      "execution": "client", "viewId": "overview", "onMissingView": "open"
    }],
    "settings": {
      "type": "object",
      "properties": { "showPaths": { "type": "boolean", "default": false } },
      "additionalProperties": false
    }
  }
}
```

本地 ID 由宿主限定为 `team.workspace-overview/overview` 等完整 ID。插件 ID 用受限小写字符集，拒绝路径分隔、`..`、控制字符和保留的 `core.*`；目录键由宿主生成。清单资源均是包内相对路径，校验 realpath，拒绝绝对路径、符号链接逃逸、重复文件与超限解压。

SDK API 范围、运行平台、依赖图、配置 schema 和资源存在性必须在激活前通过校验。默认只支持单安装单版本；依赖不满足时显示缺失原因，不自动下载安装。必需依赖拓扑排序，循环和重复 ID 拒绝；首期不做可选依赖自动重接和跨插件直接 import。

代码依赖和能力依赖分开：包内实现依赖被打包；`dependencies` 是已安装插件及版本要求；宿主能力由 permissions 与 SDK capability 查询表达。依赖插件不能借消费者的权限执行；它自己的 backend activation 也必须显式允许该工作区。

## 2. SDK 的最小公开面

```ts
type TDispose = () => void | Promise<void>;

interface IPluginModule<TProcessContext, TWorkspaceContext> {
  activate: (ctx: TProcessContext) => void | Promise<void>;
  activateWorkspace?: (ctx: TWorkspaceContext) => void | Promise<void>;
  deactivateWorkspace?: (ctx: TWorkspaceContext) => void | Promise<void>;
  deactivate?: () => void | Promise<void>;
}

interface IPluginScope {
  signal: AbortSignal;
  add: (dispose: TDispose) => TDispose;
}

interface IPluginCallContext {
  workspaceId: string;
  processGeneration: number;
  workspaceGeneration: number;
  signal: AbortSignal;
  requestId: string;
}
```

每个 `register`、`on`、`watch` 自动登记到所属 scope，并返回同一个幂等 disposer；调用者不需要再登记一次。`scope.add` 用于插件自身资源。activation 部分成功后抛错也会释放已登记资源。持久领域对象不进入临时 scope：卸载视图的 disposer 不能顺带 kill tmux。

| Client SDK | Server SDK | 契约 |
| --- | --- | --- |
| `commands.execute(id, args)`、`commands.register(id, schemas, handler)` | `commands.register(id, schemas, handler)` | execution 明确 client/server；注册端必须匹配清单，输入/输出校验 |
| `rpc.call(method, input, options)` | `rpc.register(method, schemas, handler)` | 默认只能调用本插件命名空间；支持取消/期限 |
| `events.subscribe(topic, listener)` | `events.publish(topic, payload, scope)` | topic 与 payload schema 登记；按权限及工作区过滤 |
| `workspace.getSummary()` | `host.workspace.getSummary(context)` | 返回明确的投影，不暴露原始 store |
| `views.open(viewId, state)` | 无直接 DOM 能力 | 宿主创建 Tab/面板并管理实例 |
| `settings.get/update()` | `settings.get(context)` | 宿主校验 schema、作用域、revision 和授权 |
| `theme.subscribe()`、`ui.notify()` | `log.info/warn/error()` | 不允许直接调用 Electron IPC；日志脱敏 |
| `storage.get/set()` | `storage.get/set()` | 仅自身命名空间，容量上限、scope 和 schemaVersion |
| `jobs.list()`、`jobs.cancel(jobId)` | `jobs.start(spec, run)` | 宿主先登记再运行，取消绑定 AbortSignal；不能登记别的插件任务 |

终端绑定与 create/attach/read/send/requestClose/requestTerminate 的专用契约见 [终端协议](./terminal.md)，位置注册与 contributes.slots 的结构见 [扩展点目录](./extension-points.md)。不得通过通用 rpc 或 disposer 绕过这些资源规则。

浏览器 SDK 不提供 `ctx` 任意属性反射。后端 `host.*` 也不暴露 `req/res`、裸 `fs` broker、`process.env` 或任意 shell 执行服务。Provider 的启动/检测能力后续设计为独立小接口，而非直接导出目前巨大的 `IAgentProvider`。

示例用例的契约是 `overview.get({}) → { name, sessionCount }`。服务端 handler 使用宿主注入的 `IPluginCallContext` 获取当前工作区摘要；浏览器 Webview 只调用自己的 `rpc.call('overview.get', {})`。工作区不从插件输入推断，切换后旧 handler 的响应不会写入新实例。

官方内置 UI 另有 `views.register`/`slots.register` 的 React adapter，属于随应用构建的内部接口。外部 UI 仅通过清单贡献和 bridge，不把 `React.ComponentType` 作为可跨进程协议。

### 2.1 前端命令投递

清单中命令必须声明 `execution: client | server`。client 命令同时声明目标 viewId 和 `onMissingView: open | reject`；server 命令要求 server 入口。示例刷新命令由 Webview 的 `commands.register('refresh', ...)` 处理，再调用其后端 `overview.get`；纯前端插件可用同一注册接口完成本地操作。

宿主按发起窗口、工作区及显式 instanceId 定位。Tab 动作固定指向该 Tab 实例；工作区动作选当前窗口中匹配 viewId 的活动实例，多个非活动候选则让用户选择，不能任意广播。没有实例时，open 通过普通视图创建流程打开一个实例，等待有限期的 ready/handler 注册后投递一次；reject 返回 `VIEW_NOT_OPEN`。CLI 或后台无窗口上下文时返回 `CLIENT_CONTEXT_REQUIRED`，不擅自选择其他窗口。

自由窗口属于来源工作台的展示范围。宿主为同一逻辑视图维护临时映射 `(来源窗口 ID, 节点 ID, workspaceId, 逻辑视图 ID) → 当前承载窗口 ID、instanceId、交接代次`。它不进入共享布局，也不改变 Tab、面板或 terminalResourceId。分离后，明确指向该逻辑视图的命令只投递给当前承载实例；普通工作区命令仍按上述规则选择，不能把占位和分离窗口算两份候选。重握手或放回时保留尚未受理的命令和关闭请求，承载者就绪后再投递，已受理的动作不重放。独立窗口没有跨工作区或跨节点授权。

`window.detached` 只声明允许的展示位置，清单不接收窗口 URL、脚本、preload 或系统窗口选项。由宿主基于用户动作发起交接；新实例重新鉴权，使用独立 grant 和 MessagePort，不经 URL、拖动数据或跨窗口广播传递 token、grant、终端内容或插件代码。原窗口 grant 不可继承。外部视图始终在受限 iframe 内，由同源工作台外壳执行第 3.1 节装载流程。

bridge 使用 `command.invoke/result/cancel`，包含 invocationId、instanceId、两个 generation 和 contentRevision。命令登记在 view scope，关闭/刷新实例即撤销。宿主检查清单、权限和输入 schema 后才能投递；实例卸载、超时或工作区切换取消请求并丢弃旧响应。重连不重放命令；创建视图的并发请求按目标窗口/工作区/view 去重，但不同用户命令保留各自 invocationId。

### 2.2 宿主任务账本

P2-12 的 `POST /api/plugins/lifecycle` 使用插件管理接口相同的节点、认证和同源检查。`action` 对应下列操作。

| 操作 | 参数与结果 |
| --- | --- |
| `prepare` | 带 `id`、`hash`、`expectedRevision`、`mode`。`workspace` 和 `inherit` 必须指定 `workspaceId`。`default` 仅影响继承默认值的工作区，`all` 包含显式启用的工作区。服务端计算目标和代次，冻结后返回 `operationId`、剩余秒数和按工作区分组的插件、任务、请求数及保留终端名称。 |
| `status`、`abort` | 传 `operationId`。前者重新读取任务和请求，后者放弃确认。120 秒为固定期限，轮询不续期。 |
| `confirm` | 传 `operationId` 及 `cancelActive`。有请求或任务时必须明确同意取消，等待期间由用户在工作完成后确认。复核版本、工作区和代次，在 `extensions.stops` 写入意图后开始异步清理。 |
| `retry` | 传已确认的 `operationId`，重新核对任务退出和清理结果，或补写配置。局部失败后全局停用需要单独执行 `prepare` 和 `confirm`。 |
| `activate` | 传 `id`、`workspaceId`、`expectedRevision`、`platform`，对故障插件或其消费者的依赖链按序重试一次，不创建视图或重放业务。 |

`GET /api/plugins` 在持久化状态之外返回 `frozen`、`failures` 和按操作编号索引的 `phases`。准备中的预留只在当前宿主内生效。已写入的 `stops` 在配置最终提交前一直禁止对应范围激活，重启也生效。`stopping`、`cleanup-pending`、`save-pending` 分别表示清理中、清理待重试、清理结束但配置待保存。旧配置缺少 `stops` 视为空。

后台工作必须调用 `jobs.start({ idempotencyKey, title }, run)`。宿主在该工作区的接纳屏障内原子检查授权、代次和幂等键，持久登记 jobId 与 `starting` 状态，再确认启动票据。SDK 仅在确认后调用 run；返回给客户端的 jobId 必须已登记。启动失败转为 failed，不能把异步闭包放到 RPC 返回后脱离登记执行。

账本记录 pluginId、contentRevision、workspaceId、processGeneration、workspaceGeneration、jobId、状态、时间和安全错误摘要。状态为 starting/running/cancelling/succeeded/failed/cancelled/interrupted；所有非终态都计入活动任务。完成事件按任务身份和代次幂等写入，不能靠 grant 失效让取消中的任务从计数消失。进程崩溃或宿主重启将未终结任务标为 interrupted，不自动重放副作用。

run 接收宿主取消信号和限定工作区能力；取消先写 cancelling，再通知执行端，收到结束确认后才写 cancelled。宿主提供固定的 list/cancel 管理入口，不依赖插件 RPC 仍可调用；业务自己的 start/status/cancel RPC 只能包装账本，不能另建事实来源。P2 后台业务任务必须属于一个已启用工作区；安装级 activate 只注册处理器，不创建无作用域任务。可信后端若绕过 SDK 自行启动未登记工作，不在受支持契约内，管理界面不能承诺能发现任意 OS 副作用。

## 3. 网关与远程协议

| 拟议接口 | 用途 |
| --- | --- |
| `GET /api/workbench`、`PATCH /api/workbench` | 读取/保存布局偏好；workspace/device 作用域、expectedRevision 和字段合并 |
| `GET /api/plugins` | 管理清单及后端状态；不含秘密值 |
| `GET /api/plugins/manifest?workspaceId=...` | 当前可用贡献、协议版本、epoch、contentRevision、平台和能力投影 |
| `POST /api/plugins/install` | 上传本地包，得到校验结果与待启用记录；不会自动执行 |
| `POST /api/plugins/:id/enable`、`disable` | 带版本与作用域的管理动作 |
| `PATCH /api/plugins/:id/settings` | schema 校验、expectedRevision、字段更新 |
| `POST /api/plugins/:id/update`、`rollback`、`uninstall` | 更新/回退/移除包；保留数据为默认 |
| `POST /api/plugins/:id/rpc/:method` | 有界业务 RPC；长期工作返回 jobId |
| `POST /api/plugins/:id/rpc-cancel` | 取消本调用者拥有的 requestId；重复取消幂等，不允许跨 grant 取消 |
| `GET /api/plugin-frame` | 仅宿主固定 bootstrap；无插件代码/数据的匿名入口，响应强制 sandbox |
| `GET /api/plugins/:id/webview-package/:revision` | 宿主认证获取 JSON 资源包；不是浏览器可导航执行的插件 HTML/JS |
| `POST /api/plugins/:id/grants` | 创建/撤回受限 Webview 或后台工作区能力会话 |
| `GET /api/plugins/:id/jobs`、`POST /api/plugins/:id/jobs/:jobId/cancel` | 宿主任务账本投影与授权取消，不依赖业务 RPC |
| `GET /api/plugin-operations/:operationId`、`POST /api/plugin-operations/:operationId/cancel` | 查看/取消管理事务；取消入口不等待被取消事务持有的锁 |

这些路由归宿主所有，插件只注册 method 与 schema，不能注册 Next 页面、HTTP middleware 或替换 `/api/config`。新增薄路由进入现有 Pages Router；安装包不加入 Next 编译图。安装资源存储在运行时数据目录，生产打包也可加载。实施前必须读取实际安装版本的 Next 文档，验证 dev/standalone/Electron 三条路径。

复用现有 cookie 或 CLI token 认证，但插件 IPC 和 iframe 永远拿不到完整 CLI token。除不含插件内容的固定 `/api/plugin-frame` 外，所有新增路由显式鉴权；资源不能因后缀或 `proxy.ts` matcher 例外绕过检查。浏览器写操作校验 Origin/CSRF；CLI 使用明确 token 模式。资源 URL 不携带凭证，service worker 不缓存私有清单或资源包。

Webview 经宿主 bridge 发起调用，宿主添加服务端签发的短期 opaque grant。服务端根据 grant 查插件 ID、workspace、instance、version、允许方法；不信任请求体自称的 pluginId/workspaceId。Client manifest 只公开可读配置和可用贡献；grant 不广播给其他客户端。可信后端 IPC 的身份由父进程通道决定，不靠子进程自己填写身份。

调用 envelope 包含 protocolVersion、requestId、runtimeEpoch、processGeneration、workspaceGeneration、contentRevision、method、payload；视图调用另带 instanceId。工作区及调用者由认证上下文注入。响应使用 `{ ok: true, data }` 或 `{ ok: false, error: { code, message, retryable } }`。稳定错误码至少含 `INCOMPATIBLE_API`、`DEPENDENCY_MISSING`、`PERMISSION_DENIED`、`PLUGIN_DISABLED`、`STALE_REVISION`、`TIMEOUT`、`CONFLICT`、`UNAVAILABLE`、`VIEW_NOT_OPEN`、`CLIENT_CONTEXT_REQUIRED`、`SCOPE_QUIESCING`、`WORKSPACE_DELETED`、`VIEW_STATE_INCOMPATIBLE`、`ALREADY_COMMITTED`、`RECOVERY_REQUIRED`。

首期建议默认激活期限 10 秒、普通 RPC 30 秒、退出清理 5 秒、消息体上限 1 MiB、每插件每工作区并发 8。它们是宿主管理策略的默认值，管理员可在定义范围内调整，插件只能申请更小期限。超限返回结构化错误，不无限排队。超时发出取消，但不声称副作用已撤销；写操作不自动重放，需要幂等键的能力由实际资源 owner 持久去重，无法确认时返回“结果未知”。

客户端 AbortSignal 经 bridge 发送显式取消，宿主向对应 IPC 请求传播；页面关闭或网络中断仍由服务端期限兜底，不能假设 HTTP 连接关闭一定能中断 handler。长期任务由具名业务 RPC 调用 jobs.start，并通过同一账本查询/取消；普通 RPC 不得返回成功后继续未登记的后台工作。

事件采用显式 topic/schema 白名单，不转发所有 status/timeline 消息。首期只做状态失效通知：event 携带 epoch、单调 seq、processGeneration、workspaceGeneration 和 workspace；重连或发现 seq 缺口后重新获取快照，不依赖无限日志补发。新事件类型复用现有 sync 通道，但按连接的订阅和权限定向发送，不能直接调用当前向全部 clients 广播的 `broadcastSync` 发送私有数据。

### 3.1 Webview 资源装载协议

首期只支持 `webview-v1`：`dist/webview.json` 包含 formatVersion、单个 classic IIFE 的 script 文本、styles 文本以及已内联为 data URL 的图片/字体。开发工具将 React 等依赖、静态 import 和 CSS 资源预先打包；运行时 module script、dynamic import、外链脚本、外链样式、Worker 和任意包内 HTML 导航均不支持。产物检查拒绝未解析外部依赖，不假定普通 Vite HTML 产物可直接安装。默认包上限 8 MiB、单个内联资源 2 MiB，独立于普通 RPC 的 1 MiB 上限。

1. 宿主先为当前实例获取受限 grant，然后以自身认证和该 grant 获取 JSON 资源包。服务端核对当前 revision、workspace、instance 和代次，返回 `application/json`、`nosniff`、`Content-Disposition: attachment`、`Cache-Control: no-store`，并附拒绝执行的 CSP。不得返回可直接执行的原始 HTML/JS；原先的 assets 通配路由取消。目录浏览、开发模式或既有文件预览接口也不得把安装目录中的文件另行作为同源可执行页面提供，统一走拒绝或 attachment 策略。该判断基于解码、规范化和 realpath 后的目标，覆盖符号链接等别名，不能仅匹配请求 URL 前缀。
2. 宿主创建指向 `/api/plugin-frame` 的 iframe。该固定响应仅包含宿主审计过的 inline bootstrap，响应头使用 `sandbox allow-scripts; default-src 'none'; script-src 'nonce-<随机值>'; style-src 'nonce-<随机值>'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`，并设置 no-store、nosniff、Referrer-Policy: no-referrer。nonce 由服务器生成，不使用插件输入；sandbox 必须是 HTTP 响应头，不能仅靠 meta 或外层 iframe 属性。
3. bootstrap 顶层打开时不启动。嵌入时宿主核对 iframe.contentWindow，发送每实例随机 challenge 与 MessagePort；bootstrap 仅接受 `event.source === parent` 且来源匹配服务器明确配置的工作台 origin 的握手。宿主验证通过专用端口返回的 challenge；不得用 `origin === 'null'` 认证来源。更改端口/代理来源时使用明确 allowlist，不反射任意请求 Origin。
4. 宿主核对待装载实例、hash 和最新授权后，通过该端口一次性发送资源包及非秘密上下文。bootstrap 限制大小/格式，向固定容器写入 CSS，并以自己的 nonce 创建 classic script 运行 IIFE；端口不接受第二次装载或替换代码。SDK 的 ready 确认才允许命令投递。整个过程没有 iframe 发起的认证 fetch、模块依赖请求或 CORS 放宽；grant 留在宿主代理中，不交给插件 JS。
5. 内容版本变化、停用、实例关闭和授权撤销均先禁止后续交付，关闭端口并移除 iframe；已下载字节不视为仍有权限。重连使用新实例及 grant 重新核验；不能在旧 iframe 恢复运行旧包。Web/Electron 都加载同一 bootstrap，Electron 不注入 preload。

bootstrap 还须通过第二条独立 CSP 响应策略 `script-src 'unsafe-inline'; style-src 'unsafe-inline'` 限制脚本/样式为内联，两条策略同时执行、取交集，不能合并到同一个 directive。原因是单独的 nonce 策略也会放行带正确 nonce 的外链脚本；第二条策略无 URL 来源，阻止插件复用 nonce 加载外部代码，第一条仍要求所有内联脚本/样式带 nonce。此组合及资源包在 Web/Electron 的实际支持属于 PL-13/14 浏览器验收。

直接打开资源包只能下载/显示 JSON；直接打开 bootstrap 没有插件内容；即使其他宿主页面将 bootstrap 放入允许 same-origin 的 iframe，响应 sandbox 仍使其 opaque。现有浏览器 Tab 和通用文件预览属于必要的绕过测试。该协议隔离宿主 DOM/凭证，仍不承诺能收回已经被可信插件读取的数据或阻止所有资源消耗。

## 4. 能力与作用域

| 能力示例 | 授权范围 | 约束 |
| --- | --- | --- |
| `workspace.read` | 已启用工作区 | 读取摘要；正文、绝对路径等独立投影 |
| `session.read` | 工作区/会话 | 默认不授予；保留 Agent 根身份与历史边界 |
| `terminal.send` | 指定 Tab/会话 | 独立敏感能力；走宿主现有输入 gating，不绕过运行状态 |
| `terminal.create` / `terminal.attach` / `terminal.read` / `terminal.terminate` | 已启用工作区内的特定终端资源 | 分别授权创建、附着、读取和请求结束；绑定不等于取得全部能力，见终端协议 |
| `git.read` | 工作区目录 | 由既有 Git 服务执行；不返回任意文件 |
| `storage.self` | plugin + global/workspace | 自身数据，不读其他插件数据 |
| `network.fetch` | 域名/协议白名单 | 限制重定向、解析后地址和响应体；不把 localhost 当万能出口 |
| `secrets.use` | plugin + 已授权 secret 名称 | 仅后端用途；客户端只知道是否已设置 |

启用范围不等于 UI 当前工作区。后台任务持有显式 workspace scope，切换前台不会改变它的工作区。权限撤销要取消对应在途 broker 调用、撤回订阅并清理 scope。安装级启用、全局默认与工作区显式覆盖以管理端解析结果为准；任一依赖在目标工作区被禁用，消费者在那里不可用。

运行时身份分层：runtimeEpoch 标识服务器启动；processGeneration 标识插件进程；workspaceGeneration 标识某插件在某工作区的一次激活；instanceId 标识窗口中的单个视图。局部失效只递增对应 workspaceGeneration；进程更新/崩溃才使全部工作区失效。进程级 activate 只获得注册和日志接口，业务能力必须来自 workspace/call context，不可缓存全局“当前工作区”。

每个 plugin/workspace 都有 open/quiescing/closed 接纳状态。RPC 分发、jobs.start、grant 签发及宿主自动任务调度共用该屏障；已接受的请求登记执行票据。jobs.start 即使来自旧请求，也必须重新检查 open；屏障关闭后只能继续已登记 starting/running 的任务，不能新增任务。配置/存储/布局写入在真正提交时再次核对工作区存在性、代次及票据；检查通过后到写入提交必须处于同一 owner 临界区，不能检查完再异步写出迟到数据。工作区删除以宿主 workspace 生命周期为权威，详细顺序见流程；单纯切换前台不触发 scope 删除。

单安装共享登录并不支持区分多个用户角色；持有当前安装完整管理凭证的人可以管理插件。若将来开放多人协作，需先新增用户授权边界，再提供远程安装权限。

## 5. 持久化和旧格式

| 位置 | 内容 | 写入责任 |
| --- | --- | --- |
| `~/.purplemux/workspaces.json` 的 `extensions` | schemaVersion、已选插件版本/内容 hash、启用范围、能力授权、非秘密配置、单调 revision | 宿主现有写锁下按字段合并 |
| 同文件的 `workbench` | 默认预设、全局/工作区/desktop/mobile 覆盖、revision | 布局偏好服务，不覆盖旧 workspace 字段 |
| `~/.purplemux/workspaces/{id}/layout.json` | 既有 Pane/Tab 及新 view/resource/state | 布局服务 |
| `~/.purplemux/plugins/{safe-id}/{version}-{hash}/` | 不可变已安装包 | 安装器，校验后原子发布 |
| `~/.purplemux/plugin-data/{safe-id}/{scope}/` | 插件业务数据及 dataSchemaVersion | storage broker，不能作为另一份启用配置 |
| `~/.purplemux/plugin-secrets/{safe-id}.json` | 新插件秘密，0600，或后续 OS credential adapter | 专用 secret store；不进入普通 GET/广播 |
| `~/.purplemux/plugin-transactions/` | 更新 journal、备份位置和迁移阶段 | 安装器；启动时先恢复未完成事务 |
| `~/.purplemux/plugin-jobs/` | 宿主任务账本及中断状态，按保留策略裁剪终态 | PluginManager；不由插件直接写 |
| `~/.purplemux/terminal-resources.json` | 宿主管理的终端身份、视图绑定、后台保留和恢复描述 | 终端资源 owner；不进入插件数据快照及版本回退 |

新配置公开面用显式允许列表，不能把 `extensions` 或 secret record 通过对象展开广播。现有 `toPublicConfig` 排除字段的做法不适合作为插件 secret 的载体。首期文件秘密存储不宣称加密，可信同用户 Node 插件仍有 OS 读取能力。

新布局模型以 `schemaVersion: 2` 区分。Tab 规范字段为 `view: { pluginId, viewId }`、`resource: { kind: 'none' } | { kind: 'terminal', terminalResourceId }`、`viewState: { version, dataRevision, data }`，保留既有 Tab ID/name/order 和 `agentState`。工作区工具面板的持久实例使用同一 view/resource/state 结构，存入该工作区布局中的独立字段；用户位置偏好仍在 workbench，不与终端绑定混用。这是拟议规范化模型，不是直接把现有 ITab 的所有必填字段一次删除。

兼容适配器将旧 `panelType` 映射到官方 view，缺省映射 terminal；旧浏览器视图映射 resource none，其余旧数据由适配器解析 sessionName，保留原关闭默认。P2 外部视图可声明 none 或 optional/required 终端绑定，由宿主授权创建/附着并生成 terminalResourceId；不能由插件写入任意 sessionName。关闭策略及独立后台索引以终端协议为准。

布局恢复按 resource 而非 renderer 是否存在判断 tmux。未知 view 保留占位；resource none 不调用 create/kill session。未知 Provider 的根绑定保留，禁止默认为 Claude、自动启动替代 Agent。所有创建/关闭/跨工作区移动/回收/状态初始化/CLI 查询路径都必须迁到同一资源适配器后，才能开放外部 Tab。

只存在旧内置 view 且未使用新终端策略时继续写兼容格式；首次写 v2 或后台保留索引前备份原布局。新宿主读取未知更高 schema 时进入只读恢复模式，不自动写默认数据。已经发布的旧宿主并不认识 v2 或后台资源索引，不能声称其能安全读写：降级须停止服务、备份新数据，先明确处置后台终端，再恢复迁移前快照；新插件 Tab 无法无损转为旧版本。插件版本回退和应用版本降级是两种不同操作。

旧配置无新增字段等同“官方插件默认启用、无外部插件、无布局覆盖”。服务端写入成功才递增 revision 和广播；磁盘失败不提前宣称配置已生效。多文件更新走 journal；不把原子 rename 误写成跨文件事务。

### P1 工作台偏好接口

`GET /api/workbench` 返回 `{ revision, scopes }`，旧数据缺省为 `{ "revision": 0, "scopes": {} }`。作用域键为 `global`、`workspace:<工作区 ID>`、`desktop`、`mobile`。每层可分别覆盖 `visible` 内的单个开关、整组 `order` 和 `dock`。预设展开为字段保存。`PATCH /api/workbench` 成功时返回新快照，例如以下请求修改全局的 Git 位置并隐藏编辑器。

```json
{
  "scope": "global",
  "expectedRevision": 0,
  "patch": { "visible": { "editor": false }, "dock": "panel.bottom" }
}
```

`patch: null` 清空所选层，`reset: true` 支持恢复后在同一草稿内继续编辑。可写动作限 `editor`、`splitRight`、`splitDown`、`equalize`、`git`。顺序禁止重复，解析时补齐新增动作，编辑保留已存的未知动作。停靠限 `panel.right`、`panel.bottom`、`sidebar.views`。移动层仅支持 `visible.git` 和 `dock`。`window.detached` 只在客户端临时生效。Git 打开状态和百分比仍写原布局的 `diffSettings`。

沿用宿主认证、节点校验和 RPC 错误映射，禁止缓存。写入要求 JSON（上限 16 KB），校验同源或可信 CLI。拒绝非法字段、跨站写、已删除工作区和旧版本，分别返回 400、403、404 和 409 `STALE_REVISION`。写锁内重新读盘校验，成功替换文件后发布 `{ type: 'workbench' }`，删除带有偏好的工作区时也更新版本并通知。

`workspaces.json` 文件无法解析或读取异常时拒绝覆盖。仅内部 `workbench` 损坏时保留合法版本、作用域内的合法显隐项、顺序和位置，缺失部分使用默认值。GET 不改盘，保存时写入修复后的偏好。工作台写入不按进程缓存去重，以支持备份恢复。最新 GET 可以接受较低版本，期间已有新写入则拒绝过时响应。旧服务缺少接口或读取失败时保留最近有效快照，初次读取失败用内置默认，设置页可重试，拿到有效快照才可应用。

### 5.1 viewState 与数据版本一致性

本节的视图状态集合同时包括 Tab 与工作区持久工具面板，均按稳定逻辑视图 ID 定位；下文提到 Tab 补丁的规则同样适用于面板。不能只快照 layout.tabs 而遗漏面板字段，也不能把客户端临时 Webview instanceId 当持久 ID。

每个 view 在清单声明 state.version、readableVersions 和可选的纯数据 migration 入口；写入只允许当前 state.version，读取前由宿主验证。viewState 还记录关联的 dataRevision，用于确认其引用的数据属于当前兼容快照；首次适配旧数据由宿主补齐版本。不能把未知版本对象原样交给旧 renderer，缺失/损坏状态与未来版本状态也不能混为同一种“默认空值”。

更新事务同时处理插件配置、plugin-data 和该插件拥有的所有 Tab 的 viewState。迁移输入是只读快照，输出为候选数据和按稳定 Tab ID 标识的状态补丁；通过目标 schema 及引用校验后，由布局服务发布，不让插件直接写 layout.json。事务期间仅冻结该插件的状态保存及相关 Tab 创建/关闭/跨工作区移动；其他插件和宿主布局仍可操作，提交只合并当前树中该插件字段。

回退优先使用目标版本显式支持且数据引用校验通过的当前状态；不兼容时，对仍存在、仍属该插件且工作区匹配的 Tab 恢复目标版本兼容检查点。升级后新建的 Tab、已跨工作区移动且引用不兼容的 Tab，保留 ID/位置/名称/资源，归档其当前状态及对应数据快照，显示不可用占位。用户可恢复较新插件，或明确选择重置该视图；不得自动清空未来状态。

已关闭 Tab 不复活，移动过的 Tab 不恢复旧 Pane/工作区，活动焦点不回滚。数据回退后每个待激活视图都需再次验证 dataRevision 与引用，失败则占位；不把完整旧 layout.json 覆盖当前布局。journal 将插件数据和视图补丁记录为同一提交集合，未提交前客户端不得看到混合版本，崩溃恢复完成前不激活相关视图。
