# P0 首批验证记录

2026-12-15。Node 24.14.1、pnpm 12.11.2、Next 16.2.6。以下针对 [P0 首批验收](../spec.md)，完整 PL 与场景验收仍按阶段执行。

| 验收 | 执行和结果 |
| --- | --- |
| P0-01 | `pnpm exec vitest run plugin-host plugin-rpc terminal-surface-input layout- workspace-delete remote-node-proxy base-path --maxWorkers=3` 通过 141 项。覆盖六类面板、缺省和未知类型、输入焦点、旧布局与删除回归。另运行 `pnpm exec vitest run tests/unit/lib/plugin-panel.test.ts` 通过 1 项，覆盖严格模式双 Pane、失效命令、迟到响应和卸载 |
| P0-02 | 上述 [宿主测试](../../../../../tests/unit/lib/plugin-host.test.ts) 覆盖非法清单、依赖图、并发、激活回滚和重试、作用域撤销、进程共享、并发上限和在途取消 |
| P0-03 | 上述 [API 测试](../../../../../tests/unit/api/plugin-rpc.test.ts) 调用真实路由、注册表与处理器，模拟凭证校验、布局与 tmux。覆盖 401、跨站拒绝、CLI、工作区与 Tab 归属、响应契约、登录跳转去重、远端兼容和节点变更错误 |
| P0-04 | `pnpm tsc --noEmit` 完整通过。`pnpm exec eslint` 对 `server.ts`、改动的面板、布局、工作区、请求鉴权、新增插件目录及三个测试文件通过，无警告。`pnpm build` 通过 Next、post-build 和 tsup，路由在 `.next/server/pages-manifest.json` 中 |
| 跨构建产物 | `node --import tsx` 在同一进程创建测试宿主和内存测试凭证，调用生产编译的 Next API 处理器。未声明方法返回 404 `NOT_FOUND`，验证模块间可见性。没有启动用户的服务或连接实际 tmux |
| 规格 | `git check-ignore --no-index -v` 对本规格及新的示例路径无匹配。按路径检查 `git ls-files --error-unmatch`、相对链接、依赖、JSON 示例、场景覆盖及 `git diff --check` |

## 宿主内部基线

使用 `node --import tsx` 在同一进程顺序运行三组，每组前 20 次预热，随后取 200 个样本，`performance.now()` 计时，排序取第 100 和 190 个。单个 `builtin.terminal`、`metadata.get`，走相同输入输出校验，处理器固定返回 `{ cwd: '/work', lastCommand: null }`。请求信号预建，清理耗时不计入样本。

| 操作 | 中位数（微秒） | P95（微秒） |
| --- | ---: | ---: |
| 新建 RpcHost、清单校验、首次激活并调用 | 219.43 | 317.41 |
| 复用已激活工作区 A 调用 | 58.97 | 84.65 |
| 复用同一宿主轮流调用已激活的 A 和 B | 38.74 | 63.75 |

这组数据仅刻画内存分派，受 JIT 与系统负载影响。未覆盖 HTTP、文件、tmux 或页面渲染，不能据此推断工作台提速。下文单列收尾时的工作台实测。

## P0 收尾验证（2026-12-15）

| 条件 | 验证与结果 |
| --- | --- |
| P0-01～06 | `pnpm exec vitest run plugin- terminal-surface-input layout- workspace- remote-node base-path git-diff-api parse-git-diff tab-agent agent-mode agent-provider agent-state session-history mobile- --maxWorkers=3` 通过 59 文件、552 项。调整测试中获取命令的时机后单独复跑 `plugin-panel` 通过 2 项，计数不重复累加。覆盖 Git 查询归属、取消与撤销、拒绝重复注册、旧布局、未知面板、历史 Git 接口和远端失败不重放 |
| 工程检查 | `pnpm tsc --noEmit`、所有改动 TypeScript 文件的 `pnpm exec eslint`、`pnpm build` 和 `pnpm build:electron:main` 通过。ESLint 初次发现测试渲染副作用和多余依赖，修复后通过 |
| S01-01～03 | Linux Chromium 实际创建工作区、连接私有 tmux，输入算术命令得到 `P0_156`。切换 Alpha/Beta、打开 Git、刷新、查看提交历史、关闭后检查 Tab ID 和会话名。另用既有布局接口构造 Diff Tab、会话列表、Claude/Codex 视图，显示变更和会话列表空态。分别从 Chat 切回 Terminal，读回原 `agentState.providerId` 和会话名。切换终端→浏览器→终端，终端 WebSocket 数量为 1→0→1，浏览器没有发起终端连接 |
| 旧数据与重启 | 重启测试服务时销毁了私有 tmux，保留布局。原普通终端的首次元数据请求返回 404，既有恢复机制重建终端后请求返回 200。未知类型不重建和不结束由布局测试覆盖 |
| 移动 | Chromium Android 触摸模拟，390×844 打开 Git，收到 `changes.get` 并显示文件，缩至 320×680 后通过关闭按钮退出 |
| 双实例 | 本机两个独立生产服务，新版代理连接 `01bcd939` 旧节点。实际选择节点、读取远端布局、接收终端 WebSocket 数据、显示补丁、检查哈希并关闭，未请求旧节点没有的插件路由。双向切换后携带旧目标的请求均返回 409 |
| 登录失效 | 在隔离浏览器清除测试会话 Cookie，点击同步，仅发出一次 POST，收到 401 后进入登录页。多次 401 只跳转一次另有单测 |
| P0-08 | `pnpm exec vitest run content-header-interaction header-space --maxWorkers=2` 通过 5 项。Linux Xvfb 中运行 Electron 41.1.1、应用主进程和 preload，连接隔离生产服务。复现标题栏截获 Git 按钮中心的点击。修复后重新构建，按钮中心命中，操作组为 `no-drag`，外围为 `drag`。Playwright 指针点击成功打开和关闭，元数据与 Git 查询均 200，使用可达的本地上游另验 `fetched: true` |
| 规格检查 | 本需求 14 个 `depends_on`、3 个 JSON 示例、109 个唯一场景和本地文档链接通过核验。`git check-ignore --no-index` 对规格和新的示例路径均无匹配，`git ls-files --error-unmatch` 确认规格可见。`git diff --check` 通过 |

