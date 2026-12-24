# Webview renderer 运行时协议

## 清单

```json
{
  "contributes": {
    "views": [{
      "id": "result-view",
      "title": "Result renderer",
      "renderer": "webview",
      "placements": ["sidebar.primary"],
      "mobile": "hidden",
      "resource": { "kind": "none" }
    }],
    "renderers": [{
      "id": "command",
      "kind": "tool-result.command",
      "viewId": "result-view"
    }]
  },
  "activation": ["onView:result-view", "onRenderer:command"]
}
```

renderer 引用的 view 必须是无资源 view。renderer view 仅由宿主作为受限 iframe 载体加载。

## load 消息

```ts
{
  type: 'load',
  mode: 'message-renderer',
  renderer: {
    id: string,
    kind: 'tool-result' | 'tool-result.command',
    context: {
      kind: string,
      result: object,
      presentation: object | null
    }
  },
  webview: { formatVersion: 1, script: string, styles: string }
}
```

renderer 必须通过 `window.pmux.renderer.render(value)` 返回结果。宿主只接受以下结构：

```ts
type TMessageRendererOutput =
  | { type: 'text'; value: string }
  | { type: 'markdown'; value: string }
  | { type: 'blocks'; blocks: Array<
      | { type: 'text'; value: string }
      | { type: 'markdown'; value: string }
    > };
```

整个返回值限制为 256 KiB，最多 32 个 block，单段文本最多 64 KiB。宿主使用 React Markdown 渲染 Markdown，并按官方文本规则处理文本。
