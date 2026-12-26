# 兼容协议

- 版本来源为应用构建时的 `package.json`。`GET /api/plugins?format=2` 通过快照的 `host` 返回节点的 `purplemux` 和 `pluginApi`，不写入安装记录。`POST /api/plugins/install?format=2` 预检返回完整清单。旧节点忽略查询参数。版本选择、预检和激活均由服务端复核。
- 默认快照省略 `host` 和 `subscription`，当前版本、回退版本及本地包预检清单均省略 `updates` 和 `engines.purplemux`。v0.5.26 仅接受 `~0.1.0`，旧格式不返回其他 API 声明的当前插件或回退版本，对无法表示的本地包预检返回 `INCOMPATIBLE_API`。保留插件原始摘要，写操作仍基于完整状态。
- `plugin.json` 使用 `engines.purplemux`，签名索引的每个版本使用可选字符串 `purplemux`，与 `pluginApi` 并列。缺省时保留原签名字节顺序。区间下界包含、上界排除。平台、插件 API 与宿主范围取交集。
- 有兼容新版时可选择该版本，更新列表可提示更高的受限版本。没有兼容新版时只显示要求。没有声明宿主版本的包须人工审核，现有锁定、跳过和重新授权约束继续适用。
- API `~0.1.0` 包含 `0.1.1`，排除 `0.2.0`。宿主 `0.5.27-beta.0` 满足 `>=0.5.26`，不满足 `>=0.5.27`。快照不含 `host` 时客户端跳过宿主筛选，不填入本机版本或占位字符串。服务端始终使用自身构建版本。
- 目录、启用、回退和依赖解析共用 `compatible`、`incompatible`、`unknown` 三态。仅 `incompatible` 阻止宿主相关操作，`unknown` 提示由节点检查，平台限制独立生效。