## S12-09 对照

同机、同一 Chromium、1440×900、生产构建，基线来自 `git archive 01bcd939`，对照为本工作树的插件实现。两边各有 Alpha、Beta 两个工作区，各一条已运行的独立终端。Alpha 使用相同 Git 快照和一份未跟踪文件。隔离环境中上游不可达，两边都走抓取失败后读取本地变更的路径。下表在 Electron 专属层级修复前测量。

同一浏览器进程交替先测基线与改造版，每一对都使用全新浏览器上下文。先登录，冷启动从导航开始到 `.xterm` 可见且首次元数据成功返回目标工作目录。服务已就绪，时间不含服务启动。预热一次往返后，缓存切换从点击另一工作区到满足同样条件。打开 Git 从点击按钮到变更文件名可见。计入各时间段内发起的 `/api/` HTTP 请求。中位数取中间两值平均，P95 按升序第 `ceil(0.95 × n)` 项。

[原始样本](./metrics.json)中 `cold`、`hot`、`git` 的 `ms` 是各次耗时，`api` 是请求总数，`target` 只统计对应的元数据请求或补丁与变更检查请求。`release` 按打开前、打开后和关闭后排列。

| 操作 | 每版样本 | 基线中位 / P95（ms） | 改造中位 / P95（ms） | 基线请求中位 / P95 | 改造请求中位 / P95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 页面冷启动 | 12 | 2117.5 / 2596 | 2099.5 / 2597 | 21 / 24 | 21 / 24 |
| 缓存切换 | 24 | 329 / 364 | 327 / 353 | 10.5 / 11 | 10 / 11 |
| 打开 Git | 12 | 421.5 / 660 | 397 / 606 | 5 / 5 | 5 / 5 |

每个版本最后一轮在打开前、打开约 10 秒后、关闭超过 10 秒后，分别通过 CDP 请求垃圾回收并读取页面指标。两版 DOM 节点都是 477→645→477，WebSocket 均保持 3 条，补丁和变更检查累计请求均为 0→3→3。基线 JS 堆为 15.7→16.4→16.2 MiB，改造版为 16.1→16.9→16.7 MiB。两边页面监听器均为 651→985→790。首次关闭未完全回到初值。另做每版 6 次连续开关，首次关闭后监听器和 DOM 数量未继续增长，关闭后文档的 `visibilitychange` 监听器均为 7 个。

P0 以默认启动不增加可选插件串行请求、关闭后无新增轮询和反复开关不持续累积监听器为验收条件。样本量小，12 个样本的 P95 就是最大值，不将这些耗时差异解释为稳定提速。后续同口径对照以此表为参照。

## 验证边界

本次运行相关测试集。移动使用浏览器模拟，Electron 使用未打包主进程和虚拟显示，未验手机真机、不同操作系统的安装包或窗口实际拖动。新旧服务走本机回环网络。Agent 使用旧格式布局和真实终端验证视图切换，未向第三方模型发送请求。未向外部仓库推送。窗口分离、外部包和后台终端策略按后续阶段验收。

## 2026-12-16 P0 评审修正

`pnpm exec vitest run plugin- terminal-surface-input layout- workspace- remote-node base-path git-diff-api parse-git-diff tab-agent agent-mode agent-provider agent-state session-history mobile- --maxWorkers=2` 通过 565 项。下表区分自动化回归、独立模拟和源码检查。

| 反馈 | 本轮证据 |
| --- | --- |
| 1、5、10 | `plugin-rpc.test.ts` 用 8 个挂起的查询占满同一工作区，第 9 次调用经过路由返回 429，释放后无标题事件即可得到目录。覆盖 Git 退避、取消、同步不重放、服务端与本机及远端客户端的 60 秒超时设置、普通请求 30 秒、连续 401 与冷却后再次跳转。 |
| 2、3、9 | `plugin-panel.test.ts` 在 jsdom 验证无绑定的可关闭提示与待解析时的加载占位。模拟初读失败、慢补丁、抓取超时、三分钟间隔、手动刷新和卸载，核对查询次数与领先落后计数。 |
| 4 | 对照 `pane-container.tsx`、`mobile-surface-view.tsx`、`terminal-server.ts` 和 `tmux.conf` 检查断连、重置、重新附着和 tmux 历史设置。按评审允许的文档方案记录限制，未新增历史回放。 |
| 6、7、8 | `plugin-panel.test.ts` 验证未知、浏览器与差异面板的快捷键保护、正常切换、实例撤销、后台 Tab 写回、移除与会话替换。`layout-tab-creation-callers.test.ts` 挂载真实移动页面，替换带 key 的模拟子视图，验证旧标题栏命令失效、旧目录仍写回正确 Tab。 |
| 11、12 | `plugin-host.test.ts` 模拟进程和工作区激活超时、迟到清理、重试及已删除作用域拒收。`plugin-rpc.test.ts` 覆盖查询工作区后、分派前删除且原本无活动组的竞态。 |
| 13 | 通过 `node --import tsx` 在内存编译 `server.ts` 中的代理判断，使用真实路径分类与模拟鉴权、节点解析和转发。两类节点、两种鉴权结果、四种预期头共 16 组通过。未认证的带头请求均为 401，认证后错位为 409，转发时无预期节点头。 |

