# purplemux-improved 插件开发指南

从一个不申请权限的计数器开始。把它装进工作台，再按需要增加命令、读取工作区摘要或绑定终端。本文对应 **插件 API 0.1 预览版**，使用 Node.js 24+ 和支持「设置 → 插件」的宿主。Web 与 Electron 共用同一份清单。

想先试用？从[示例目录](../examples/)选择一个项目，阅读源码，下载 `.pmux`，再按[安装与验证](#install)操作。

想评估能扩展哪些界面？先看[工作台能力](#capabilities)、[同一插件的多个视图](#views)和[插件设置入口](#settings)。

## <a id="start"></a>写第一个面板

在仓库根目录执行以下命令。模板只用 Node 内置模块，打包不需要安装项目依赖。也可以在空目录中新建下面的三个文件。

```bash
mkdir my-counter
cp examples/plugin-template/{plugin.json,view.js,pack.mjs} my-counter/
cd my-counter
```

### 1. 用 `plugin.json` 声明入口

把 `studio` 换成自己的命名空间。`id` 决定安装和更新时的身份，`name` 显示在插件管理页，`title` 显示在工作台。面板从侧栏进入，桌面停靠在右侧，手机全屏打开。

```json
{
  "manifestVersion": 1,
  "id": "studio.counter",
  "name": "轻量计数器",
  "version": "0.1.0",
  "engines": { "pluginApi": "~0.1.0", "node": ">=24", "purplemux": ">=0.5.26" },
  "platforms": ["web", "electron"],
  "entry": { "webview": "dist/webview.json" },
  "activation": ["onView:main"],
  "dependencies": {},
  "permissions": [],
  "contributes": {
    "views": [{
      "id": "main",
      "title": "计数器",
      "renderer": "webview",
      "placements": ["sidebar.views", "panel.right"],
      "mobile": "fullscreen",
      "resource": { "kind": "none" }
    }]
  }
}
```

### 声明宿主兼容范围

`engines.purplemux` 约束运行插件的 purplemux-improved 节点版本。`engines.pluginApi` 约束插件 API，当前为 `~0.1.0`。两个条件和平台要求都必须满足。官网标注站点构建时的版本，安装时请在「设置 → 插件」查看实际节点的版本和 API。连接远程节点时以远端返回的版本为准。

`~0.1.0` 接受 `0.1.x` 的补丁升级。若声明 `~0.1.3`，则至少需要 `0.1.3`，且不能跨到 `0.2.0`。旧节点未报告版本时，界面提示版本未知，保留符合平台要求的操作，兼容性由目标节点检查。若节点尚无在线更新接口，请使用本地包安装。

| `engines.purplemux` | 可以使用的宿主 |
| --- | --- |
| `>=0.5.26` | `0.5.26` 及更高版本，包括 `0.5.27-beta.0`，不包括 `0.5.26-beta.0` |
| `>=0.5.26 <0.6.0` | 从 `0.5.26` 开始，低于 `0.6.0`，不包含 `0.6.0` |
| 未声明 | 旧包保留人工安装和升级，宿主无法判断版本范围，不会自动安装该更新 |

请写实际验证过的最低宿主版本。只支持表中两种区间格式，使用三段数字，区间中间用一个空格隔开。增加依赖新版宿主的功能时，请同步提高最低版本、递增插件版本并重新签发。仅当明确知道有不兼容的上界时才加上界。

### 2. 在 `view.js` 里画出按钮

宿主在隔离的 iframe 中提供 `#root` 和 `window.pmux`。脚本执行时根节点已经存在。用 `textContent` 写入文本，避免把外部内容当成 HTML 执行。

```js
(() => {
  const root = document.getElementById('root');
  const button = document.createElement('button');
  let count = 0;
  const render = () => {
    button.textContent = `已完成 ${count} 项，点击加一`;
  };
  button.addEventListener('click', () => {
    count += 1;
    render();
  });
  render();
  root.append(button);
})();
```

### 3. 用 `pack.mjs` 生成安装包

用下面的脚本替换模板的打包脚本，输出文件名改为 `counter.pmux`。`dist/` 是包内路径，无需在磁盘创建。想单独写样式时，把 `styles` 的值换成 `read('view.css')`，并在同一目录创建该文件。

```js
import { readFileSync, writeFileSync } from 'node:fs';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const webview = {
  formatVersion: 1,
  script: read('view.js'),
  styles: 'body { color-scheme: light dark; } button { padding: 12px; }',
};
const files = [
  { path: 'plugin.json', content: read('plugin.json') },
  { path: 'dist/webview.json', content: JSON.stringify(webview) },
];
const archive = JSON.stringify({ formatVersion: 1, files }, null, 2);
writeFileSync(new URL('counter.pmux', import.meta.url), archive + '\n');
```

```bash
node pack.mjs
```

## <a id="install"></a>安装与验证

1. 在目标节点打开「设置 → 插件 → 检查本地插件包」，选择 `counter.pmux`。核对来源、ID、版本、SHA-256 和权限。这个例子没有后端，也没有申请权限。
2. 选择「安装并保持停用」。核对源码后，在当前工作区选择「信任并启用」。全局默认会影响没有单独设置的工作区。
3. 从桌面侧栏或手机抽屉打开「计数器」。点击两次应显示「已完成 2 项」。关闭并重新打开后从 0 开始，变量只存在于这次视图实例中。
4. 改动按钮文案，把 `version` 改为 `0.1.1`，重新打包并选择新包。相同内容重复安装不会产生新版本。选择「更新并停用所有工作区」后重新授权，验证新文案。需要恢复时选择「回退并停用」，再核对并启用。

**启用前先读源码。** 预检只验证格式和部分兼容性。带 `entry.server` 的代码以服务端用户身份运行，独立 Node 进程仍能访问该用户的文件和网络。清单权限约束宿主提供的接口，不能限制后端的操作系统权限。SHA-256 仅用于核对内容。不要把密钥放进包或普通设置。

## <a id="capabilities"></a>工作台能扩展哪些地方

宿主公开 [11 个扩展位置](../src/lib/plugins/extensions.ts)。每个位置接受的内容和交互不同。

| 位置 | 插件可以提供什么 |
| --- | --- |
| `sidebar.primary` | 主侧栏内容，宿主保留核心入口 |
| `sidebar.views` | 侧栏里的视图入口 |
| `panel.right`、`panel.bottom` | 停靠在右侧或底部的工具面板 |
| `tab.views` | 工作区标签，支持多实例和分屏 |
| `window.detached` | 桌面独立窗口，接管已有视图，不会新建业务实例 |
| `workspace.actions`、`tab.actions`、`tab.contextMenu` | 工作区按钮、标签工具栏按钮和标签右键菜单项，点击后执行命令 |
| `status.items` | 短文本、状态颜色和可选命令 |
| `settings.sections` | 设置分组或打开插件视图的按钮 |

### 内置功能可以调整到什么程度

[前端注册表](../src/lib/plugins/panels.ts)有 7 种面板类型。其中 6 种直接提供功能，包括终端、Claude Code、Codex CLI、Agent Sessions、Web Browser 和 Git Diff。第 7 种 `builtin.extension` 负责承载外部插件。服务端内置的 2 个 RPC 插件提供终端和 Git 差异能力，与前端面板有重叠。仓库的 6 个[示例包](../examples/)需要另行安装、信任和启用。

- **调整布局**。在「设置 → 工作台」调整编辑器、向右分屏、向下分屏、均分和 Git 五个动作的显隐与顺序。手机布局只允许改其中 Git 的显隐。Git 工具可放在右侧、底部或侧栏，桌面还可以分离窗口。布局按全局、工作区、设备类别的顺序逐项覆盖。
- **替换实现**。用户可在工作台设置选择主侧栏内容和两类工具结果渲染器（`tool-result`、`tool-result.command`），不可用时回退到宿主实现。消息渲染走独立协议，不计入 11 个位置。外部包不能覆盖内置终端、Git 等面板的注册。
- **启用与停用**。隐藏动作只改变入口的可见性。内置面板没有逐个停用开关。外部插件可在「设置 → 插件」设置全局默认和工作区例外，仍需满足信任、平台和依赖要求。运行中的任务或终端绑定可能阻止停用。

## <a id="manifest"></a>清单与扩展位置

- 插件 ID 至少有两段，以点分隔，每段以小写字母开头，只含小写字母、数字和连字符。不要用 `core.` 或 `builtin.`。版本为三段数字。`dependencies` 用插件 ID 映射到精确版本。
- `activation` 必须逐项匹配所有 `onView:<视图 ID>`、`onCommand:<命令 ID>` 和 `onRenderer:<渲染器 ID>`，不能缺失、多写或重复。`slots` 不产生激活事件。
- `mobile` 取 `fullscreen` 或 `hidden`。无终端需求时使用 `resource.kind: "none"`。每个包可声明 1 至 8 个视图。

| 目标 | 如何声明 | 参考实现 |
| --- | --- | --- |
| 工具面板 | `sidebar.views` 加 `panel.right` 或 `panel.bottom`，两者都写时首个面板为默认位置 | [基础模板](../examples/plugin-template/) |
| 多实例标签、独立窗口 | 增加 `tab.views`，按需再加 `window.detached`。分离前用 `setDirty(true)` 保护草稿，保存或放弃后传 `false` | [工作区概览](../examples/workspace-overview/) |
| 主侧栏 | `placements` 只写 `sidebar.primary`，`contributes.sidebar.primary.viewId` 指向无资源视图，在「设置 → 工作台」中选择。核心入口保留 | [主侧栏](../examples/primary-sidebar/) |
| 工具结果 | `contributes.renderers` 引用无资源视图，在「设置 → 工作台」选择 `tool-result` 或 `tool-result.command` 的实现 | [消息渲染器](../examples/message-renderer/) |
| 终端 | 声明 `resource.kind: "terminal"`、绑定策略与相应权限 | [终端工具](../examples/terminal-tools/) |
| 后台工作 | 声明后端和 `jobs.start`，在 RPC 处理器中申请任务 | [后台计时器](../examples/plugin-jobs/) |

消息渲染器使用独立通道。只读 `window.pmux.renderer.context`，调用一次 `renderer.render({ type: 'text', value: '完成' })`（先从 `window.pmux` 取出 `renderer`）。也可返回 `markdown` 或由文本、Markdown 组成的 `blocks`。不能调用普通视图 RPC、访问终端或返回 HTML。渲染失败回退到宿主实现。当前外部包也不能注册第三方 Agent Provider。

## <a id="views"></a>同一插件在多个位置显示

**移动同一个面板**时，把 `main` 的 `placements` 改为 `["sidebar.views", "panel.right", "panel.bottom"]`。默认在右侧打开，用户可以在工作台设置中改到底部。右侧和底部共用一个选中的外部面板，声明两个位置不会同时渲染两份。

**在面板旁同时显示另一个组件**时，保留 `main`，向 `contributes.views` 追加下面的视图，并在 `activation` 追加 `"onView:help"`。

```json
{
  "id": "help", "title": "计数说明", "renderer": "webview",
  "placements": ["tab.views"], "mobile": "fullscreen",
  "resource": { "kind": "none" }
}
```

普通视图共用包里的 `view.js`。在计数器脚本的 `const root = document.getElementById('root');` 后加入下面的分支。重新打包、更新并启用后，从侧栏打开「计数说明」标签，再打开「计数器」面板。两个视图各有自己的脚本实例。

```js
if (window.pmux.viewId === 'help') {
  root.textContent = '点击计数器按钮可累计完成项，关闭面板后计数归零。';
  return;
}
```

工作区按钮、菜单和状态栏用 `contributes.slots` 声明，由宿主绘制。一个包最多声明 48 个槽位项、24 个命令，且 `activation` 总计最多 32 项。可参考[工作区概览](../examples/workspace-overview/)如何让多个入口调用同一个命令。

## <a id="commands"></a>加一个清零命令

在计数器的 `contributes` 中保留 `views`，合并下面两个字段。在顶层 `activation` 追加 `"onCommand:reset"`，保留已有视图事件。

```json
{
  "commands": [{
    "id": "reset", "title": "清零", "execution": "client",
    "viewId": "main", "onMissingView": "open"
  }],
  "slots": [{
    "id": "reset-action", "slot": "workspace.actions",
    "title": "清零计数器", "icon": "refresh-cw", "commandId": "reset"
  }]
}
```

在 `view.js` 的 `root.append(button);` 后、闭包结束前同步注册处理器。重新打包、更新并启用。点击工作区工具栏的「清零计数器」，已打开的面板会归零。面板未打开时 `open` 会打开它，改用 `reject` 则拒绝本次命令。

```js
window.pmux.commands.register('reset', () => {
  count = 0;
  render();
});
```

- `tab.actions` 和 `tab.contextMenu` 也可以引用命令。处理器可读 `context?.sourceTabId`，它标识点击来源，`window.pmux.tabId` 标识执行视图所在标签。两者都不授予终端访问权。
- `status.items` 声明状态项后，用 `window.pmux.status.update(id, text, 'success')` 更新，纯文本最长 64 个 UTF-16 代码单元。

## <a id="settings"></a>在设置里增加插件入口

插件可以在「设置 → 插件 → 轻量计数器」下增加自己的设置分组和打开视图的按钮。宿主根据清单生成表单并校验、保存用户输入。当前不支持新增顶层设置页签或在宿主表单中嵌入自定义 React 组件。

将下面的 `settings` 和 `slots` 合并到 `contributes`。如果已添加清零命令，请把两个设置项追加到原有 `slots` 数组，保留 `reset-action`。这一步无需新增权限或激活事件。

```json
{
  "settings": {
    "type": "object", "additionalProperties": false,
    "properties": {
      "step": {
        "type": "integer", "title": "每次增加",
        "minimum": 1, "maximum": 10, "default": 1
      }
    }
  },
  "slots": [
    {
      "id": "counting", "slot": "settings.sections",
      "title": "计数规则", "schemaRef": ["step"]
    },
    {
      "id": "preview", "slot": "settings.sections",
      "title": "查看效果", "viewId": "main"
    }
  ]
}
```

把 `view.js` 里的 `count += 1;` 换成 `count += window.pmux.settings.get().step;`，把按钮文案里的「点击加一」改成「点击累加」。更新并启用插件，在「计数规则」中将「每次增加」设为 3，点击应用。关闭原面板，从「查看效果」打开计数器，点击两次应显示 6 项。

- `settings.properties` 最多有 32 个字段。每项都需要有效的默认值，可用布尔值、有上下界的安全整数、字符串枚举。
- 每个 `settings.sections` 只能选一种用途。`schemaRef` 列出已有字段，每个字段最多归入一组，未分组字段也会显示。`viewId` 指向本插件视图，宿主用视图标题生成按钮。要从按钮打开视图，需在工作台中选中工作区并启用插件。手机端不显示指向 `mobile: "hidden"` 视图的按钮。
- 普通设置由当前节点上同一安装版本的所有工作区共享。普通视图用 `window.pmux.settings.get()` 读取，后端在 RPC 中用 `ctx.settings.get()` 读取。不要在这里存储密钥。

## <a id="updates"></a>发布与独立更新

**使用官方插件**。在「设置 → 插件 → 官方插件目录」搜索名称或 ID，下载并预检。目录和条目公钥通过同一 HTTPS 站点提供，签名本身无法证明发布者身份。首次安装或为本地同 ID 插件订阅时，从独立可信渠道取得官方 Ed25519 公钥（SPKI 的 Base64 文本）并粘贴。匹配后核对包来源和权限，再确认安装或订阅。无法取得公钥时请暂停确认，勿从目录本身复制。后续更新绑定此公钥。安装后保持停用。未发布签名目录时仍可使用本地安装。

**使用第三方插件**。先取得作者的 `.pmux`，按本地安装流程核对并安装。检查插件卡片上的地址和公钥，点击「确认来源并订阅」。没有声明来源的包继续手动更新。订阅与授权执行分开，已停用的插件也可检查。

### 在自己的仓库发布

1. 准备一对发布专用的 Ed25519 密钥。私钥存放在仓库外，限制读取权限。用[发布工具](../scripts/plugin-registry.mjs)读取 PEM 私钥并导出可以公开的 SPKI 公钥。把公钥和插件 ID 通过独立可信渠道交给用户核对。

```bash
node scripts/plugin-registry.mjs public-key < "$HOME/pmux-signing.pem"
```

2. 在 `plugin.json` 顶层加入 `updates`，把示例仓库和公钥替换为实际值。`channel` 可用 `stable` 或 `beta`，默认稳定版。该字段只设置首次订阅的默认渠道，之后调整它不会改变已有订阅。每次发布都递增三段式版本号，测试版也使用三段数字。

```json
{
  "updates": {
    "provider": "github",
    "repository": "your-org/counter",
    "publicKey": "<上一步的公钥>",
    "channel": "stable"
  }
}
```

3. 打包并签发。例如发布 `0.2.0`，将 `counter.pmux` 与生成的 `releases.json` 一起上传到同一个 GitHub Release，确保它可从最新发布入口获取。插件 ID 和公钥保持不变。

```bash
node pack.mjs
node scripts/plugin-registry.mjs publish counter.pmux \
  "https://github.com/your-org/counter/releases/download/v0.2.0/counter.pmux" \
  stable "增加计数步长" < "$HOME/pmux-signing.pem"
```

在独立插件仓库中可复制 `scripts/plugin-registry.mjs`，它只依赖 Node 内置模块。工具在当前目录写入单版本 `releases.json`，签名覆盖插件 ID、名称、发布公钥、版本、渠道、宿主范围、API、平台、包地址、SHA-256 和更新说明。不要手动修改已签名内容。同一索引支持多条版本记录，使用单版本工具时为各渠道分别提供源或使用各自的仓库。

例如某节点运行 `0.5.26`，索引里插件 `1.2.0` 要求宿主 `>=0.6.0`，而 `1.1.0` 要求 `>=0.5.26`。若节点已装 `1.0.0`，只会提供 `1.1.0`。若索引里只有 `1.2.0`，则显示版本要求并保留现有安装。宿主不会自行升级。用户升级宿主后可再次检查插件更新。

### 在独立站点发布

自管 HTTPS 站点可用下列字段代替 GitHub 配置，把签发命令的包地址换成该站点上带版本的 `.pmux` 地址。发布顺序为先上传包，再替换索引。无需向官方仓库提交任何内容。

```json
{
  "updates": {
    "provider": "manifest",
    "url": "https://plugins.example.org/counter/releases.json",
    "publicKey": "<发布者公钥>"
  }
}
```

自管索引和包要求同源、公网 IPv4、标准 HTTPS 端口，不接受 URL 凭据、查询参数及重定向。GitHub 源只允许指定仓库的版本附件和受限的附件跳转。使用新的公钥或更换源时，先通过独立渠道重新获取并检查本地包，再确认订阅。

### 更新策略与回退

主工作台打开时和之后每六小时自动检查。可选择手动检查、自动检查、自动预下载、受限自动升级或锁定版本。预下载只保存在有限的进程缓存中。跳过某版后不再提醒或自动下载、安装该版。仍可在检查结果中手动预检和升级，也可取消跳过。手动检查可刷新缓存。锁定后不再访问该插件的索引。

升级前检查新增权限、后端、配置重置、工作区和依赖。**受限自动升级仅适用于已完全停用的无后端插件**，权限和依赖须保持一致、配置须兼容。不满足条件时人工审核。处理冲突的依赖、等待任务结束或保留会话解除终端绑定后再试。不会因插件升级重启主程序。

更新会继承同名、同类型、仍符合约束的普通设置，其他字段采用新默认值或移除。安装新版本后所有工作区都需重新授权。可以回退一次，恢复上一版配置并锁定订阅，避免立即再次更新。手动上传替换包时需要重新核对更新源。安装级订阅和版本由本节点所有工作区共享。

## <a id="rpc"></a>让后端读取工作区

需要工作区名称或终端会话数时，从[工作区概览](../examples/workspace-overview/)开始。在仓库根目录运行 `node examples/workspace-overview/pack.mjs`，安装同目录的 `overview.pmux`。启用后打开「工作区概览」，应看到当前工作区名和会话数。

它在 `entry` 中增加 `"server": "dist/server.mjs"`，申请 `"permissions": ["workspace.read"]`，并在打包脚本的 `files` 数组中增加 `{ path: 'dist/server.mjs', content: read('server.mjs') }`。后端必须是单个自包含的 ES 模块，可使用 Node 内置模块。宿主不会安装 npm 依赖。

下面是可替换示例 `server.mjs` 的最小实现。输入只接受空对象，输出明确选择两个允许返回的字段。

```js
export const activate = ({ rpc }) => {
  const input = { parse(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.keys(value).length) throw Error('Expected an empty object');
    return {};
  } };
  const output = { parse({ name, sessionCount }) {
    if (typeof name !== 'string' || !Number.isSafeInteger(sessionCount)) {
      throw Error('Invalid workspace summary');
    }
    return { name, sessionCount };
  } };
  rpc.register('overview.get', { input, output }, (_, ctx) =>
    ctx.host.workspace.getSummary());
};
```

在视图的异步刷新函数中调用注册的方法。保留示例原有的同步命令注册，避免在 `await` 后才注册。

```js
const { name, sessionCount } = await window.pmux.rpc.call('overview.get', {});
```

宿主处理登录、节点路由和工作区绑定。每次调用从 `ctx` 获取工作区和 `ctx.settings.get()`，避免跨工作区复用数据。前端可向 `rpc.call` 传第三个参数 `{ signal }`，后端把 `ctx.signal` 传给可取消的操作。可选的 `activateWorkspace(ctx)` 用 `ctx.scope.add(dispose)` 登记清理，退出时按逆序执行。还可导出 `deactivateWorkspace(ctx)` 和 `deactivate()`。

## <a id="resources"></a>终端与后台任务

**终端工具**用 `binding: "required"` 要求先绑定，`"optional"` 允许无终端运行。`acquire` 里的 `create`、`attach` 分别要求 `terminal.create`、`terminal.attach`。用 `background` 指定是否允许后台保留，默认关闭策略 `defaultCloseAction` 可选 `ask`、`background` 或 `terminate`。

绑定成功后才有 `window.pmux.terminal`。`read()`、`send(input)` 和 `requestTerminate()` 分别需要 `terminal.read`、`terminal.send`、`terminal.terminate`。权限按插件授予。`requestClose()` 交给宿主处理关闭策略，结束运行中的会话仍需每次确认。共享、已保留或仅附着的视图只能解绑。可从「运行中终端」接管。

**后台任务**由服务端 RPC 调用 `await ctx.jobs.start({ title, idempotencyKey }, run)` 创建。重试复用同一个键，新的工作使用新键。`run` 接收独立的 `signal`，应等工作实际结束后再返回。关闭面板后任务可继续，在「设置 → 插件 → 插件后台任务」查看或取消。宿主重启后不会自动重跑。

## <a id="debug"></a>排错与分发

| 现象 | 检查顺序 |
| --- | --- |
| 包无法预检 | `.pmux` 是 UTF-8 JSON，最大 8 MiB，清单最大 32 KiB。只放 `plugin.json`、`dist/webview.json` 和声明过的 `dist/server.mjs`。每项 `content` 都是字符串，路径不能重复 |
| `INCOMPATIBLE_API` | 核对 Node、`engines`、清单字段与报错路径。前端用单个自执行脚本，不引入 `import`、`require`、Worker 或 HTTP 地址，样式不引用外部资源 |
| `ACTIVATION_MISMATCH` 或 `COMMAND_VIEW_MISSING` | 逐一比对激活事件、视图 ID、命令 ID 和 `viewId`，确认改动已经重新打包 |
| `ENTRY_PERMISSION_CONFLICT` 或 `RESOURCE_PERMISSION_MISMATCH` | `workspace.read`、`jobs.start` 要求后端入口。终端的获取方式必须有对应权限 |
| 找不到入口或加载失败 | 检查当前节点、平台、工作区授权、依赖版本、安全模式、工作台显隐和手机策略。检查命令是否同步注册。重连后重新打开视图 |
| 订阅后找不到新版 | 在插件卡片检查渠道、锁定和跳过状态，再手动检查。确认索引包含当前渠道的新版本。GitHub 源读取 `releases/latest/download/releases.json`，索引和包都须可公开下载 |
| 订阅或更新提示 `CONFLICT` | 检查是否在同一版本号下替换了包。只要包字节有变化，就应递增版本并重新签发。也要检查插件是否正在停用 |
| 更新提示 `PERMISSION_DENIED` | 暂停安装，核对发布公钥、插件 ID、下载来源和包摘要。确认发布者身份后再处理换源或换钥。不要为了绕过错误而信任新公钥 |
| 提示 `INVALID_OUTPUT` 或 `TIMEOUT` | 检查节点能否直连索引和包。单插件索引上限 128 KiB，官方目录上限 512 KiB，每次下载含跳转限时 10 秒。确认返回的是所需文件，排除登录页或错误页 |
| 更新或停用受阻 | 先核对相关任务和终端绑定，等待任务结束或从宿主管理页取消。紧急情况下可用安全模式暂停该节点所有外部插件 |

分发时一起提供源码、`.pmux`、SHA-256、适配的宿主和权限说明。用干净目录重新打包，先验证首次启用，再验证更新、回退和停用。协议以[清单校验](../src/lib/plugins/extensions.ts)、[归档预检](../src/lib/plugins/extension-package.ts)及[视图桥接](../src/pages/api/plugin-frame.ts)为准。
