const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

const root = path.resolve(__dirname, "../app/src/main/assets");
const output = path.resolve(__dirname, "../build");
const entry = "https://appassets.androidplatform.net/index.html";

async function setup(page) {
  await page.route("https://appassets.androidplatform.net/**", async route => {
    const asset = new URL(route.request().url()).pathname;
    await route.fulfill({path: path.join(root, asset)});
  });
  await page.goto(entry);
}

async function main() {
  await fs.mkdir(output, {recursive: true});
  const browser = await chromium.launch({channel: "chrome"});
  try {
    const page = await browser.newPage({viewport: {width: 1280, height: 800}, colorScheme: "light"});
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      if (message.type() === "error") errors.push(message.text());
    });
    await setup(page);
    const editor = page.locator("#source");
    const preview = page.locator("#render");

    await preview.getByRole("heading", {name: "把想法写成一页"}).waitFor();
    assert.equal(await preview.getByRole("table").count(), 1);
    const flowchart = preview.getByRole("img", {name: "Mermaid 图表"});
    await flowchart.waitFor();
    await flowchart.evaluate(image => image.decode());
    const originalSvg = decodeURIComponent((await flowchart.getAttribute("src")).split(",")[1]);
    assert.match(originalSvg, /记录灵感/);
    assert.match(originalSvg, /写下初稿/);
    const left = await page.locator(".editor").boundingBox();
    const right = await page.locator(".preview").boundingBox();
    const divider = page.getByRole("separator", {name: "调整分栏大小"});
    const handle = await divider.boundingBox();
    assert.equal(left.y, right.y);
    assert.equal(handle.x, left.x + left.width);
    assert.equal(right.x, handle.x + handle.width);
    assert.equal(await page.evaluate(async () => (await document.fonts.load('18px "Ink Serif"')).length), 1);
    await page.screenshot({path: path.join(output, "Mojian-preview.png")});

    const handleX = handle.x + handle.width / 2;
    const handleY = handle.y + handle.height / 2;
    await page.mouse.move(handleX, handleY);
    await page.mouse.down();
    await page.mouse.move(handleX + 170, handleY, {steps: 5});
    await page.mouse.up();
    assert.equal(await page.getByRole("dialog", {name: "分栏布局"}).isVisible(), false);
    const resized = await page.locator(".editor").boundingBox();
    const savedWidth = await divider.getAttribute("aria-valuenow");
    assert.ok(resized.width > left.width + 100);
    assert.ok(Number(savedWidth) > 50);

    await page.getByRole("button", {name: "外观", exact: true}).click();
    await page.getByText("夜晚", {exact: true}).click();
    await page.getByText("雾蓝", {exact: true}).click();
    await page.getByText("学术", {exact: true}).click();
    await page.getByRole("button", {name: "关闭外观设置"}).click();
    await flowchart.waitFor();
    await flowchart.evaluate(image => image.decode());
    assert.notEqual(decodeURIComponent((await flowchart.getAttribute("src")).split(",")[1]), originalSvg);
    assert.equal(await preview.locator("h1").evaluate(element => getComputedStyle(element).textAlign), "center");
    await page.screenshot({path: path.join(output, "Mojian-night-preview.png")});

    await editor.fill("# 平板笔记\n\n**粗体**和*斜体*，还有`代码`。\n\n- [x] 已完成\n- [ ] 复查\n\n<div>原始标记</div>");
    await preview.getByRole("heading", {name: "平板笔记"}).waitFor();
    assert.equal(await preview.locator("strong").textContent(), "粗体");
    assert.equal(await preview.locator("em").textContent(), "斜体");
    assert.equal(await preview.locator("code").textContent(), "代码");
    const checkedTask = preview.getByRole("checkbox", {checked: true});
    const uncheckedTask = preview.getByRole("checkbox", {checked: false});
    await checkedTask.waitFor();
    assert.equal(await checkedTask.evaluate(element => getComputedStyle(element).backgroundColor), "rgb(255, 255, 255)");
    assert.equal(await checkedTask.evaluate(element => getComputedStyle(element, "::after").borderBottomColor), "rgb(23, 29, 38)");
    assert.equal(await uncheckedTask.evaluate(element => getComputedStyle(element).backgroundColor), "rgba(0, 0, 0, 0)");
    await preview.locator(".task-list").screenshot({path: path.join(output, "Mojian-tasks-night.png")});
    assert.match(await preview.textContent(), /<div>原始标记<\/div>/);

    await page.getByRole("button", {name: "外观", exact: true}).click();
    await page.getByText("白天", {exact: true}).click();
    await page.getByRole("button", {name: "关闭外观设置"}).click();
    assert.equal(await checkedTask.evaluate(element => getComputedStyle(element).backgroundColor), "rgb(27, 39, 53)");
    assert.equal(await checkedTask.evaluate(element => getComputedStyle(element, "::after").borderBottomColor), "rgb(255, 255, 255)");
    assert.equal(await uncheckedTask.evaluate(element => getComputedStyle(element).backgroundColor), "rgba(0, 0, 0, 0)");
    await preview.locator(".task-list").screenshot({path: path.join(output, "Mojian-tasks-day.png")});

    await page.getByRole("button", {name: "外观", exact: true}).click();
    await page.getByText("夜晚", {exact: true}).click();
    await page.getByText("雾蓝", {exact: true}).click();
    await page.getByText("黑体", {exact: true}).click();
    await page.locator("#size").fill("23");
    assert.equal(await preview.evaluate(element => getComputedStyle(element).fontSize), "23px");
    await page.getByRole("button", {name: "关闭外观设置"}).click();
    await page.reload();
    await preview.getByRole("heading", {name: "平板笔记"}).waitFor();
    assert.equal(await page.locator("html").getAttribute("data-mode"), "dark");
    assert.equal(await page.locator("html").getAttribute("data-palette"), "sea");
    assert.equal(await page.locator("html").getAttribute("data-layout"), "academic");
    assert.equal(await page.locator("html").getAttribute("data-font"), "sans");
    assert.match(await editor.inputValue(), /平板笔记/);
    assert.equal(await divider.getAttribute("aria-valuenow"), savedWidth);
    await divider.focus();
    await page.keyboard.press("Home");
    assert.equal(await divider.getAttribute("aria-valuenow"), "25");
    await page.keyboard.press("End");
    assert.equal(await divider.getAttribute("aria-valuenow"), "75");
    for (let index = 0; index < 5; index++) await page.keyboard.press("ArrowLeft");
    assert.equal(await divider.getAttribute("aria-valuenow"), "50");

    await page.getByRole("button", {name: "预览", exact: true}).click();
    assert.equal(await editor.isVisible(), false);
    assert.equal(await divider.isVisible(), false);
    await page.getByRole("button", {name: "教程", exact: true}).click();
    await page.getByRole("button", {name: "插入表格示例"}).click();
    await preview.getByRole("cell", {name: "进行中"}).waitFor();
    assert.equal(await editor.isVisible(), true);

    await editor.fill("标记");
    await editor.evaluate(element => element.setSelectionRange(0, element.value.length));
    await page.getByRole("button", {name: "粗体", exact: true}).click();
    await preview.locator("strong").getByText("标记", {exact: true}).waitFor();
    assert.equal(await editor.inputValue(), "**标记**");

    await editor.fill("");
    await page.getByRole("button", {name: "插入表格或图表"}).click();
    await page.getByRole("button", {name: "Mermaid 时序图", exact: true}).click();
    const sequence = preview.getByRole("img", {name: "Mermaid 图表"});
    await sequence.waitFor();
    await sequence.evaluate(image => image.decode());
    assert.match(decodeURIComponent((await sequence.getAttribute("src")).split(",")[1]), /返回意见/);

    await page.locator("#file-input").setInputFiles({
      name: "练习.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("\uFEFF# 导入练习\r\n\r\n已读取。")
    });
    await preview.getByRole("heading", {name: "导入练习"}).waitFor();
    const downloaded = page.waitForEvent("download");
    await page.getByRole("button", {name: "导出 .md"}).click();
    const download = await downloaded;
    assert.equal(download.suggestedFilename(), "练习.md");
    assert.equal(await fs.readFile(await download.path(), "utf8"), "# 导入练习\n\n已读取。");

    const narrow = await browser.newPage({viewport: {width: 390, height: 720}, isMobile: true, hasTouch: true, colorScheme: "dark"});
    await setup(narrow);
    assert.equal(await narrow.locator("html").getAttribute("data-mode"), "dark");
    const top = await narrow.locator(".editor").boundingBox();
    const bottom = await narrow.locator(".preview").boundingBox();
    const mobileDivider = narrow.getByRole("separator");
    const touchHandle = await mobileDivider.boundingBox();
    assert.equal(top.x, bottom.x);
    assert.equal(bottom.y, top.y + top.height + touchHandle.height);
    await narrow.getByRole("img", {name: "Mermaid 图表"}).waitFor();
    await narrow.screenshot({path: path.join(output, "Mojian-phone.png")});
    const touch = await narrow.context().newCDPSession(narrow);
    const point = {x: touchHandle.x + touchHandle.width / 2, y: touchHandle.y + touchHandle.height / 2};
    await touch.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [point]});
    await touch.send("Input.dispatchTouchEvent", {type: "touchMove", touchPoints: [{...point, y: point.y + 75}]});
    await touch.send("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
    assert.ok((await narrow.locator(".editor").boundingBox()).height > top.height + 40);

    const splitLayout = narrow.getByRole("dialog", {name: "分栏布局"});
    assert.equal(await splitLayout.isVisible(), false);
    const currentHandle = await mobileDivider.boundingBox();
    const holdPoint = {x: currentHandle.x + currentHandle.width / 2, y: currentHandle.y + currentHandle.height / 2};
    await touch.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [holdPoint]});
    await splitLayout.waitFor();
    await touch.send("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
    await splitLayout.getByRole("button", {name: "对调编辑与预览"}).tap();
    assert.ok((await narrow.locator(".preview").boundingBox()).y < (await narrow.locator(".editor").boundingBox()).y);
    await splitLayout.getByText("左右", {exact: true}).tap();
    assert.ok((await narrow.locator(".preview").boundingBox()).x < (await narrow.locator(".editor").boundingBox()).x);
    await splitLayout.getByRole("button", {name: "关闭分栏布局"}).tap();

    const reversedHandle = await mobileDivider.boundingBox();
    const reversedStart = {x: reversedHandle.x + reversedHandle.width / 2, y: reversedHandle.y + reversedHandle.height / 2};
    const reversedValue = Number(await mobileDivider.getAttribute("aria-valuenow"));
    await touch.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [reversedStart]});
    await touch.send("Input.dispatchTouchEvent", {type: "touchMove", touchPoints: [{...reversedStart, x: reversedStart.x + 50}]});
    await touch.send("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
    assert.ok(Number(await mobileDivider.getAttribute("aria-valuenow")) < reversedValue);
    assert.equal(await splitLayout.isVisible(), false);
    await narrow.reload();
    assert.equal(await narrow.locator("#panes").getAttribute("data-split"), "side");
    assert.notEqual(await narrow.locator("#panes").getAttribute("data-reversed"), null);
    await narrow.locator("#source").tap();
    assert.equal(await narrow.evaluate(() => document.activeElement.id), "source");
    await narrow.locator("#source").fill("# 手机触摸测试");
    await narrow.getByRole("heading", {name: "手机触摸测试"}).waitFor();
    await narrow.getByRole("button", {name: "笔记", exact: true}).tap();
    await narrow.getByRole("dialog", {name: "我的笔记"}).waitFor();
    await narrow.getByRole("button", {name: "关闭笔记列表"}).tap();
    await narrow.locator("#appearance").tap();
    await narrow.getByRole("dialog", {name: "外观", exact: true}).waitFor();
    await narrow.getByRole("button", {name: "关闭外观设置"}).tap();

    await mobileDivider.focus();
    await narrow.keyboard.press("Enter");
    await splitLayout.getByText("上下", {exact: true}).click();
    await narrow.setViewportSize({width: 720, height: 390});
    assert.equal(await narrow.locator("#panes").getAttribute("data-split"), "stack");
    await splitLayout.getByText("自动", {exact: true}).click();
    assert.equal(await narrow.locator("#panes").getAttribute("data-split"), "side");
    await splitLayout.getByRole("button", {name: "关闭分栏布局"}).click();
    await narrow.setViewportSize({width: 390, height: 720});
    await narrow.locator('#panes[data-split="stack"]').waitFor();
    assert.equal(await narrow.locator("#panes").getAttribute("data-split"), "stack");

    const legacy = await browser.newPage();
    await legacy.addInitScript(() => {
      delete Array.prototype.at;
      delete String.prototype.at;
      delete window.structuredClone;
    });
    await setup(legacy);
    await legacy.getByRole("heading", {name: "把想法写成一页"}).waitFor();
    assert.equal(await legacy.locator("#render").getByRole("table").count(), 1);
    await legacy.locator(".diagram-error summary").click();
    assert.match(await legacy.locator(".diagram-error").textContent(), /当前 WebView 版本较旧/);
    await legacy.getByRole("button", {name: "笔记", exact: true}).click();
    await legacy.getByRole("button", {name: "新建", exact: true}).click();
    await legacy.getByRole("dialog", {name: "我的笔记"}).waitFor({state: "hidden"});
    await legacy.locator("#source").fill("# 兼容性测试");
    await legacy.getByRole("heading", {name: "兼容性测试"}).waitFor();
    await legacy.route("**/marked.umd.js", route => route.abort());
    await legacy.reload();
    await legacy.locator("#source").fill("渲染组件故障时也可编辑");
    await legacy.locator("#render pre").getByText("渲染组件故障时也可编辑").waitFor();
    await legacy.getByRole("button", {name: "笔记", exact: true}).click();
    await legacy.getByRole("dialog", {name: "我的笔记"}).waitFor();

    const native = await browser.newPage();
    await native.addInitScript(() => {
      window.bridgeCalls = [];
      window.MojianAndroid = {
        setChrome: (color, dark) => bridgeCalls.push(["chrome", color, dark]),
        openDocument: () => bridgeCalls.push(["open"]),
        exportDocument: (name, text) => bridgeCalls.push(["export", name, text])
      };
    });
    await setup(native);
    await native.getByRole("button", {name: "笔记", exact: true}).click();
    assert.deepEqual(await native.evaluate(() => bridgeCalls), [["chrome", "#f2f2f0", false]]);
    await native.getByRole("button", {name: "导入 .md", exact: true}).click();
    await native.evaluate(() => window.mojianOpen("平板.md", "# 原生文件选择"));
    await native.locator("#render").getByRole("heading", {name: "原生文件选择"}).waitFor();
    await native.getByRole("button", {name: "导出 .md"}).click();
    assert.deepEqual(await native.evaluate(() => bridgeCalls.slice(0, 3)), [
      ["chrome", "#f2f2f0", false], ["open"], ["export", "平板.md", "# 原生文件选择"]
    ]);
    await native.getByRole("button", {name: "教程", exact: true}).click();
    assert.equal(await native.evaluate(() => window.mojianBack()), true);
    assert.equal(await native.locator("#help-dialog").isVisible(), false);
    assert.deepEqual(errors, []);

    await editor.fill("```mermaid\nflowchart LR\n  A[未闭合\n```\n\n正文保留。");
    await preview.getByText("图表暂时无法渲染", {exact: false}).waitFor();
    assert.equal(await preview.getByText("正文保留。").count(), 1);

    const library = await browser.newPage({viewport: {width: 1280, height: 800}, colorScheme: "light"});
    await library.addInitScript(() => {
      if (!sessionStorage.getItem("seeded-legacy")) {
        localStorage.setItem("mojian.draft.v1", JSON.stringify({name: "读书摘录.md", text: "# 读书摘录\n\n只存在旧版的批注。"}));
        sessionStorage.setItem("seeded-legacy", "true");
      }
    });
    await setup(library);
    const libraryButton = library.getByRole("button", {name: "笔记", exact: true});
    const libraryEditor = library.locator("#source");
    const noteName = library.getByRole("textbox", {name: "笔记名", exact: true}).first();
    await library.getByRole("heading", {name: "读书摘录"}).waitFor();
    assert.equal(await noteName.inputValue(), "读书摘录");
    assert.equal(await library.evaluate(() => localStorage.getItem("mojian.draft.v1")), null);

    await library.getByRole("button", {name: "预览", exact: true}).click();
    await libraryButton.click();
    await library.getByRole("button", {name: "新建", exact: true}).click();
    await library.getByRole("dialog", {name: "我的笔记"}).waitFor({state: "hidden"});
    await libraryEditor.fill("# 旅行计划\n\n预订车票和旅馆。");
    await noteName.fill("旅行计划");
    await library.locator("#save-status").getByText("已保存到本机").waitFor();
    await libraryButton.click();
    await library.getByRole("button", {name: "新建", exact: true}).click();
    await library.getByRole("dialog", {name: "我的笔记"}).waitFor({state: "hidden"});
    await libraryEditor.fill("# 工作清单\n\n整理周会材料。");
    await noteName.fill("工作清单");
    await library.locator("#save-status").getByText("已保存到本机").waitFor();
    await library.getByRole("heading", {name: "工作清单"}).waitFor();

    const notePanel = library.getByRole("dialog", {name: "我的笔记"});
    await libraryButton.click();
    assert.equal(await notePanel.locator(".note-row").count(), 3);
    await notePanel.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)));
    await library.screenshot({path: path.join(output, "Mojian-notes-preview.png")});
    const query = library.getByRole("searchbox", {name: "搜索笔记"});
    await query.fill("旧版的批注");
    assert.equal(await notePanel.locator(".note-row").count(), 1);
    await notePanel.getByRole("button", {name: "打开 读书摘录"}).click();
    assert.match(await libraryEditor.inputValue(), /只存在旧版的批注/);

    await libraryButton.click();
    const trip = notePanel.locator(".note-row").filter({has: library.getByRole("button", {name: "打开 旅行计划"})});
    await trip.getByRole("button", {name: "重命名"}).click();
    const renamePanel = library.getByRole("dialog", {name: "重命名笔记"});
    await renamePanel.getByRole("textbox", {name: "笔记名"}).fill("周末旅行");
    await renamePanel.getByRole("button", {name: "保存名称"}).click();
    await notePanel.getByRole("button", {name: "打开 周末旅行"}).click();
    assert.match(await libraryEditor.inputValue(), /预订车票/);
    await library.reload();
    await library.getByRole("heading", {name: "旅行计划"}).waitFor();
    assert.equal(await noteName.inputValue(), "周末旅行");

    await libraryButton.click();
    const renamed = notePanel.locator(".note-row").filter({has: library.getByRole("button", {name: "打开 周末旅行"})});
    library.once("dialog", dialog => dialog.dismiss());
    await renamed.getByRole("button", {name: "删除"}).click();
    assert.equal(await renamed.count(), 1);
    library.once("dialog", dialog => dialog.accept());
    await renamed.getByRole("button", {name: "删除"}).click();
    await renamed.waitFor({state: "detached"});
    assert.equal(await notePanel.locator(".note-row").count(), 2);
    await library.reload();
    await libraryButton.click();
    assert.equal(await notePanel.locator(".note-row").count(), 2);
    assert.equal(await notePanel.getByRole("button", {name: "打开 周末旅行"}).count(), 0);

    // 1. 列表回车自动续行与退出
    await editor.fill("");
    await editor.click();
    await page.keyboard.type("1. 第一项");
    await page.keyboard.press("Enter");
    assert.equal(await editor.inputValue(), "1. 第一项\n2. ");
    await page.keyboard.type("第二项");
    await page.keyboard.press("Enter");
    assert.equal(await editor.inputValue(), "1. 第一项\n2. 第二项\n3. ");
    await page.keyboard.press("Enter");
    assert.equal(await editor.inputValue(), "1. 第一项\n2. 第二项\n");

    await editor.fill("- 无序");
    await editor.evaluate(el => el.setSelectionRange(el.value.length, el.value.length));
    await page.keyboard.press("Enter");
    assert.equal(await editor.inputValue(), "- 无序\n- ");
    await page.keyboard.press("Enter");
    assert.equal(await editor.inputValue(), "- 无序\n");

    await editor.fill("- [ ] 待办");
    await editor.evaluate(el => el.setSelectionRange(el.value.length, el.value.length));
    await page.keyboard.press("Enter");
    assert.equal(await editor.inputValue(), "- [ ] 待办\n- [ ] ");

    await editor.fill("- [] 简写任务");
    await editor.evaluate(el => el.setSelectionRange(el.value.length, el.value.length));
    await page.keyboard.press("Enter");
    assert.equal(await editor.inputValue(), "- [] 简写任务\n- [ ] ");

    await editor.fill("```js\n1. 代码注释");
    await editor.evaluate(el => el.setSelectionRange(el.value.length, el.value.length));
    await page.keyboard.press("Enter");
    assert.equal(await editor.inputValue(), "```js\n1. 代码注释\n");

    // 2. 目录导航与跳转（含折叠内标题）
    const spacer = "\n\n" + Array.from({length: 25}, (_, i) => "段落 " + (i + 1)).join("\n\n") + "\n\n";
    await editor.fill("# 第一章" + spacer + "## 第二章" + spacer + "<details>\n<summary>折叠章节</summary>\n\n### 第三章\n\n</details>\n\n## 第四章");
    await preview.getByRole("heading", {name: "第四章"}).waitFor();
    await page.getByRole("button", {name: "目录", exact: true}).click();
    const tocDialog = page.getByRole("dialog", {name: "文档目录"});
    await tocDialog.waitFor();
    assert.equal(await tocDialog.locator(".toc-item").count(), 4);
    await tocDialog.getByRole("button", {name: /第三章/}).click();
    assert.equal(await tocDialog.isVisible(), false);
    assert.equal(await preview.locator("details").evaluate(el => el.open), true);
    const caretPos = await editor.evaluate(el => el.selectionStart);
    assert.match((await editor.inputValue()).slice(caretPos), /^### 第三章/);

    // 3. 详细教程（折叠块、复杂流程图与时序图）
    await editor.fill("");
    await page.getByRole("button", {name: "教程", exact: true}).click();
    const helpDialog = page.getByRole("dialog", {name: "Markdown 教程"});
    await helpDialog.getByRole("tab", {name: "详细教程"}).click();
    await helpDialog.getByRole("button", {name: /插入折叠内容块/}).click();
    await preview.locator("details > summary", {hasText: "点击展开详细说明"}).waitFor();
    await editor.fill("");
    await page.getByRole("button", {name: "教程", exact: true}).click();
    await helpDialog.getByRole("button", {name: /插入复杂时序图/}).click();
    const complexSeq = preview.getByRole("img", {name: "Mermaid 图表"});
    await complexSeq.waitFor();
    await complexSeq.evaluate(img => img.decode());
    assert.match(decodeURIComponent((await complexSeq.getAttribute("src")).split(",")[1]), /交付终稿/);

    // 手机端目录底栏弹窗检查
    await narrow.getByRole("button", {name: "目录", exact: true}).tap();
    await narrow.getByRole("dialog", {name: "文档目录"}).waitFor();
    await narrow.getByRole("button", {name: "关闭文档目录"}).tap();

    await editor.fill([
      "## 三、选型参考与启动策略",
      "",
      "- **选型口诀**",
      "  - 求稳妥好上手 $\\rightarrow$ **选 1（治愈小店）**",
      "  - 求萌宠流量 $\\rightarrow$ **选 3（流浪猫侦探）**",
      "",
      "$$",
      "\\begin{aligned}",
      "a &= \\frac{b}{c} \\\\",
      "d &= \\sqrt{x_1}",
      "\\end{aligned}",
      "$$",
      "",
      "\\(x_1 + y_2\\) 和 \\[\\sum_{k=1}^{n} k\\]",
      "",
      "单价 $5，预算 $10。转义 \\$x\\$，行内代码 `$x$`。",
      "",
      "```text",
      "$$\\rightarrow$$",
      "```",
      "",
      "尚未写完 $x_1"
    ].join("\n"));
    await preview.getByRole("heading", {name: "三、选型参考与启动策略"}).waitFor();
    const annotations = preview.locator('math annotation[encoding="application/x-tex"]');
    assert.deepEqual(await annotations.allTextContents(), [
      "\\rightarrow", "\\rightarrow", "\\begin{aligned}\na &= \\frac{b}{c} \\\\\nd &= \\sqrt{x_1}\n\\end{aligned}",
      "x_1 + y_2", "\\sum_{k=1}^{n} k"
    ]);
    assert.equal(await preview.locator(".math-display .katex-display").count(), 2);
    assert.equal(await preview.locator("li .math-inline math mo").first().textContent(), "→");
    assert.equal(await preview.locator("li strong").last().textContent(), "选 3（流浪猫侦探）");
    assert.equal(await preview.locator("math mfrac").count(), 1);
    assert.match(await preview.locator("p").filter({hasText: "单价"}).textContent(), /单价 \$5，预算 \$10。转义 \$x\$/);
    assert.equal(await preview.locator("p code").textContent(), "$x$");
    assert.equal((await preview.locator("pre code").textContent()).trim(), "$$\\rightarrow$$");
    assert.match(await preview.locator("p").filter({hasText: "尚未写完"}).textContent(), /\$x_1$/);
    assert.equal(await page.evaluate(async () => (await document.fonts.load("16px KaTeX_Main", "→")).length), 1);
    assert.deepEqual(errors, []);

    console.log("通过：离线数学公式、美元符号与代码保留、笔记库、列表续写、目录与折叠、手机分栏、表格与 Mermaid、导入导出。");
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
