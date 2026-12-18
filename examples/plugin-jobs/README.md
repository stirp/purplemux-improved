# 后台计时器

运行 `node examples/plugin-jobs/pack.mjs` 重建 `plugin-jobs.pmux`。在「设置 → 插件」安装并信任该包后，打开「后台计时器」，点击「开始计时」。关闭视图，进入「设置 → 插件 → 插件后台任务」，可查看、取消或等待两分钟完成。

后端在 RPC 中调用 `ctx.jobs.start({ title, idempotencyKey }, run)` 得到任务 ID。`run` 接收工作区 ID、任务 ID、设置和独立的 `AbortSignal`，必须等待实际工作结束才返回。插件端的请求重试使用同一个键，重新开始使用新键。宿主重启不会补跑计时器。
