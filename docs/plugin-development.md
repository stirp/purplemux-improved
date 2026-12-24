# purplemux-improved 插件开发指南

从一个不申请权限的计数器开始。把它装进工作台，再按需要增加命令、读取工作区摘要或绑定终端。本文对应 **插件 API 0.1 预览版**，使用 Node.js 24+ 和支持「设置 → 插件」的宿主。Web 与 Electron 共用同一份清单。

想先试用？从[示例目录](../examples/)选择一个项目，阅读源码，下载 `.pmux`，再按[安装与验证](#install)操作。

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
  "engines": { "pluginApi": "~0.1.0", "node": ">=24" },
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

## <a id="commands"></a>加一个清零命令

在计数器的 `contributes` 中保留 `views`，合并下面两个字段。把顶层 `activation` 改成 `["onView:main", "onCommand:reset"]`。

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
- `contributes.settings.properties` 支持布尔值、有上下界的整数和字符串枚举。用 `settings.sections` 分组，用 `window.pmux.settings.get()` 读取。普通设置在当前节点的工作区之间共享。完整字段见[工作区概览](../examples/workspace-overview/)的 `plugin.json`。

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
| 更新或停用受阻 | 先核对相关任务和终端绑定，等待任务结束或从宿主管理页取消。紧急情况下可用安全模式暂停该节点所有外部插件 |

分发时一起提供源码、`.pmux`、SHA-256、适配的宿主和权限说明。用干净目录重新打包，先验证首次启用，再验证更新、回退和停用。协议以[清单校验](../src/lib/plugins/extensions.ts)、[归档预检](../src/lib/plugins/extension-package.ts)及[视图桥接](../src/pages/api/plugin-frame.ts)为准。
