# 插件版本兼容实施记录

2026-12-25，按[规格](../spec.md)和[协议](../detail/api.md)完成。

- [兼容性判断](../../../../../src/lib/plugins/compatibility.ts)复用应用版本的数值比较，以 `package.json` 的项目版本和 `pluginApiVersion` 为准。[管理接口](../../../../../src/pages/api/plugins/index.ts)把版本随当前节点快照返回，持久化格式不增加节点版本字段。
- [清单和依赖解析](../../../../../src/lib/plugins/extensions.ts)将声明的格式校验和当前节点兼容性判断分开。更换宿主后，原安装记录仍可读取，启用、回退和依赖解析必须满足要求。[归档预检](../../../../../src/lib/plugins/extension-package.ts)在本地和在线安装前都检查宿主。
- [发布工具](../../../../../scripts/plugin-registry.mjs)为每个版本签入声明。[版本选择](../../../../../src/lib/plugins/update-contract.ts)与[更新服务](../../../../../src/lib/plugins/update-service.ts)按渠道、平台、API 和宿主约束找出最高可用新版。服务端不接受用户传入宿主版本。校验包时比对签名索引的范围，旧版缺省字段不改变签名字节。未声明的包只能手动确认升级。
- [应用市场](../../../../../src/components/plugins/plugin-updates.tsx)展示当前节点版本和逐包要求，标明受限新版。[官网市场](../../../../../landing-src/project.njk)展示站点构建版本、API 和每个下载包的要求。[开发指南](../../../../../docs/plugin-development.md)新增区间语法和版本选择案例。
- [插件模板](../../../../../examples/plugin-template/plugin.json)递增至 `0.1.1`，示范 `>=0.5.26`。运行 `node examples/plugin-template/pack.mjs` 重新生成同目录归档。其他五个既有包未重签或改写原始归档，官网对缺省字段作提示。

## 2026-12-26 评审修正

- [服务端宿主](../../../../../src/lib/plugins/plugin-host.ts)集中读取构建信息，强制服务端在依赖、运行、终端、安装与更新路径使用实际宿主。设置对话框通过 `next.config.ts` 内联显示所需的单一版本字符串。
- [共享校验](../../../../../src/lib/plugins/compatibility.ts)按同一主次版本的补丁下限检查 API，宿主预发布版排在对应稳定版之前，构建元数据不影响排序。稳定区间端点和主程序检测规则未改。
- [目录](../../../../../src/components/plugins/plugin-updates.tsx)明确提示节点未报告版本。目录、启用、回退和依赖解析共享 `hostCompatibility` 三态结果。缺少 `host` 时将宿主校验交给目标节点，继续执行平台等其他检查。
- 根清单使用精确别名 `@/package.json`，同步 TypeScript、Vitest 和 tsup 的解析。服务端的 `plugin-host.ts` 提供当前节点版本，浏览器的兼容性函数只接受传入的快照。

## 2026-12-27 快照响应格式

- [节点适配](../../../../../src/lib/plugins/plugin-host.ts)为默认快照和本地包预检构造旧客户端可读取的响应。当前和回退版本分别处理，不修改保存的清单与订阅。超出旧解析器字面量范围的版本仅在旧格式中省略。
- [快照同步](../../../../../src/hooks/use-extensions.ts)和[本地包预检](../../../../../src/components/features/settings/extension-settings.tsx)显式请求 `format=2`。旧节点继续忽略查询参数，写入协议保持不变。
