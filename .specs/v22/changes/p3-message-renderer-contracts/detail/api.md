# 消息 renderer 预览协议

## 宿主 registry

宿主内部提供以下能力：

```ts
type TMessageRendererKind = 'tool-result' | 'tool-result.command';

interface IMessageRendererContext {
  readonly kind: TMessageRendererKind;
  readonly result: ITimelineToolResult;
  readonly presentation: IToolResultPresentation | null;
}

type TMessageRenderer = (context: IMessageRendererContext) => ReactNode;

registerMessageRenderer(kind, owner, render): () => boolean
registerOfficialMessageRenderer(kind, render): void
getMessageRenderer(kind, context): TMessageRenderer | undefined
```

同一个 `kind` 只允许一个 owner。相同 owner 的重复注册视为幂等操作，其他 owner 必须先撤销原 renderer。撤销只删除仍由该 owner 和同一函数持有的条目。

官方 renderer 存在独立的 fallback 表，不占用可替换 renderer 的 kind。宿主优先调用可替换 renderer，没有可替换实现时才使用同 kind 的官方 renderer。

renderer 收到的 `result` 和 `presentation` 是宿主对象的只读使用约定。宿主不会向 renderer 提供 RPC、终端、文件、登录凭据或宿主 DOM。序列化 payload 超过 256 KiB 时不调用 renderer，直接使用官方 renderer。

工具结果按以下顺序尝试 renderer：

1. 当 presentation 含有 command block 时尝试 `tool-result.command`。
2. 再尝试通用 `tool-result`。
3. 没有 renderer、renderer 抛错或超出限制时使用官方 `ToolResultContent`。

## 清单声明

P3 预览清单可以在 `contributes.renderers` 中声明：

```json
{
  "renderers": [
    {
      "id": "command",
      "kind": "tool-result.command",
      "viewId": "overview"
    }
  ]
}
```

声明要求如下：

- `id` 使用插件本地 ID 规则。
- `kind` 为小写字母开头、最多 64 个字符的稳定类型名。
- `viewId` 必须引用同一插件的 Webview view。
- activation 必须包含 `onRenderer:<id>`。
- renderer ID 在同一插件内唯一。

宿主当前只解析并校验该声明，尚未把它自动加载为第三方 Webview renderer。第三方 renderer 需要后续补充 grant、受限消息通道、payload 传输和用户选择持久化。
