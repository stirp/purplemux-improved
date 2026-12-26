# 实施记录

2026-12-24，按[需求规格](../spec.md)实现。

- [插件开发指南](../../../../../docs/plugin-development.md)覆盖从计数器到命令、双端 RPC、权限及生命周期。沿用仓库的六个插件和打包脚本，未修改宿主或插件包。
- [项目页](../../../../../landing-src/project.njk)提供三种工作场景示意、源码启动、插件下载、版本与贡献入口。[指南页](../../../../../landing-src/plugins.njk)用 Eleventy 的 Markdown 渲染器读取同一份指南。两个页面共用[布局](../../../../../landing-src/_includes/layouts/project.njk)和[样式](../../../../../landing-src/project.css)，使用原生单选按钮与详情展开，无需运行客户端脚本。
- [Eleventy 配置](../../../../../eleventy.config.js)监听指南与归档，构建时读取包内清单并计算 SHA-256。中英文首页、文档首页和 README 增加入口，入门和安装说明对齐 Node.js 24。
- [部署工作流](../../../../../.github/workflows/deploy-landing.yml)沿用既有 GitHub Pages 站点，增加内容触发路径和上传前[产物测试](../../../../../tests/landing/plugin-pages.test.mjs)。预览、示例收录和发布步骤见[维护文档](../../../../../docs/project-pages.md)。

## 2026-12-25 官网入口与插件能力

- [首页布局](../../../../../landing-src/_includes/layouts/base.njk)在固定导航下方提供插件开发和示例入口，页脚保留指南链接。[手册侧栏](../../../../../landing-src/_includes/layouts/doc.njk)和项目页同步提供入口。11 种语言共用[文案表](../../../../../landing-src/_data/i18n.js)，非简体中文首页和手册标出指南语言。中英文首页的原有小字链接直达能力说明。
- [开发指南](../../../../../docs/plugin-development.md)补充 `#capabilities`、`#views` 和 `#settings`，区分宿主面板、RPC 插件、外部包以及各自能调整的范围。沿用同一计数器演示增加帮助标签、字段分组和打开插件面板。网站和仓库共用一份正文。
- 产物测试增加多语言导航和组合清单预检。未修改插件运行时、归档或部署流程。
