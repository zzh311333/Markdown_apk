# 墨笺

墨笺是为安卓手机和平板设计的离线 Markdown 编辑器。分屏默认随宽度调整，宽屏左右并排，窄屏上下排列。拖动中间的手柄可调整两侧大小，长按手柄可选择上下、左右或自动分栏，也可对调编辑和预览的位置。布局和比例会自动记住。也可以切换成专注编辑或全屏预览。

## 安装和使用

[从 GitHub Releases 下载墨笺 1.6.0](https://github.com/zzh311333/Markdown_apk/releases/tag/v1.6.0)

将 `build/Mojian-1.6.0.apk` 传到 Android 10 或更新版本的设备，在系统文件管理器里打开安装。同一签名的旧版本可直接覆盖安装，保留应用数据。首次安装会显示一篇带表格和流程图的示例。应用使用 Android System WebView 渲染界面，旧版 WebView 上的 Mermaid 预览需要更新 WebView 后使用。

- 从「笔记」进入本机笔记库。可以离线新建、切换、按标题和正文搜索、重命名或删除笔记，编辑内容会自动保存。
- 在编辑区输入即可实时预览标题、列表、任务、折叠块（`<details>` / `<summary>`）、链接、表格和代码。输入 `1. `、`- ` 或 `- [ ] ` 后按回车会自动续写下一项，在空白列表项再按一次回车即可退出列表。选中文字后，可用编辑区上方的按钮添加格式。
- 从「目录」按标题层级查看文档大纲并快速跳转，对应标题若位于已折叠块中会自动展开。
- 行内公式用 `$\rightarrow$` 或 `\(...\)`，独立公式块用 `$$...$$` 或 `\[...\]`。公式可离线预览。需要显示字面美元符号时，可以写成 `\$`。
- 从「外观」选择报刊、现代或学术排版，可搭配朱砂、松绿、雾蓝、陶棕配色。白天、夜晚、跟随系统以及预览字体和字号可以独立调整。
- 从编辑区上方的「插入」添加 Markdown 表格、Mermaid 流程图、时序图或折叠内容块。已有 Mermaid 内容可以直接粘贴到标有 `mermaid` 的代码块中。
- 「教程」包含「快速示例」和「详细教程」，覆盖折叠块、复杂流程图与时序图、状态图、甘特图与饼图等语法，均可一键插到当前光标位置。
- 点「导出 .md」把当前笔记保存成独立文件。如果需要打开已有文件，从笔记库底部点「导入 .md」，它会读取最多 2 MB 的 UTF-8 文本并存成一篇新笔记。

Markdown、Mermaid、LaTeX 渲染和字体均随 APK 提供。预览中的网页图片会显示为占位文字，内嵌的 PNG、JPEG、GIF 和 WebP 可以显示。清除应用数据或卸载会移除本机笔记。

````markdown
```mermaid
flowchart LR
  A[记录灵感] --> B[写下初稿] --> C[整理成文]
```
````

## Windows 构建

使用 JDK 17 或更新版本、Android SDK Platform 35 和 Build Tools 35.0.0。在 PowerShell 运行下面的命令。

```powershell
.\build-apk.ps1 -SdkRoot 'C:\Android\Sdk' -JavaRoot 'C:\Java\jdk-21'
```

可通过环境变量 `ANDROID_HOME` 和 `JAVA_HOME` 指定工具位置。构建脚本会使用项目本地签名密钥生成 APK。后续覆盖安装需要使用同一签名密钥。

界面冒烟测试使用 Node.js、Playwright 和 Chrome。安装 Playwright 后运行 `node tests/editor-smoke.cjs`，或用 `PLAYWRIGHT_MODULE` 指向已安装的 Playwright。测试截图保存在 `build/`。

应用内置 Marked 15.0.12、DOMPurify 3.5.1、Mermaid 12.4.1、KaTeX 0.19.4 和 Noto Serif SC，许可证位于 `app/src/main/assets/vendor`。Marked 的浏览器构建以 Chrome 74 为兼容目标，其中负索引数组取值使用等价的切片写法。
