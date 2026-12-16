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