`pnpm tsc --noEmit --pretty false` 和 `git diff --name-only -z -- '*.ts' '*.tsx' | xargs -0 pnpm exec eslint` 通过，覆盖 39 个改动文件。Browserslist 提示数据过期，未更新依赖。`git diff --check` 和规格跟踪检查通过，五份变更规格文档中的 63 个本地链接目标均存在。

最终代码执行 `pnpm build` 通过，Next.js 生成 24 个静态页面，standalone 后处理与 tsup 服务端打包成功。

本轮未重跑浏览器、手机真机、Electron 或真实慢速 VPN。代理、超时和并发验证采用受控模拟，未测真实多窗口网络时延。此前的实机及性能记录仅属对应历史轮次。

## 2026-12-16 P1 工作台与 Git 独立窗口

使用 Chromium、生产服务、临时凭证和独立 tmux。验证对象为 [P1-01～05](../spec.md#p1-工作台定制与官方视图试点) 的内置功能。完整外部插件场景仍按 P2 验收。

| 条件 | 本次运行及结论 |
| --- | --- |
| P1-01、02 | [偏好单测](../../../../../tests/unit/lib/workbench.test.ts)、[存储](../../../../../tests/unit/lib/session-workflow-storage.test.ts)和[工作区删除](../../../../../tests/unit/lib/workspace-delete.test.ts)覆盖默认值、三层覆盖、未知项、非法位置、并发、磁盘失败、删除及广播。浏览器拖动 Git 到首位、隐藏横向分屏，打开新窗口后可读取保存值。双窗口分别编辑位置和顺序，取消不写入，冲突后手动重新应用，两个字段均保留。 |
| P1-02、03 | 跨站写 403、隐藏核心入口 400、版本冲突 409、不存在的工作区 404。注入保存 503，原设置和草稿保留，重试成功。恢复所选范围分别验证取消与应用。重连刷新由[同步测试](../../../../../tests/unit/lib/session-workflow-reconnect.test.ts)覆盖。两套本地服务连接旧节点，偏好 404 后仍能用默认布局打开 Git，向错误节点写入返回 409。 |
| P1-03 | 触屏模拟 390×844 浅色 16 px、320×675 深色 20 px、700×350 横屏浅色 18 px，设置页无水平溢出。手机标题栏和侧栏抽屉入口均打开全屏 Git，可关闭，无分离按钮。检查 11 种语言的 34 个工作台文案键和设置入口均完整。 |
| P1-04 Web | 指针越界释放、Esc 取消、按钮打开、来源无重复内容、收回到最新停靠位、子窗显式关闭 Git 和系统关闭分别检查。模拟弹窗拦截、空窗口不应答超过 10 秒，来源保留。切换 Beta 后子窗仍显示 Alpha 的变更，返回后能定位。来源刷新不重开，其他客户端关闭原视图后子窗退出。远端子窗切换回本机后聚焦复核失效。 |
| P1-04 Electron | Electron 41.1.1 主进程连接生产服务，Xvfb 1920×1080。验证标题栏命中、点击与拖出、Esc 后窗口数为 1、最小化保留占位、来源放回、系统关闭及子页 `electronAPI` 未定义。 |
| P1-05 | `pnpm exec vitest run workbench session-workflow-storage plugin- content-header header-space split-shortcuts mobile- workspace- layout- remote-node terminal-surface-input session-workflow-reconnect --maxWorkers=3` 通过 50 个文件、478 项。使用 `--execArgv=--trace-warnings` 复跑同样通过，Node `TimeoutNaNWarning` 在 `plugin-panel.test.ts:89` 模拟 `visibilitychange` 时触发，具体监听器未定位。完整 `pnpm tsc --noEmit --pretty false`、改动 TS/TSX 文件 `pnpm exec eslint --no-ignore`、`pnpm build:electron:main` 通过。 |

### Git 停靠回归

Chromium 1440×900，左导航 240 px，两个工作区各有一个真实终端，Alpha 中有本地变更。首次复测发现拖动未保存、换向后上限作用到了主面板、连续换向发生布局异常，以及关闭后再打开没有键盘控制目标。修正过程见[实施记录](./build.md)。

1. 初始右侧宽约 432 px。拖动分隔条向右约 106 px，等待保存后读取 `diffSettings.panelSize` 为 27，刷新前后宽度均约 323.73 px。
2. 在另一客户端依次改为底部、左侧、右侧、左侧、右侧。底部高约 229.77 px，左右宽均约 323.73 px。检查焦点分隔条的 `aria-controls`、原终端 DOM 连接状态和保存值。分离后改回底部，放回使用最新位置。
3. 从 Git 关闭状态打开左侧面板，聚焦分隔条，按右方向键，布局值从 27 变为 32，面板宽度从 323.73 px 变为 383.69 px。关闭 Git 后左侧工具区宽度为 0。另用独立页面挂载实际分屏库，三种停靠位置从收起到打开后均可用方向键调整。

最终 `pnpm build` 通过，Next 生成 24 个静态页面，后处理及 tsup 成功。上述三步和双窗口、拖出、放回、显式关闭、系统关闭、来源刷新场景均在最终生产构建通过，无页面脚本异常。最后的分隔条注册调整另跑完整类型检查及该文件 ESLint 通过。移动模拟、双节点和 Electron 的验证在本轮分隔条修正前完成。`git diff --check`、规格跟踪、161 个本地链接、14 项依赖、4 个 JSON 示例、109 个唯一场景编号检查通过。

### P1 性能对照

与上文 S12-09 口径一致。1440×900，交替采样历史基线 `01bcd939` 与本工作树生产构建。基线早于 P0，本表差异包含此前的改动。见[原始样本](./metrics-p1.json)。采样在分隔条修正和删除偏好通知补充前完成。

| 场景 | 每版样本 | 基线中位 / P95（ms） | P1 中位 / P95（ms） | 基线请求中位 / P95 | P1 请求中位 / P95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 页面冷启动 | 12 | 1956 / 2502 | 2097 / 2678 | 21 / 24 | 22 / 22 |
| 缓存切换 | 24 | 317.5 / 446 | 325.5 / 346 | 9.5 / 11 | 10 / 11 |
| 打开 Git | 12 | 328 / 557 | 403 / 428 | 5 / 5 | 5 / 5 |

冷启动增加一次并行偏好读取。样本中位耗时分别高 141、8 和 75 ms，无法分离单项变更影响。P1 打开前、打开约 10 秒及关闭约 10 秒后 DOM 节点 482→667→482，WebSocket 始终为 3，变更相关请求累计 0→3→3，堆内存 16.3→17.1→16.9 MiB。监听器 656→993→795，基线 651→985→790。两版首次关闭后均高于初值，P1 未做长时间资源趋势测试。

本轮隔离仓库无法连接上游，Git 以本地变更验证。浏览器测试出现零星连接关闭日志，来源页追踪到 Inter 字体文件加载失败。未验手机真机、双物理屏、安装包、浏览器改开标签页、应用崩溃恢复和真实广域网。

## P1 评审修正验证（2026-12-17）

本次在隔离目录和私有 tmux 中运行生产构建，使用 Chromium、Linux Electron（Xvfb）、移动端模拟和旧版对端。浏览器脚本位于本地 `../p0-check.NL4cdi/review-*.cjs`，测试服务已停止。未跑实体手机、Windows 或 macOS。

| 反馈 | 本次验证与结果 |
| --- | --- |
| 1 | [握手回归](../../../../../tests/unit/lib/plugin-detached.test.ts)验证二次握手、过期响应、来源退出后迟到消息。Chromium 子窗刷新后可定位，来源切至 Beta 再刷新子窗仍显示 Alpha 文件，放回、系统关闭、来源刷新恢复停靠均通过。无 opener 显示失效。旧版远端切回本机并发送节点广播，子窗关闭，旧节点请求 409。Electron 子窗刷新、最小化放回、拖出通过。 |
| 2、10 | [Git 视图回归](../../../../../tests/unit/lib/plugin-panel.test.ts)模拟二次失败后跳过下一轮完整加载、手动重试、慢补丁期间离仓、旧响应丢弃和回仓重新拉取，均通过。 |
| 3 | Electron 测试替换外链处理器并模拟空来源 URL，发送非法导航和合法外链，验证拦截、合法链接交给系统及外链 Promise 拒绝后主进程继续运行。 |
| 4 | Chromium 模拟开窗被拒、手动提前关窗、候选超时与其他客户端关闭视图。提前关窗无误报，超时显示连接失败。忙碌和焦点改变时静默收回通过源码检查。 |
| 5、12 | [标题栏交互](../../../../../tests/unit/lib/content-header-interaction.test.ts)验证加载中及隐藏时无按钮和状态请求，启用后首次请求和 Git → 编辑器 → 分屏分隔通过。移动端复用加载规则，未单独统计冷启动请求。 |
| 6、13 | [重连回归](../../../../../tests/unit/lib/session-workflow-reconnect.test.ts)验证版本 9 回滚到 1、保存到 2 后丢弃迟到的 1、退出时取消保存。Chromium 双页冲突重新应用通过。取消不报错的设置页分支通过源码检查。 |
| 7 | [存储回归](../../../../../tests/unit/lib/session-workflow-storage.test.ts)验证局部偏好恢复、只读不写盘、恢复备份后重复保存、外层损坏拒写。浏览器接口校验 400、403、404、409 和模拟 503 后重试通过。 |
| 8、9 | Chromium 拦截 Sync 模拟长请求，延迟首次 PATCH，切至历史、触发焦点复核、切回变更。界面即时切换，保存期间无重叠 GET，最终落盘为变更，随后复核。卸载中止请求通过源码检查。 |
| 11 | Chromium 模拟手机在全屏时同步隐藏再显示，确认仅恢复入口，并验证抽屉可主动打开。390×844、320×675、700×350 窗口下设置无横向溢出。 |
| 14、15 | [布局回归](../../../../../tests/unit/lib/layout-tab-creation-cwd.test.ts)验证未知标签及含已知和未知类型的窗格拒绝删除，文件及 tmux 保持原状。Chromium 桌面和移动端注入未知类型，错误区仅有重试，未显示终端或为该会话开连接，标签和窗格 DELETE 均为 409，原会话引用保留。CLI 拒绝分支通过源码检查。 |

- `pnpm exec vitest run workbench session-workflow-storage plugin- content-header header-space split-shortcuts mobile- workspace- layout- remote-node terminal-surface-input session-workflow-reconnect git-diff-api idle-tab --maxWorkers=3` 通过 54 文件、539 项。新增握手测试后单跑 `pnpm exec vitest run plugin-detached` 通过 1 项，共 540 项。既有 `TimeoutNaNWarning` 仍出现。
- `pnpm tsc --noEmit --pretty false`、改动 TS/TSX 的 `pnpm exec eslint --no-ignore`、`pnpm build`、`pnpm build:electron:main` 通过。ESLint 有 Browserslist 数据时效提示。
- `git ls-files --error-unmatch` 核实规格已跟踪。使用 `python3 ../p0-check.NL4cdi/verify.py` 检查规格链接、锚点、JSON、依赖和 109 个场景编号，使用 `git diff --check` 检查差异格式。

## P2-01 至 P2-05 首批验证（2026-12-17）

- `node examples/workspace-overview/pack.mjs` 生成[独立包](../../../../../examples/workspace-overview/overview.pmux)。使用实际包运行[清单、管理与进程测试](../../../../../tests/unit/lib/plugin-extensions.test.ts)。
- `pnpm exec vitest run plugin- workbench workspace- remote-node session-workflow-storage session-workflow-reconnect mobile- session-files --maxWorkers=3` 通过 43 文件、448 项。追加 `--execArgv=--trace-warnings` 定位到既有 `plugin-panel.test.ts:89` 的 jsdom 事件触发 `TimeoutNaNWarning`，复跑仍全部通过。
- `pnpm tsc --noEmit --pretty false`、改动的 TS/TSX/JS/MJS 文件 `pnpm exec eslint --no-ignore`、`pnpm build`、`pnpm build:electron:main` 均通过。ESLint 有 Browserslist 数据更新时间提示。`git diff --check`、规格 Git 跟踪、链接、依赖与 JSON 校验通过，109 个场景编号唯一。编号检查只验证文档结构。
- 生产 standalone 服务使用独立 HOME、tmux、PID 和临时目录。以 Playwright 驱动 Chromium 及 Linux Xvfb 下的 Electron 41.1.1，测试结束已停服。隔离服务重启后既有终端元数据首次查询出现 404，后续恢复 200。外部插件正常加载。

| 验收 | 实际验证结果 |
| --- | --- |
| P2-01 | 未登录的管理接口返回 401，固定框架 GET 可匿名访问。浏览器上传、预检、安装后默认停用。重复内容、冲突更新、路径越界、重复文件、超限、非法权限、依赖缺失和循环均有测试。语法无效的后端返回 400，顶层主动抛错的模块也能通过纯语法预检 |
| P2-02 | 验证工作区授权、全局默认、显式停用与恢复继承。跨站修改返回 403，过期 revision 返回 409。修改计数设置后视图重建、旧授权失效，安全模式移除入口及视图 |
| P2-03 | 侧栏直接调用命令打开视图，收到一次初载与一次命令请求。活动面板刷新只增加一次 RPC。浏览器限制父 DOM 访问，第二条 CSP 拒绝复用 nonce 加载外链。无授权资源请求和伪造实例 ID 被拒绝。Electron 中框架来源为 null，无 electronAPI、require 或授权令牌。手机模拟 390、320 像素宽度全屏，320 像素设置内容无横向溢出 |
| P2-04 | 两工作区共享同一后端进程，同工作区并发打开共享激活代次。停用 Alpha 后两个实例的旧请求均返回 403，Beta 仍返回自己的名称和计数。恢复继承只更新 Alpha 的代次。重复释放成功，删除工作区的运行时测试取消在途调用 |
| P2-05 | 已构建服务通过 UI 安装 0.1.0，刷新工作台再打开视图，更新至 0.1.1 并回退，原设置保留且需要重新授权。错误包不替换在用版本。卸载使所有授权失效 |

尚未验证开发服务器、真实远程双节点、手机实机、打包后的桌面发行版和长时间运行下的超时与崩溃恢复。完整 P2 的其他条款见[任务表](../task.md)。

## P2-06～11 终端、任务和工作台面板（2026-12-17）

本轮单元及 Web 验证使用临时隔离目录。生产服务和 tmux 均运行在独立 PID、HOME 与临时文件系统中。重启检查只重启该宿主进程，保留测试 tmux。浏览器和 Electron 脚本在工作区外执行，仓库内保留单元测试和可安装样例。

| 验收 | 执行和结果 |
| --- | --- |
| P2-06 | [终端单测](../../../../../tests/unit/lib/plugin-terminal-resources.test.ts)覆盖清单、授权、并发幂等、跨工作区、同名替代、身份未知和写盘中断。Chromium 桌面导入并信任终端工具，必需视图绑定前没有 iframe，可选视图先打开再附着。通过 bridge 真实发送中文和 shell 输入并读取结果。两个窗口打开相同视图只产生一份逻辑绑定。 |
| P2-07 | 同一终端被第二个视图引用后只能解绑，旧确认被禁用。记住结束后再次关闭仍弹确认，取消保留进程。拦截策略 PATCH 使其返回 503，原视图和绑定仍在，取消记住后可本次结束，两个窗口同步关闭。 |
| P2-08 | Chromium 生产构建验证后台筛选、读取输出、宿主 PTY 输入和原插件重连。删除工作区返回 409，重启后原资源 ID 和先前的终端输出仍在。安全模式仍可管理、取消结束和确认结束。390 和 320 像素手机模拟检查全屏、管理列表和重连。Electron 41.1.1 在 Xvfb 下检查隔离来源、无 preload/Node/token 暴露、终端读写和关闭确认。 |
| P2-09 | [任务单测](../../../../../tests/unit/lib/plugin-jobs.test.ts)使用真实 Node 子进程与模拟账本，覆盖缺权、写失败、幂等、取消未结束仍阻塞、局部配置保护、完成、崩溃和中断恢复。Chromium 在生产服务导入计时器，验证关闭视图后继续、停用与工作区删除被拒绝、宿主取消及重启后中断。 |
| P2-10 | Chromium 工作台将运行中的面板从右侧移到底部并重排，检查输入草稿、实例授权次数与绑定 ID 保持。验证入口隐藏、固定管理入口可见、未声明停靠目标返回 400。自动化覆盖设备分层和保存偏好。 |
| P2-11 | 在隔离节点将示例变更为不支持后台的 0.1.1。检查升级时工作区后台策略回到询问，终端保留。回退至 0.1.0 后需重新信任，原资源可显式重连，底部位置和后台策略恢复。 |

最终自动化命令为 `node node_modules/vitest/vitest.mjs run plugin- workbench workspace- remote-node session-workflow-storage session-workflow-reconnect mobile- session-files tmux-session-cwd worktree- terminal- --maxWorkers=2 --testTimeout=25000`。70 个测试文件通过，740 项通过，12 项跳过。首次执行时旧测试的文件系统模拟与真实日志写入冲突，另有键盘测试超时。修正缺失文件模拟，使用可写临时测试根目录并降低并发后通过。仍有 jsdom 未实现 Canvas 和 TimeoutNaNWarning 提示。

`pnpm tsc --noEmit --pretty false`、改动文件 `pnpm exec eslint --no-ignore`、`pnpm build`、`pnpm build:electron:main` 均通过。ESLint 启动时提示 Browserslist 数据较旧。核对 11 种语言的终端、任务和插件设置键，以及 3 个示例归档与源码。桌面终端、Electron 和任务流程在 P2-09 构建验证，P2-10～11 构建另验布局、升级回退和移动端。未执行真实手机、物理双屏、安装包或远程双节点联调。未覆盖的 P2 目标见[任务进度](../task.md)。

## P2-12 停用与依赖恢复（2026-12-17）

本轮验证覆盖 [S09-04～10](../detail/scenarios.md)。自动化使用 [停用测试](../../../../../tests/unit/lib/plugin-stop.test.ts) 的真实 Node 子进程、模拟存储和故障注入。运行验收使用生产构建、隔离 HOME、独立 tmux、Alpha/Beta 工作区及 Chromium。测试服务已停止。

| 场景 | 本轮证据 |
| --- | --- |
| S09-04～05 | 在途请求可返回，旧请求尝试派生任务被拒绝。冻结期间新授权和 RPC 不可用，另一工作区可继续调用。覆盖取消、模拟时钟 120 秒、修订冲突、首次写盘失败和自然完成后确认。双窗口验证另一窗口的入口冻结及取消恢复，原 iframe 可用。直接 PATCH 停用及绕过确认的继承操作分别返回 400 和 409。 |
| S09-06～07 | 真实清理钩子耗时 5.4 秒，进入待重试，B 可新开任务且进程代次不变。重试等待同一次清理完成。另测局部清理失败后全安装必须重新确认，以及最终保存失败后的补提交。生产服务用永不返回的钩子触发待清理，核对已持久化的操作，再重启服务，自动完成停用。 |
| S09-08 | 桌面双窗口用计时器和依赖它的终端插件，确认页列出一个任务和一个保留终端。取消停用不影响计时器，确认取消任务后账本进入 cancelled，终端仍运行且保留、无插件引用。390px 触屏模拟打开确认，320px 取消，卡片可用宽度和滚动宽度同为 286px。 |
| S09-09～10 | 菱形依赖去重、共享进程中局部激活失败、子进程崩溃和任务中断。首次浏览器重试发现严格输入校验拒绝 `action`，修复后通过 API 处理器测试和重新构建后的生产页面复验。页面展示消费者到依赖的版本路径，显式重试后可打开消费者视图，命令完成、冻结和解除均通过。 |

检查命令及范围如下。

- 在 bwrap 隔离环境运行 `vitest run plugin- workbench workspace- remote-node session-workflow-storage session-workflow-reconnect mobile- session-files tmux-session-cwd worktree- terminal- --maxWorkers=2 --testTimeout=25000`，71 个文件共 750 项通过，12 项跳过。保留既有 jsdom Canvas 未实现及 TimeoutNaNWarning 输出。最后修正重试请求校验后执行 `pnpm exec vitest run plugin-stop --testTimeout=20000`，包含 API 入口的 10 项均通过，并再次验证桌面停用全流程。
- `pnpm tsc --noEmit --pretty false`、改动脚本的 `pnpm exec eslint --no-ignore` 和 `pnpm build` 通过。ESLint 有 Browserslist 数据过期提示。重试校验修正后亦完成类型检查、受影响文件 ESLint 和生产构建。
- 规格链接、锚点、示例、依赖和场景编号检查，`git ls-files --error-unmatch` 核验主规格，`git diff --check` 检查差异格式。
- 本轮没有单独执行 Electron、物理手机或跨远程节点实机验收。磁盘写入失败及 120 秒期限通过自动化模拟验证。未覆盖后续多实例 Tab、外部自由窗口与跨版本迁移。

## P2 评审修正（2026-12-18）

| 反馈 | 本轮证据 |
| --- | --- |
| 1 | [管理界面测试](../../../../../tests/unit/lib/plugin-management.test.ts)在 StrictMode 中使用真实 SWR、模拟 fetch，覆盖共享订阅、私有变更取消、工作区与节点切换、输出读取、任务收起重开、停用轮询中止和独立解冻。[终端资源测试](../../../../../tests/unit/lib/plugin-terminal-resources.test.ts)模拟等待锁、读取工作区和检查会话时断连，确认未创建终端。 |
| 2、3 | 任务和终端组件渲染同一本地时间，断言均为 `2026-10-03 15:04:05`。 |
| 4 | 模拟 8,388,609 字节归档，检查中文错误包含上限、未读取文件且未发请求。8,388,608 字节进入预检并显示安装入口。用 `next-intl` 的 `createTranslator` 检查 11 种语言的 `packageTooLarge` 均渲染上限。 |

- `pnpm exec vitest run plugin- terminal-surface-input layout- workspace- remote-node base-path git-diff-api parse-git-diff tab-agent agent-mode agent-provider agent-state session-history mobile- workbench load-client-messages --maxWorkers=2 --testTimeout=25000` 通过 617 项，退出码 0。包含前一组 185 项检查。
- `pnpm tsc --noEmit --pretty false`、本次修改的 13 个 TypeScript 文件的 `pnpm exec eslint` 和 `pnpm build` 通过。构建输出两条 Turbopack NFT 文件追踪警告，涉及插件安装路由与 `next.config.ts`。
- 界面验证采用 jsdom，未连接真实远端或运行 Electron、手机与完整浏览器验收。未运行全仓测试，未复核此前报告的 fs mock 泄漏。关闭界面不保证撤销服务端已开始的操作。

## P2-13～14 外部 Tab 和独立窗口（2026-12-18）

在隔离 HOME、进程、tmux 和临时工作区内使用生产服务、Chromium 与 Electron，分别安装概览与终端工具示例。浏览器脚本为工作区外临时验证，仓库内保留单元回归用例。

| 验收 | 本次执行及结果 |
| --- | --- |
| PL-06、07、17、26 | 新建两个同类概览 Tab，刷新后保留。普通 DELETE、改为原生终端、跨工作区 grant 均遭拒绝。向分离的指定 Tab 投递一次刷新，观察到目标子页新增一次对应 RPC。安全模式撤销窗口，原 Tab 占位，解除后恢复。另一客户端关闭原 Tab 后分离窗口退出。 |
| PL-23～25 | 新建第二个同类终端 Tab 时重新选择。共享后关闭第二个仅去除对应引用。取消关闭保留 Tab，选择后台后原进程仍运行，从固定管理入口重开至新 Tab。独立窗口取消结束后仍可输入，再次操作并明确确认后终端退出。 |
| S03-08～15 | Chromium 验证点击、拖出、Esc 取消、弹窗拦截保留原位、输入草稿阻止交接、子页刷新、切换工作区、主动放回、系统关闭、来源刷新、独立窗口显式关闭视图。拦截放回时的资源包请求，子窗口保持可用，恢复网络后可重试。终端交接前后只有一份绑定。首轮发现顶部 Git 错查插件占位会话，修复后复测未见 404。 |
| 平台 | 390×844 与 320×720 手机浏览器模拟，验证抽屉新建、无分离入口、刷新、关闭以及 320 像素视图无横向溢出。Electron 41.1.1 在 Xvfb 中验证独立窗口、子页刷新和放回，子页 `electronAPI`、`require` 均未暴露。 |
| 自动化 | 隔离运行 `pnpm exec vitest run plugin- layout- content-header status-manager split-shortcuts workbench workspace- remote-node session-workflow-storage session-workflow-reconnect mobile- session-files tmux-session-cwd worktree- terminal- --maxWorkers=2 --testTimeout=25000` 同等参数，81 文件、820 项通过，12 项跳过。有既有 jsdom Canvas 和 TimeoutNaNWarning 提示。随后补充分屏路径，定向运行 `layout- split-shortcuts content-header plugin-terminal-resources plugin-extensions`，12 文件、82 项通过，包含新增布局保护用例，结果有重叠。 |
| 分屏与移动 | 首次生产包分屏后原 iframe 加载失败。浏览器探针确认移动容器重建了浏览上下文。改为在新窗口对象上重新鉴权后，最终构建实测向右和向下分屏、原终端输入框恢复、新视图等待绑定、跨窗格移动保留 ID 和引用、整窗格删除返回 409。同一窗口对象内自行重载仍拦截，手动重试恢复。 |
| 工程检查 | 完整 `pnpm tsc --noEmit --pretty false`、改动源码和测试 `pnpm exec eslint --no-ignore`、`pnpm build`、`pnpm build:electron:main` 通过。ESLint 有 Browserslist 数据时效提示。Turbopack 报告两条插件安装入口文件追踪范围警告。核对 11 种语言键、两个示例归档与源码一致。独立窗口和手机验证在分屏修正前的生产包执行，最终包另验分屏与移动。 |

未执行物理多显示器、真实移动设备、远程双节点切换、窗口进程崩溃注入或安装发行包验收。当前支持插件主动标记未保存内容。系统关闭或进程退出不保证恢复未持久化的输入。多视图批量处置、其他贡献和跨版本持久状态迁移见[后续任务](../task.md)。

### P2-13～14 交接与重试修正（2026-12-18）

按[修正验收](../spec.md)在隔离 HOME、tmux 和临时工作区中使用生产构建验证。延迟与故障注入通过仓库外 Playwright 脚本执行。

| 反馈 | 本轮证据 |
| --- | --- |
| 1、3 | Chromium 拦住候选资源包，分别切换到 Beta 和普通 Tab 后放行。子窗继续显示 Alpha，切回可定位。刷新子窗和放回期间从菜单向原 Tab 各发一条命令，放行前无业务 RPC，放行后只有最终承载者执行一次额外刷新。重握手期间由占位点击关闭，Tab 与子窗一起退出。拦截放回使准备失败时子窗仍可用。 |
| 2、4、8 | [投递单测](../../../../../tests/unit/lib/plugin-view-delivery.test.ts)通过真实 MessageChannel 验证暂存和活动超限、取消后补位、重复激活和面板队列隔离。不可用兜底仅处理关闭通过代码检查，未在浏览器单独注入待重信任瞬间的菜单点击。 |
| 5 | 在标签栏点击非活动 Tab 的关闭，延迟 POST 并切工作区后放行，服务端移除原 Tab。存在终端绑定时响应 409，切走后显示关闭失败且保留原绑定。留在原位或已分离时均要求确认，取消保留会话，子窗再次明确确认后结束。另验共享解绑、后台保留和重开。 |
| 6、7 | 阻断创建后两次布局读取，重试沿用原请求 ID。并发重复 POST 返回原 Tab，正常新建得到不同 ID。丢弃已提交的创建响应后按 ID 恢复。网络拦截测试出现超过脚本 10 秒的等待，另强制首次复核请求挂起至客户端 30 秒超时，第二次读取恢复原 Tab，布局仅新增一个。另一客户端已删除菜单目标时拒绝点击且无命令授权。首次实测另发现迟到的焦点 PATCH 覆盖新 Tab，延迟响应稳定复现，修正后相同场景通过，见[回归用例](../../../../../tests/unit/lib/workspace-switch-performance.test.ts)。 |
| 9、10 | [资源单测](../../../../../tests/unit/lib/plugin-terminal-resources.test.ts)验证第二个 Tab 和无 Tab 面板附着均不改写所属 Tab。移动端模拟在已有 Tab 命令导航时阻断布局读取，显示读取错误、关闭抽屉，重新打开菜单处于折叠状态。面板同步抛错的提示分支通过代码检查。 |
| 平台与构建 | Chromium 手机 390×844、320×720 新建、刷新、关闭通过。桌面分屏、跨窗格移动、绑定保护通过。Electron 41.1.1 在 Xvfb 下分离、子页隔离、刷新、放回通过。未测物理双屏、真实手机和远程双节点。 |

隔离执行 `vitest run plugin- layout- content-header status-manager split-shortcuts workbench workspace- remote-node session-workflow-storage session-workflow-reconnect mobile- session-files tmux-session-cwd worktree- terminal- --maxWorkers=2 --testTimeout=25000`，82 文件、827 项通过、12 项跳过，存在 jsdom Canvas 和 TimeoutNaNWarning 提示。完整 `pnpm tsc --noEmit --pretty false`、改动文件 `pnpm exec eslint --no-ignore`、`pnpm build` 均通过。ESLint 提示 Browserslist 数据时效，最终构建有一条插件安装入口的 Turbopack NFT 追踪范围警告。

### P2-15～16 动作、状态和设置（2026-12-18）

在独立的 PID、用户目录和 tmux 环境启动本地生产构建。通过临时 Playwright 脚本驱动 Chromium 138，使用重新打包的工作区概览，经 API 预检、安装和信任后操作界面。

| 验收范围 | 本轮结果 |
| --- | --- |
| S03-02、03、06 | [清单与偏好用例](../../../../../tests/unit/lib/plugin-slots.test.ts)覆盖旧包、重复、越界、非法文本、错误配置引用和未开放位置。浏览器确认目录含十个位置，安全模式撤回动作和状态，退出后恢复。 |
| S05-01～03 | 从普通 Tab 的工具按钮和右键菜单打开面板并读取正确的来源 ID。两个插件 Tab 同时存在时，右键非活动匹配 Tab 正确定位，工作区操作可选择或取消。拦截授权请求替换为不存在的来源 ID，收到 404，随后有效命令仍成功。未实际删除其他客户端的 Tab。`reject` 分支仅源码检查。 |
| 状态及窗口 | [桥接用例](../../../../../tests/unit/lib/plugin-view-delivery.test.ts)验证暂存、非法值拒绝、激活合并和释放。浏览器验证动态会话数、关闭后默认标题、分离与子窗口重载后更新。 |
| S02、S04 | 工作台关闭 Tab 动作仅影响当前分组，API 写入隐藏工作区动作后刷新保持、重置恢复。单测覆盖分层排序、跨位置拒绝和部分字段错误不写入。插件设置修改整数、枚举后成功打开紧凑视图。 |
| S11-02 | 390×844 模拟空窗格仅显示工作区动作和状态，有标签时从更多菜单执行来源命令并打开全屏视图。未在真实手机、物理多屏、Electron 或远程双节点重测。 |

隔离执行 `vitest run plugin- workbench content-header mobile- workspace-switch-performance session-workflow-storage session-workflow-reconnect --maxWorkers=2 --testTimeout=25000`。初次运行暴露无字段插件加载路由依赖和模拟目录只读，分别通过跳过空表单和使用独立可写测试根目录解决。最终 19 个文件、171 项通过，有 `TimeoutNaNWarning` 提示。完整 `pnpm tsc --noEmit --pretty false`、改动脚本的 `pnpm exec eslint --no-ignore`、`pnpm build` 及 `git diff --check` 通过。ESLint 提示 Browserslist 数据时效，构建仍有插件安装入口的 Turbopack NFT 追踪范围警告。PL-26 的主题和布局预设联合验收留待后续。

### P2-15～16 轻微问题修正（2026-12-21）

| 验收 | 结果 |
| --- | --- |
| `More` 路由 | 源码检查确认三个桌面调用点显式传入 `mobile={false}`，移动菜单显式传入 `mobile`。状态项存在与否不再改变动作路由。 |
| 清单错误原因 | `plugin-extensions` 与 `plugin-slots` 定向测试共 12 项通过。新增用例验证激活事件、命令视图、入口权限、资源权限、依赖自引用和设置默认值分别返回具体路径及大写原因。 |
| 整数设置校验 | `plugin-management` 定向测试通过 6 项。使用组件实际创建的 Zod schema 验证 `NaN`、小数、越界、超过 `Number.MAX_SAFE_INTEGER` 被拒绝，合法值通过。 |
| 工程检查 | `pnpm tsc --noEmit --pretty false` 通过，受影响源码和测试的 ESLint 通过，`git diff --check` 通过，`pnpm build` 通过。 |

本轮构建仍输出既有的两条 Turbopack NFT 追踪范围警告，路径涉及 `next.config.ts`、插件安装入口和 `extension-package.ts`，未导致构建失败。没有重复执行真实浏览器、Electron、实机手机或远程节点验收。整数输入的交互测试受当前 jsdom 与 `@base-ui/react/input` 事件模拟限制，本轮以组件复用的 Zod schema 做自动化校验，表单实现仍通过完整类型、ESLint 和生产构建检查。

## 2026-12-21 AppImage 启动验证

- `pnpm pack:electron:linux` 成功生成 `release/purplemux-improved-0.5.25.AppImage`。
- 使用独立临时 HOME、Xvfb 1920×1080、`APPIMAGE_EXTRACT_AND_RUN=1` 启动 AppImage。
- Electron 41.1.1 主进程成功启动，远程调试端口可访问，返回 `purplemux-improved/0.5.25 Electron/41.1.1` User-Agent。
- 日志完成 shell 环境初始化，未出现应用启动失败。
- 本次只覆盖打包产物解包和启动，不覆盖真实物理双屏、真实手机、崩溃恢复或远程双节点。
