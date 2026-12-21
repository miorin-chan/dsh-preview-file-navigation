# 工作区文件

[English](README.md)

在左侧栏会话列表下方浏览当前会话的工作目录与本轮 Agent 读写过的文件，点击文件即可打开右侧内置预览。

- 点击工作区名称或三角按钮，按 **本轮文件 → 全部文件 → 收起** 三态循环切换（空心圆表示只读过，实心圆表示修改过）。
- 点击右侧放大镜可 **搜索文件名或路径**，按 `Esc` 或搜索框关闭按钮恢复先前的目录视图。

在 **插件** 页打开 **工作区文件**（或在 **设置 → 模块化改良计划** 中展开该项），即可选择 **默认视图**。
初始选项为 **本轮文件**。选择保存在当前浏览器，下次打开或刷新页面时生效。
手动切换侧栏视图不会改写默认值。

适用于 DeepSeek Harness Web 客户端，支持的版本见[包清单](package.json)。
可独立安装 `@miorin/dsh-preview-file-navigation` 或通过 **模块模块化改良计划**（`@miorin/dsh-atlas-atlas`）按需启用。
本地安装：在本目录运行 `pnpm install --frozen-lockfile` 后，
从 **插件 → 添加插件** 选择本目录（安装期间保留目录路径不变）。

## 实拍截图

**本轮读写文件**

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/turn-files-dark.png"> <img
width="224" alt="工作区文件树显示本轮只读（空心圆）与修改（实心圆）标记" src="docs/assets/screenshots/turn-files-light.png"> </picture>

**工作区文件入口**

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/entry-dark.png">
<img width="218" alt="工作区文件入口" src="docs/assets/screenshots/entry-light.png"> </picture>

**文件搜索结果**

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/main-dark.png"> <img
width="224" alt="工作区文件搜索列出与 release 匹配的路径" src="docs/assets/screenshots/main-light.png"> </picture>

[项目文档](docs/README.md)
