# 实施结果

状态：代码已实现。

- 清单新增 `contributes.sidebar.primary`，主侧栏 view 只能声明 `placements: ["sidebar.primary"]`，且必须是无资源 view。
- `PrimarySidebar` 接入桌面 `Sidebar` 和移动导航抽屉的内容区域。
- 宿主保留 AppLogo、节点切换、核心工作区壳、插件管理、运行中终端、设置、退出和恢复相关入口。
- 主侧栏复用现有 `Host`、`connectView`、版本校验、授权撤销和 Webview sandbox。
- 加载失败、插件停用、版本变化或当前工作区不可用时移除插件覆盖层，核心侧栏继续显示。
- 工作台设置支持按全局、工作区、桌面和移动作用域选择或显式恢复核心侧栏。
