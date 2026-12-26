# 项目站维护

项目站沿用仓库的 Eleventy 构建与 GitHub Pages 工作流。只发布静态内容，浏览项目和下载示例无需运行 purplemux-improved 服务。

## 预览和检查

在仓库根目录使用 Node.js 24 和项目指定的 pnpm 版本。只维护站点时可跳过应用的安装脚本。

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm dev:landing
```

打开 [项目主页](http://localhost:8181/purplemux-improved/project/) 或 [插件开发指南](http://localhost:8181/purplemux-improved/plugins/)。链接包含仓库前缀。在另一个终端执行下面的检查前，先停止预览，避免两个进程同时写入 `_site`。

```bash
pnpm build:landing
node --import tsx --test tests/landing/plugin-pages.test.mjs
```

## 内容维护

| 目的 | 编辑入口 | 检查重点 |
| --- | --- | --- |
| 介绍新能力、调整启动方式和反馈入口 | [项目主页](../landing-src/project.njk) | 首屏场景是示意数据。版本与发布状态以仓库发布记录为准 |
| 调整插件入口 | [官网布局](../landing-src/_includes/layouts/base.njk)、[手册侧栏](../landing-src/_includes/layouts/doc.njk)、[多语言文案](../landing-src/_data/i18n.js) | 各语言首页、页脚和手册都链接到同一份中文指南。示例入口指向项目页的 `#examples` |
| 更新 API 或教程 | [插件开发指南](./plugin-development.md) | [指南模板](../landing-src/plugins.njk)读取 Markdown。修改标题锚点时同步目录，代码片段按顺序试跑 |
| 增加或更新示例 | [示例目录](../examples/) 与项目主页的 `examples` | 运行对应的 `node examples/<目录>/pack.mjs`，连同源码交付归档。文件名在所有示例中保持唯一。卡片从包内读取清单，按包的实际字节计算校验值 |
| 调整导航、样式和站点地址 | [公共布局](../landing-src/_includes/layouts/project.njk)、[样式](../landing-src/project.css)、[站点配置](../landing-src/_data/site.js) | 检查桌面、手机、键盘、分享信息及 GitHub Pages 子路径 |

展示插件前先审阅前后端源码、权限和构建结果。`examples/*/*.pmux` 会被复制到下载目录，不能放私有包、凭据或未经审核的产物。发布检查会拒绝未收录的包，并对照源码检查包内的清单、脚本及独立样式文件。页面只提供文件下载，安装和信任由用户在宿主完成。

## 发布与运营

[部署工作流](../.github/workflows/deploy-landing.yml)使用 GitHub Actions 发布 `_site`。仓库的 Pages 来源需设为 GitHub Actions。`main` 上的站点源码、指南、示例目录、Eleventy 配置、站点检查或部署工作流变更会触发构建，也可手动触发。修改示例源码时需要重新打包。检查未通过时工作流会在上传前停止。

发布后从工作流给出的地址进入 `project/` 和 `plugins/`，检查下载与授权信息。每次发布新版时核对启动命令、API 兼容范围和示例。维护者可从 Issues 收集复现步骤，将常见问题补入指南，并通过 Pull Request 审核新的示例。新增的两个页面没有接入第三方分析服务。

## 官方签名目录

在 `github-pages` 环境配置 `PMUX_PLUGIN_SIGNING_KEY`，使用专用 Ed25519 私钥的完整 PEM 文本。只允许可信部署分支读取。在安全的签名环境运行 `node scripts/plugin-registry.mjs public-key < /path/to/signing-key.pem`，将输出的 SPKI 公钥通过独立于站点的可信渠道公布，例如已验证的项目发布公告。用户首次安装或订阅时需粘贴该公钥，匹配后才能确认。保管好原密钥，轮换需要用户重新核对。不要把私钥、凭据或签名环境文件放入站点目录。

部署先构建和预检，再由 `node scripts/plugin-registry.mjs official` 对 `_site/downloads` 中的包生成 `registry/index.json` 和 `registry/<插件 ID>/releases.json`，最后验证签名、来源和包哈希。占位模板 `your-company.example-plugin` 仅供离线下载，签名目录收录其余五个示例。修改归档预检、清单校验或兼容规则也会触发部署检查。未配置密钥时只发布离线下载和空目录。站点使用 `https://blog.shrp.me/purplemux-improved/` 作为直连更新根路径，迁址时同步修改宿主与发布工具，验证没有重定向。上线前检查每个变动包的版本号已递增。

第三方直接使用[独立发布说明](./plugin-development.md#updates)，使用自己的密钥、索引和包地址，不需要访问官方密钥。

站点从 `package.json` 读取项目构建版本和 `pluginApiVersion`，卡片从包内 `engines.purplemux` 与 `engines.pluginApi` 读取作者声明。发布新包前请核对最低兼容宿主，把声明写进清单再打包和签发。旧包未声明时保留提示，不能根据站点当前版本推断兼容范围。更新插件 API 时同步检查发布工具的 API 校验和模板要求。
