# 扩展点目录与注册契约

本文件是开放位置的唯一目录。P1 验证官方贡献，P2 按下表向外部插件开放，P3 的 message renderer 和主侧栏由独立增量规格补充运行时协议；未列出的宿主位置不接受注入。

当前预览包的 `placements` 接受 `sidebar.views` 入口与右侧、底部工具面板的组合，也接受 `tab.views` 单独声明或与工具面板组合。`window.detached` 只能附加到可打开的视图。动作、状态和设置由 `contributes.slots` 声明。见[预览接口](./api.md#p2-预览实现范围)。工作台设置中可调整入口顺序、可见性和允许的停靠位置。Tab 和独立窗口不作为停靠位置。移动端按声明全屏或隐藏，Tab 在主工作区内切换。其他目标位置未开放时，宿主拒绝清单。

## 1. 视图和动作位置

| ID | 实际位置 | 接受的内容 | 作用域与数量 | 定制及移动端 | 开放阶段 |
| --- | --- | --- | --- | --- | --- |
| sidebar.views | 工作区侧栏的扩展视图区域，位于核心项目导航之外 | viewId 引用 | workspace；多个入口，按需展开 | 显隐/排序；可在允许的右侧/底部区域间移动；手机为抽屉入口再打开全屏 | P2 |
| panel.right | 主内容区右侧工具面板 | viewId 引用 | workspace；多个页签，同时选中一个 | 显隐/排序/宿主尺寸；手机全屏 | P2 |
| panel.bottom | 主内容区底部工具面板 | viewId 引用 | workspace；多个页签，同时选中一个 | 显隐/排序/宿主高度；手机全屏 | P2 |
| tab.views | 主工作区 Pane 内的 Tab 内容 | viewId 引用 | workspace 内逻辑 Tab；可创建多个实例 | 沿用 Pane 分屏/排序/移动；手机 Tab 切换 | P2 |
| window.detached | 宿主创建的独立顶层窗口，可移至副屏 | 已打开且允许分离的逻辑视图 | 每个来源工作台内，同一逻辑视图至多一个分离窗口；一窗一视图 | 桌面拖出/菜单分离，放回原位；移动端沿用原展示 | P2 |
| workspace.actions | 工作区标题栏的扩展动作区 | commandId、标题、宿主图标键 | 当前 workspace；列表 | 排序/显隐；窄屏更多菜单，不得冒充核心删除按钮 | P2 |
| tab.actions | 单个 Tab 的动作工具区 | commandId 及展示元数据 | 当前 Tab；列表 | 排序/显隐；手机更多菜单 | P2 |
| tab.contextMenu | Tab 右键/长按菜单的扩展分组 | commandId 及展示元数据 | 当前 Tab；列表 | 分组内排序/显隐；手机长按或更多菜单 | P2 |
| status.items | 工作台底部状态栏的扩展区域 | 有界文本、语义状态、可选 commandId | window；列表 | 排序/显隐；手机状态面板；无任意 HTML | P2 |
| settings.sections | 设置页“扩展”中该插件的自有分组 | 配置 schema 或打开已声明 viewId 的入口 | installation/workspace；多个具名 section | 宿主表单；手机同字段；不能覆盖核心设置或终端关闭策略 | P2 |
| message.renderers | 会话消息内指定类型的内容区 | 类型与渲染器声明 | session/message kind；每类一个用户选定实现 | 受限 Webview 返回结构化文本；失败回落官方渲染 | P3 |
| sidebar.primary | 主侧栏的可替换内容区域 | 替代视图声明 | window；一个用户选定实现 | 受限 Webview 只覆盖内容区；核心导航/恢复入口仍由宿主保留 | P3 |

前四项是视图的停靠位置，第五项是同一视图的分离位置。三类动作位置只显示宿主按钮/菜单，不允许嵌入任意组件或 iframe。资源绑定属于 view 声明，同一工作区内移动侧栏/右侧/底部的同一逻辑视图保持逻辑身份与资源，不执行关闭策略。Tab 与工具面板之间 P2 不直接拖动转换；“新建 Tab”创建独立逻辑实例，是否附着同一资源由用户选择并授权。

每个普通 view 的 placements 至少包含一个停靠位置，可额外声明 `window.detached`。`sidebar.primary` view 只能声明该位置，且必须使用 `resource.kind: none`。仅声明自由窗口、把动作/状态项/设置字段直接作为窗口内容均拒绝。旧清单没有声明时保持原行为，不自动开启分离；不支持该位置的旧宿主按未知位置拒绝新清单。允许移动范围为“宿主支持范围 ∩ 插件 placements ∩ 平台能力”，不能从 tab.actions 移到全局状态栏以丢失 Tab 上下文。移动端全屏只是展示映射，不产生新的持久资源或独立关闭策略。

分离能力只允许用户从已打开的视图发起，不能由预设、插件启动或后台事件自动弹窗。P2 不支持窗口内再拆分、多个组件合并到一个自由窗口、任意子控件拖出或默认启动时自动重开。具体交互见 [界面](./ui.md#自由窗口)，交接顺序见 [流程](./flow.md#8-自由窗口交接)。

## 2. 非位置型扩展

P2 同时开放 contributes.commands、contributes.themes、contributes.presets。commands 是已有前端/服务端命令契约，入口通过上述动作引用；themes 仅提供宿主允许的颜色/字体等 token，presets 仅提供已开放位置的布局默认值。主题/预设由用户选择，不在安装时自动覆盖当前配置，也不能改变终端结束策略。自定义 CSS 继续走已有用户设置；不允许插件通过主题夹带任意页面 CSS/JS。Provider、消息渲染和主侧栏只按各自 P3 增量规格开放。

已选主题/预设贡献暂时不可用时，缺失部分以宿主默认展示并提示，保留用户选择和已有覆盖记录；不能清空布局或改变任何终端。重新可用时按已保存偏好解析，不用插件新默认覆盖用户显式设置。

没有开放任意全局顶部导航、核心项目树结构、登录页、应用根组件、终端底层 I/O、核心会话管理/插件管理/恢复入口，以及任意 Next 路由或 Electron IPC。需要新位置时先新增宿主契约、移动端映射和验收，再更新 SDK；插件不能仅凭自定义字符串创建宿主位置。

## 3. 清单和校验

view 本体放在 contributes.views；位置由其 placements 声明。动作、状态项、设置入口放在 contributes.slots，使用以下结构的列表（示例引用主清单已有 refresh 命令）：

```json
{
  "slots": [
    {
      "id": "refresh-action",
      "slot": "workspace.actions",
      "commandId": "refresh",
      "title": "刷新工作区概览",
      "icon": "refresh-cw",
      "order": 100
    }
  ]
}
```

设置 section 的 schemaRef 只能引用该插件 contributes.settings 中定义的字段；viewId/commandId 只能引用该插件已声明的本地 ID。status.items 用宿主有界更新协议设置文本和状态，不接受 HTML；具体长度等上限由 SDK schema 固定公布。window 级贡献没有隐式全局 workspace 授权，涉及工作区的命令必须取得明确目标，窗口无目标时禁用。

注册表检查 schemaVersion、完整 ID、slot、载荷类型、目标引用、平台、作用域及权限。未知位置、P3 入口、错误 payload、重复 ID、未声明命令、越界 placement 均在安装/激活前报结构化错误；安装不以“能解析 JSON”作为兼容成功。普通 list 的用户排序/显隐优先，未指定项按 order 再按完整 ID；默认 order=100，新安装项追加，不能抢占核心项。

登记的 slot 元数据由宿主只读发布，包含 contractVersion、payloadKind、scope、cardinality、支持平台与可移动位置；插件只能贡献条目，不能更改 slot 定义。scope、命令路由和资源授权分别校验，when 只控制显示。各插件贡献在其作用域清理时成组撤回，保留用户偏好以便重新启用。

PL-26 验收必须使用一个包含视图、动作、设置、状态、主题/预设的独立插件验证目录；包括未知位置拒绝、核心入口保护、重复安装排序稳定、跨端映射和非法拖动。本文定义协议范围，不表示所有位置已有实现。

## 4. 预览协议

P2-15～16 允许省略 `contributes.slots` 或声明最多 48 个条目。每项必填 `id`、`slot`、`title`，同插件的 slot ID 唯一。标题为 1～64 个 UTF-16 代码单元的纯文本，不接受尖括号、控制字符或格式控制符。`order` 为 0～10000 的整数，缺省 100。同一位置用户已排序的项在前，其余按 `order` 和完整 ID 排序。宿主通过 `window.pmux.slots` 发布只读目录，实际使用仍需符合本插件声明、平台及当前授权。

| 位置 | 附加字段和行为 |
| --- | --- |
| `workspace.actions`、`tab.actions`、`tab.contextMenu` | 必填 `commandId`。`icon` 可选 `puzzle`、`refresh-cw`、`search`、`play`、`list`、`code`、`chart`。只引用自身已注册命令。 |
| `status.items` | `title` 为初始文本。可选 `commandId`、`tone`。使用 `window.pmux.status.update(id, text, tone)` 更新自己的状态项，文本限制同标题，语义为 `neutral`（默认）、`success`、`warning` 或 `error`。非法更新返回 false，宿主再次校验。每实例按 100 ms 合并更新，准备期延后发布，多个实例按最新发布优先，释放后恢复其他实例或默认文本。独立窗口经交接通道回传来源工作台。 |
| `settings.sections` | `schemaRef` 为自身 1～32 个字段名的数组，字段不可重复分组。也可仅声明 `viewId` 打开自己的视图。两者必须且只能选一种。未分组字段仍显示。 |

`contributes.settings.properties` 的字段可选 `title`，必填 `type` 和 `default`。布尔字段使用 `boolean`，整数使用 `integer` 并声明包含边界的 `minimum`、`maximum`，枚举使用 `string` 和 1～32 个唯一选项组成的 `enum`。默认值与保存值均须符合声明。预览版普通设置随安装版本保存、全工作区共享。视图入口按当前工作区权限开放，终端策略仍由宿主单独管理。示例见[工作区概览](../../../../../examples/workspace-overview/plugin.json)。
