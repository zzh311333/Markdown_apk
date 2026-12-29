"use strict";

const source = document.querySelector("#source");
const preview = document.querySelector("#render");
const filename = document.querySelector("#filename");
const panes = document.querySelector("#panes");
const divider = document.querySelector("#divider");
const splitDialog = document.querySelector("#split-dialog");
const swapPanes = document.querySelector("#swap-panes");
const narrowLayout = window.matchMedia("(max-width: 560px)");
const saveStatus = document.querySelector("#save-status");
const notice = document.querySelector("#notice");
const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
const android = window.MojianAndroid;
const maxBytes = 2 * 1024 * 1024;
const draftKey = "mojian.draft.v1";
const appearanceKey = "mojian.appearance.v1";
const snippets = {
  table: "| 项目 | 状态 |\n| --- | --- |\n| 写作 | 进行中 |",
  flowchart: "```mermaid\nflowchart LR\n  A[记录灵感] --> B[写下初稿] --> C[整理成文]\n```",
  sequence: "```mermaid\nsequenceDiagram\n  作者->>编辑: 发送初稿\n  编辑-->>作者: 返回意见\n```",
  details: "<details>\n<summary>点击展开详情</summary>\n\n在这里写折叠内容，支持 **加粗**、列表或图表。\n\n</details>"
};
const sample = [
  "# 把想法写成一页",
  "",
  "在编辑区写下 Markdown，预览区会实时排版。",
  "用表格整理任务，用流程图梳理思路。",
  "",
  "## 本周计划",
  "",
  "| 事项 | 状态 |",
  "| --- | --- |",
  "| 收集写作素材 | 已完成 |",
  "| 写出第一版 | 进行中 |",
  "",
  "## 写作流程",
  "",
  snippets.flowchart,
  "",
  "> 不记得语法时，可以从「教程」插入示例。"
].join("\n");
const draft = readLocal(draftKey);
const savedAppearance = readLocal(appearanceKey);
const preferences = {
  mode: validChoice(savedAppearance.mode, ["system", "light", "dark"], "system"),
  palette: validChoice(savedAppearance.palette, ["ink", "pine", "sea", "clay"], "ink"),
  layout: validChoice(savedAppearance.layout, ["editorial", "modern", "academic"], "editorial"),
  font: validChoice(savedAppearance.font, ["serif", "sans", "mono"], "serif"),
  size: Number.isInteger(savedAppearance.size) && savedAppearance.size >= 14 && savedAppearance.size <= 25
    ? savedAppearance.size : 18,
  view: validChoice(savedAppearance.view, ["edit", "split", "preview"], "split"),
  splitLayout: validChoice(savedAppearance.splitLayout, ["auto", "side", "stack"], "auto"),
  reversedSplit: savedAppearance.reversedSplit === true,
  splitWidth: validSplit(savedAppearance.splitWidth),
  splitHeight: validSplit(savedAppearance.splitHeight)
};

function escapeHtmlText(value) {
  const text = document.createElement("span");
  text.textContent = value;
  return text.innerHTML;
}

const parser = window.marked && typeof window.marked.Marked === "function" ? new window.marked.Marked({gfm: true}) : null;
if (parser) parser.use({
  extensions: typeof mathExtensions === "undefined" ? [] : mathExtensions,
  renderer: {
    html(token) {
      let result = "";
      let last = 0;
      const tagPattern = /<(\/?)(details|summary)(\s+open)?\s*>/gi;
      let match;
      while ((match = tagPattern.exec(token.text)) !== null) {
        result += escapeHtmlText(token.text.slice(last, match.index));
        const close = match[1] === "/";
        const name = match[2].toLowerCase();
        const isOpen = !close && name === "details" && Boolean(match[3]);
        result += "<" + (close ? "/" : "") + name + (isOpen ? " open" : "") + ">";
        last = match.index + match[0].length;
      }
      return result + escapeHtmlText(token.text.slice(last));
    }
  }
});
const sanitizeOptions = {
  ALLOWED_TAGS: [
    "a", "blockquote", "br", "code", "del", "details", "em", "h1", "h2", "h3", "h4", "h5", "h6",
    "hr", "img", "input", "li", "ol", "p", "pre", "span", "strong", "summary", "table", "tbody", "td", "th",
    "thead", "tr", "ul"
  ],
  ALLOWED_ATTR: ["align", "alt", "checked", "class", "disabled", "href", "open", "src", "start", "title", "type"],
  ALLOW_DATA_ATTR: false,
  RETURN_DOM_FRAGMENT: true
};

let renderTimer;
let noticeTimer;
let splitDrag;
const noteLibrary = createNoteLibrary({
  onSelect: showNote,
  onCreate: () => {
    if (preferences.view === "preview") changeAppearance("view", "split");
    source.focus();
  },
  onRename: name => { filename.value = name; },
  onStatus: setSaveStatus,
  notify: message
});

function readLocal(key) {
  try {
    return JSON.parse(localStorage.getItem(key)) || {};
  } catch {
    return {};
  }
}

function writeLocal(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function validChoice(value, options, fallback) {
  return options.includes(value) ? value : fallback;
}

function setSaveStatus(status, error = false) {
  saveStatus.toggleAttribute("data-error", error);
  saveStatus.lastElementChild.textContent = status;
}

function saveCurrentNote() {
  noteLibrary.save(filename.value, source.value);
}

function showNote(note, editable = true) {
  clearTimeout(renderTimer);
  source.disabled = !note;
  source.readOnly = !editable;
  filename.disabled = !note || !editable;
  source.placeholder = note ? "在这里写下你的想法…" : "从「笔记」新建一篇…";
  source.value = note ? note.text : "";
  source.setSelectionRange(0, 0);
  source.scrollTop = 0;
  filename.value = note ? note.name : "";
  document.querySelector("#export-file").disabled = !note;
  document.querySelector("#open-toc").disabled = !note;
  for (const button of document.querySelectorAll("#insert-block, [data-format]")) {
    button.disabled = !note || !editable;
  }
  preview.parentElement.scrollTop = 0;
  render();
}

function message(text) {
  if (document.querySelector("#notes-dialog").open) {
    const feedback = document.querySelector("#notes-feedback");
    feedback.textContent = text;
    feedback.hidden = false;
    return;
  }
  clearTimeout(noticeTimer);
  notice.textContent = text;
  notice.hidden = false;
  noticeTimer = setTimeout(() => { notice.hidden = true; }, 3200);
}

function render() {
  const text = source.value;
  const scrollArea = preview.parentElement;
  const scrollTop = scrollArea.scrollTop;
  if (text.trim()) {
    try {
      if (!parser || !window.DOMPurify) throw new Error("Preview initialization failed");
      const fragment = window.DOMPurify.sanitize(parser.parse(text), sanitizeOptions);
      if (typeof renderMath === "function") renderMath(fragment);
      for (const checkbox of fragment.querySelectorAll('li > input[type="checkbox"]')) {
        const item = checkbox.parentElement;
        item.classList.add("task-list-item");
        if (item.parentElement.tagName === "UL") item.parentElement.classList.add("task-list");
      }
      for (const table of fragment.querySelectorAll("table")) {
        const scroll = document.createElement("div");
        scroll.className = "table-scroll";
        table.before(scroll);
        scroll.append(table);
      }
      for (const image of fragment.querySelectorAll("img")) {
        if (!/^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(image.getAttribute("src") || "")) {
          const label = document.createElement("span");
          label.className = "empty";
          label.textContent = "［图片 · " + (image.alt || "离线预览") + "］";
          image.replaceWith(label);
        }
      }
      preview.textContent = "";
      preview.append(fragment);
    } catch {
      const hint = document.createElement("p");
      const rawText = document.createElement("pre");
      hint.className = "empty";
      hint.textContent = "暂时无法预览这段 Markdown，仍可继续编辑。";
      rawText.textContent = text;
      preview.textContent = "";
      preview.append(hint, rawText);
    }
  } else {
    const hint = document.createElement("p");
    hint.className = "empty";
    hint.textContent = "文档内容会在这里显示。";
    preview.textContent = "";
    preview.append(hint);
  }

  if (typeof renderMermaidBlocks === "function") renderMermaidBlocks(preview);
  scrollArea.scrollTop = scrollTop;
  const count = Array.from(text.replace(/\s/g, "")).length.toLocaleString("zh-CN");
  const lines = text ? text.split("\n").length.toLocaleString("zh-CN") : "0";
  document.querySelector("#counts").textContent = count + " 字符  ·  " + lines + " 行";
}

function updatePreview() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(render, source.value.length > 30000 ? 180 : 65);
}

function applyAppearance() {
  const root = document.documentElement;
  const dark = preferences.mode === "dark" || (preferences.mode === "system" && systemDark.matches);
  const mode = dark ? "dark" : "light";
  const recolor = root.dataset.mode && (root.dataset.mode !== mode || root.dataset.palette !== preferences.palette);
  root.dataset.mode = mode;
  root.dataset.palette = preferences.palette;
  root.dataset.layout = preferences.layout;
  root.dataset.font = preferences.font;
  root.style.setProperty("--reading-size", preferences.size + "px");
  panes.dataset.view = preferences.view;
  showDivider();
  for (const button of document.querySelectorAll("button[data-view]")) {
    button.setAttribute("aria-pressed", String(button.dataset.view === preferences.view));
  }
  for (const input of document.querySelectorAll(".choices input")) {
    input.checked = preferences[input.name] === input.value;
  }
  swapPanes.setAttribute("aria-pressed", String(preferences.reversedSplit));
  document.querySelector("#size").value = preferences.size;
  document.querySelector("#size-value").textContent = preferences.size + " px";

  if (android && typeof android.setChrome === "function") {
    const background = getComputedStyle(root).getPropertyValue("--chrome").trim();
    try {
      android.setChrome(background, dark);
    } catch {
      console.warn("Mojian: Android system bar styling is unavailable");
    }
  }
  if (recolor) render();
}

function changeAppearance(key, value) {
  preferences[key] = value;
  applyAppearance();
  saveAppearance();
}

function saveAppearance() {
  if (!writeLocal(appearanceKey, preferences)) message("无法保存外观设置");
}

function validSplit(value) {
  return Number.isFinite(value) ? Math.min(75, Math.max(25, Math.round(value))) : 50;
}

function isStacked() {
  return preferences.splitLayout === "stack" || (preferences.splitLayout === "auto" && narrowLayout.matches);
}

function showDivider() {
  const stacked = isStacked();
  const value = stacked ? preferences.splitHeight : preferences.splitWidth;
  panes.dataset.split = stacked ? "stack" : "side";
  panes.toggleAttribute("data-reversed", preferences.reversedSplit);
  panes.style.setProperty("--split", (preferences.reversedSplit ? 100 - value : value) + "%");
  divider.setAttribute("aria-orientation", stacked ? "horizontal" : "vertical");
  divider.setAttribute("aria-valuenow", value);
  divider.setAttribute("aria-valuetext", "编辑区 " + value + "%");
}

function openSplitLayout() {
  if (!splitDialog.open) splitDialog.showModal();
}

function stopSplitDrag() {
  if (!splitDrag) return;
  const drag = splitDrag;
  splitDrag = null;
  clearTimeout(drag.hold);
  divider.removeAttribute("data-dragging");
  if (drag.moving) saveAppearance();
}

divider.addEventListener("pointerdown", event => {
  if (splitDrag || !event.isPrimary || event.button !== 0) return;
  event.preventDefault();
  const stacked = isStacked();
  const bounds = panes.getBoundingClientRect();
  const key = stacked ? "splitHeight" : "splitWidth";
  const pointerId = event.pointerId;
  splitDrag = {
    id: pointerId, key, ratio: preferences[key],
    x: event.clientX, y: event.clientY,
    length: stacked ? bounds.height : bounds.width,
    stacked, moving: false,
    hold: setTimeout(() => {
      stopSplitDrag();
      if (divider.hasPointerCapture(pointerId)) divider.releasePointerCapture(pointerId);
      openSplitLayout();
    }, 500)
  };
  divider.setPointerCapture(pointerId);
});

divider.addEventListener("pointermove", event => {
  if (!splitDrag || event.pointerId !== splitDrag.id) return;
  const x = event.clientX - splitDrag.x;
  const y = event.clientY - splitDrag.y;
  if (!splitDrag.moving) {
    if (Math.hypot(x, y) < 8) return;
    clearTimeout(splitDrag.hold);
    splitDrag.moving = true;
    divider.setAttribute("data-dragging", "");
  }
  const distance = splitDrag.stacked ? y : x;
  const delta = (preferences.reversedSplit ? -distance : distance) * 100 / splitDrag.length;
  preferences[splitDrag.key] = validSplit(splitDrag.ratio + delta);
  showDivider();
});

for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
  divider.addEventListener(name, event => {
    if (splitDrag && splitDrag.id === event.pointerId) stopSplitDrag();
  });
}

divider.addEventListener("contextmenu", event => {
  event.preventDefault();
  if (event.button === 2) openSplitLayout();
});

divider.addEventListener("keydown", event => {
  if (event.key === "Enter" || event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
    event.preventDefault();
    openSplitLayout();
    return;
  }
  const stacked = isStacked();
  const key = stacked ? "splitHeight" : "splitWidth";
  const back = stacked ? "ArrowUp" : "ArrowLeft";
  const forward = stacked ? "ArrowDown" : "ArrowRight";
  const step = (event.shiftKey ? 10 : 5) * (preferences.reversedSplit ? -1 : 1);
  let value = preferences[key];
  if (event.key === back) value -= step;
  else if (event.key === forward) value += step;
  else if (event.key === "Home") value = preferences.reversedSplit ? 75 : 25;
  else if (event.key === "End") value = preferences.reversedSplit ? 25 : 75;
  else return;
  event.preventDefault();
  preferences[key] = validSplit(value);
  showDivider();
  saveAppearance();
});

swapPanes.addEventListener("click", () => changeAppearance("reversedSplit", !preferences.reversedSplit));
if (narrowLayout.addEventListener) narrowLayout.addEventListener("change", showDivider);
else narrowLayout.addListener(showDivider);

let tallest = {width: 0, height: 0};
function trackKeyboard() {
  const width = window.innerWidth, height = window.innerHeight;
  if (width !== tallest.width || height > tallest.height) tallest = {width, height};
  document.documentElement.toggleAttribute("data-keyboard", narrowLayout.matches && height < tallest.height - 150);
}
window.addEventListener("resize", () => {
  trackKeyboard();
  showDivider();
});
trackKeyboard();

function replaceSelection(start, end, text, selectionStart, selectionEnd) {
  source.focus();
  source.setSelectionRange(start, end);
  if (!document.execCommand("insertText", false, text)) {
    source.setRangeText(text, start, end);
    source.dispatchEvent(new Event("input"));
  }
  source.setSelectionRange(selectionStart, selectionEnd);
}

function insertFormat(format) {
  const start = source.selectionStart;
  const end = source.selectionEnd;
  const selected = source.value.slice(start, end);
  const inline = {bold: ["**", "粗体"], italic: ["*", "斜体"], code: ["`", "代码"]};
  if (inline[format]) {
    const [mark, example] = inline[format];
    const inner = selected || example;
    replaceSelection(start, end, mark + inner + mark, start + mark.length, start + mark.length + inner.length);
    return;
  }

  const blocks = {heading: ["## ", "标题"], quote: ["> ", "引用内容"], task: ["- [ ] ", "待办事项"]};
  const [mark, example] = blocks[format];
  const lineStart = start === 0 ? 0 : source.value.lastIndexOf("\n", start - 1) + 1;
  const lines = source.value.slice(lineStart, end);
  const formatted = (lines || example).split("\n").map(line => mark + line).join("\n");
  const selectFrom = lines ? lineStart : lineStart + mark.length;
  replaceSelection(lineStart, end, formatted, selectFrom, lineStart + formatted.length);
}

const examples = [
  ["标题", "# 一级标题\n## 二级标题"],
  ["强调", "**粗体**、*斜体*、~~删除线~~"],
  ["引用", "> 这是一段引用。"],
  ["列表", "- 第一项\n- 第二项"],
  ["任务", "- [ ] 待办事项\n- [x] 已完成"],
  ["折叠块", snippets.details],
  ["数学公式", "$\\rightarrow$\n\n$$\n\\frac{a}{b}\n$$"],
  ["链接", "[Markdown 指南](https://commonmark.org/help/)"],
  ["代码", "```javascript\nconsole.log('你好');\n```"],
  ["表格", snippets.table],
  ["Mermaid 流程图", snippets.flowchart],
  ["Mermaid 时序图", snippets.sequence]
];

const detailedExamples = [
  {
    title: "折叠内容块（details / summary）",
    summary: "用 <details> 和 <summary> 制作可收起/展开的内容。加上 open 属性可默认展开；在 </summary> 后空一行，内部即可正常写列表、表格和图表。",
    snippet: "<details>\n<summary>点击展开详细说明</summary>\n\n这里支持完整 Markdown 排版：\n- 支持 **加粗**、*斜体* 与 `行内代码`\n- 支持任务清单与表格\n\n</details>\n\n<details open>\n<summary>默认展开的提示</summary>\n\n重要内容可以直接展开显示，点击标题仍可收起。\n\n</details>"
  },
  {
    title: "复杂流程图（子图、判断分支与连线样式）",
    summary: "使用 flowchart TD/LR 绘制流程图。([]) 为起止胶囊、{} 为判断菱形、[()] 为数据库；-. 文字 .-> 为虚线，==> 为粗线，subgraph 可把相关节点放进分组。",
    snippet: "```mermaid\nflowchart TD\n  A([开始写作]) --> B{已有大纲?}\n  B -- 是 --> C[直接起草]\n  B -- 否 --> D[(灵感库)]\n  D -. 参考 .-> C\n  subgraph 精修阶段\n    direction LR\n    C --> E[事实核查] ==> F[排版发布]\n  end\n```"
  },
  {
    title: "复杂时序图（循环、条件分支、激活与批注）",
    summary: "autonumber 自动编号，participant ... as ... 设别名；+/- 控制生命线激活；loop 表示循环，alt/else 表示条件分支，Note 可在角色旁加批注。",
    snippet: "```mermaid\nsequenceDiagram\n  autonumber\n  participant U as 作者\n  participant E as 编辑\n  participant S as 排版\n  U->>+E: 提交初稿\n  loop 审校轮次\n    E-->>U: 返回批注\n    U->>E: 提交修订版\n  end\n  alt 审核通过\n    E->>+S: 交付终稿\n    Note right of S: 自动生成目录与图表\n    S-->>-U: 发布成文\n  else 需大改\n    E-->>-U: 退回重写\n  end\n```"
  },
  {
    title: "Mermaid 状态图（stateDiagram-v2）",
    summary: "适合记录文档状态流转、任务生命周期或审批流程。[*] 表示起点或终点。",
    snippet: "```mermaid\nstateDiagram-v2\n  [*] --> 草稿\n  草稿 --> 审校中: 提交\n  审校中 --> 草稿: 退回修改\n  审校中 --> 已发布: 通过\n  已发布 --> [*]\n```"
  },
  {
    title: "Mermaid 甘特图与饼图（gantt / pie）",
    summary: "用 gantt 规划写作或项目排期（支持 after 依赖），或用 pie showData 展示比例数据。",
    snippet: "```mermaid\ngantt\n  title 写作排期\n  dateFormat YYYY-MM-DD\n  section 筹备\n  选题调研 :a1, 2026-12-01, 3d\n  列出大纲 :after a1, 2d\n  section 成文\n  撰写正文 :2026-12-06, 5d\n```"
  },
  {
    title: "列表自动续行与多级嵌套",
    summary: "在编辑区输入 1. 、- 或 - [ ] 后按回车，会自动续写下一项（编号自动递增）；在空白列表项再按一次回车即可退出列表。行首缩进 2 空格可嵌套子列表。",
    snippet: "1. 第一阶段：规划\n   - [x] 确定主题\n   - [ ] 整理提纲\n     1. 引言\n     2. 正文\n2. 第二阶段：撰写"
  },
  {
    title: "表格对齐与目录导航技巧",
    summary: "分割行用 :--- 左对齐、:---: 居中、---: 右对齐。使用 # 到 ###### 写各级标题后，点击顶部「目录」即可查看大纲并快速跳转到对应章节。",
    snippet: "| 栏目 | 进度 | 优先级 |\n| :--- | :---: | ---: |\n| 正文初稿 | 80% | 高 |\n| 配图核对 | 40% | 中 |"
  }
];

function insertSnippet(snippet) {
  if (source.disabled || source.readOnly) {
    message("请先打开或新建一篇笔记");
    return;
  }
  if (preferences.view === "preview") changeAppearance("view", "split");
  const start = source.selectionStart;
  const end = source.selectionEnd;
  const before = start > 0 && !source.value.slice(0, start).endsWith("\n\n")
    ? (source.value[start - 1] === "\n" ? "\n" : "\n\n") : "";
  const after = end < source.value.length ? "\n\n" : "\n";
  const caret = start + before.length + snippet.length;
  replaceSelection(start, end, before + snippet + after, caret, caret);
}

const help = document.querySelector("#help-dialog");
const guideQuickTab = document.querySelector("#guide-tab-quick");
const guideDetailTab = document.querySelector("#guide-tab-detail");
const guideQuickPanel = document.querySelector("#guide-quick");
const guideDetailPanel = document.querySelector("#guide-detail");

function switchGuideTab(detail) {
  guideQuickTab.setAttribute("aria-selected", String(!detail));
  guideDetailTab.setAttribute("aria-selected", String(detail));
  guideQuickPanel.hidden = detail;
  guideDetailPanel.hidden = !detail;
  document.querySelector(".guide").scrollTop = 0;
}
guideQuickTab.addEventListener("click", () => switchGuideTab(false));
guideDetailTab.addEventListener("click", () => switchGuideTab(true));

for (const [title, snippet] of examples) {
  const row = document.createElement("div");
  row.className = "guide-example";
  const label = document.createElement("strong");
  label.textContent = title;
  const code = document.createElement("code");
  code.textContent = snippet;
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "插入示例";
  button.setAttribute("aria-label", "插入" + title + "示例");
  button.addEventListener("click", () => {
    help.close();
    insertSnippet(snippet);
  });
  row.append(label, code, button);
  document.querySelector("#guide-rows").append(row);
}

for (const item of detailedExamples) {
  const card = document.createElement("article");
  card.className = "guide-card";
  const head = document.createElement("div");
  head.className = "guide-card-head";
  const heading = document.createElement("h3");
  heading.textContent = item.title;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "guide-insert";
  button.textContent = "插入示例";
  button.setAttribute("aria-label", "插入" + item.title + "示例");
  button.addEventListener("click", () => {
    help.close();
    insertSnippet(item.snippet);
  });
  head.append(heading, button);
  const desc = document.createElement("p");
  desc.textContent = item.summary;
  const pre = document.createElement("pre");
  pre.textContent = item.snippet;
  card.append(head, desc, pre);
  document.querySelector("#guide-sections").append(card);
}

const tocDialog = document.querySelector("#toc-dialog");
const tocList = document.querySelector("#toc-list");
let tocFlashTimer;

function inFencedCode(value, limit) {
  let fence = null;
  for (const line of value.slice(0, limit).split("\n")) {
    const match = line.match(/^[ \t]{0,3}(`{3,}|~{3,})/);
    if (!match) continue;
    if (!fence) fence = match[1][0];
    else if (line.trim().startsWith(fence.repeat(3))) fence = null;
  }
  return Boolean(fence);
}

function continueList() {
  const value = source.value;
  const start = source.selectionStart;
  const end = source.selectionEnd;
  const lineStart = start === 0 ? 0 : value.lastIndexOf("\n", start - 1) + 1;
  if (inFencedCode(value, lineStart)) return false;

  const lineEndIndex = value.indexOf("\n", end);
  const lineEnd = lineEndIndex === -1 ? value.length : lineEndIndex;
  const before = value.slice(lineStart, start);
  const after = value.slice(end, lineEnd);

  let match = before.match(/^([ \t]*)([-*+])[ \t]+\[(?: |x|X)?\](?:[ \t]+(.*))?$/);
  let nextPrefix = null;
  let empty = false;
  if (match) {
    empty = (match[3] || "") === "" && after === "";
    nextPrefix = match[1] + match[2] + " [ ] ";
  } else if ((match = before.match(/^([ \t]*)(\d+)([.)])[ \t]+(.*)$/))) {
    empty = match[4] === "" && after === "";
    nextPrefix = match[1] + (Number(match[2]) + 1) + match[3] + " ";
  } else if ((match = before.match(/^([ \t]*)([-*+])[ \t]+(.*)$/))) {
    empty = match[3] === "" && after === "";
    nextPrefix = match[1] + match[2] + " ";
  }
  if (!nextPrefix) return false;

  if (empty) {
    replaceSelection(lineStart, end, "", lineStart, lineStart);
    return true;
  }
  const insertion = "\n" + nextPrefix;
  const caret = start + insertion.length;
  replaceSelection(start, end, insertion, caret, caret);
  return true;
}

function continueListOnEnter(event) {
  if (event.key !== "Enter" || event.isComposing || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
  if (source.disabled || source.readOnly) return;
  if (continueList()) event.preventDefault();
}

function extractHeadings(text) {
  if (!parser || !text.trim()) return [];
  const tokens = parser.lexer(text);
  const headings = [];
  let cursor = 0;
  function walk(list) {
    for (const token of list) {
      if (!token) continue;
      if (token.type === "heading") {
        const index = text.indexOf(token.raw, cursor);
        const offset = index >= 0 ? index : cursor;
        if (index >= 0) cursor = index + token.raw.length;
        headings.push({depth: token.depth, text: token.text, offset});
      } else if (token.tokens) {
        walk(token.tokens);
      } else if (token.items) {
        for (const item of token.items) {
          if (item.tokens) walk(item.tokens);
        }
      } else if (token.raw) {
        const index = text.indexOf(token.raw, cursor);
        if (index >= 0) cursor = index + token.raw.length;
      }
    }
  }
  walk(tokens);
  return headings;
}

function scrollTextareaToOffset(textarea, offset) {
  const style = getComputedStyle(textarea);
  const mirror = document.createElement("div");
  mirror.style.position = "absolute";
  mirror.style.visibility = "hidden";
  mirror.style.pointerEvents = "none";
  mirror.style.top = "0";
  mirror.style.left = "-9999px";
  mirror.style.width = textarea.clientWidth + "px";
  mirror.style.boxSizing = "border-box";
  mirror.style.font = style.font;
  mirror.style.letterSpacing = style.letterSpacing;
  mirror.style.padding = style.padding;
  mirror.style.whiteSpace = "pre-wrap";
  mirror.style.overflowWrap = "break-word";
  mirror.style.wordBreak = style.wordBreak;
  mirror.textContent = textarea.value.slice(0, offset);
  const marker = document.createElement("span");
  marker.textContent = "\u200b";
  mirror.append(marker);
  document.body.append(mirror);
  const targetTop = Math.max(0, marker.offsetTop - parseFloat(style.paddingTop));
  mirror.remove();
  textarea.scrollTo({top: targetTop, behavior: "smooth"});
}

function openToc() {
  if (source.disabled) return;
  clearTimeout(renderTimer);
  render();
  const headings = extractHeadings(source.value);
  const rendered = [...preview.querySelectorAll("h1, h2, h3, h4, h5, h6")];
  const entries = headings.length
    ? headings.map((item, index) => ({
      depth: item.depth,
      title: rendered[index] ? rendered[index].textContent.trim() : item.text,
      offset: item.offset,
      element: rendered[index] || null
    }))
    : rendered.map(element => ({
      depth: Number(element.tagName[1]) || 1,
      title: element.textContent.trim(),
      offset: null,
      element
    }));

  tocList.textContent = "";
  if (!entries.length) {
    const empty = document.createElement("p");
    empty.className = "toc-empty";
    empty.textContent = "当前笔记还没有标题。使用 # 标题、## 二级标题 添加后，即可在这里快速跳转。";
    tocList.append(empty);
    tocDialog.showModal();
    return;
  }

  let activeIndex = 0;
  if (preferences.view === "edit") {
    const caret = source.selectionStart;
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].offset !== null && entries[i].offset <= caret) activeIndex = i;
    }
  } else {
    const topEdge = preview.parentElement.getBoundingClientRect().top + 56;
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].element && entries[i].element.getBoundingClientRect().top <= topEdge) activeIndex = i;
    }
  }

  entries.forEach((entry, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "toc-item";
    button.dataset.level = String(entry.depth);
    if (index === activeIndex) button.setAttribute("aria-current", "true");
    const badge = document.createElement("span");
    badge.className = "toc-badge";
    badge.textContent = "H" + entry.depth;
    const label = document.createElement("span");
    label.textContent = entry.title || "无标题";
    button.append(badge, label);
    button.addEventListener("click", () => {
      tocDialog.close();
      if (preferences.view !== "edit" && entry.element) {
        let ancestor = entry.element.parentElement;
        while (ancestor && ancestor !== preview) {
          if (ancestor.tagName === "DETAILS") ancestor.open = true;
          ancestor = ancestor.parentElement;
        }
        const scrollArea = preview.parentElement;
        const delta = entry.element.getBoundingClientRect().top - scrollArea.getBoundingClientRect().top;
        scrollArea.scrollTo({top: Math.max(0, scrollArea.scrollTop + delta - 16), behavior: "smooth"});
        for (const old of preview.querySelectorAll("[data-toc-active]")) old.removeAttribute("data-toc-active");
        entry.element.setAttribute("data-toc-active", "");
        clearTimeout(tocFlashTimer);
        tocFlashTimer = setTimeout(() => entry.element.removeAttribute("data-toc-active"), 1200);
      }
      if (preferences.view !== "preview" && entry.offset !== null) {
        scrollTextareaToOffset(source, entry.offset);
        source.setSelectionRange(entry.offset, entry.offset);
        if (preferences.view === "edit") source.focus();
      }
    });
    tocList.append(button);
  });
  tocDialog.showModal();
}

function documentName(name) {
  const safe = name.trim().replace(/[\x00-\x1f<>:"/\\|?*]/g, "_") || "手记";
  return /\.md$/i.test(safe) ? safe : safe + ".md";
}

function importDocument(name, text) {
  if (text.includes("\0")) {
    message("这不是可读取的 Markdown 文件");
    return;
  }
  return noteLibrary.create(name, text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"));
}

function exportDocument() {
  const name = documentName(filename.value);
  if (android) {
    android.exportDocument(name, source.value);
    return;
  }
  const url = URL.createObjectURL(new Blob([source.value], {type: "text/markdown;charset=utf-8"}));
  const link = document.createElement("a");
  link.download = name;
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

const fileInput = document.querySelector("#file-input");
document.querySelector("#import-file").addEventListener("click", () => {
  if (android) android.openDocument();
  else fileInput.click();
});
fileInput.addEventListener("change", async () => {
  const file = fileInput.files[0];
  fileInput.value = "";
  if (!file) return;
  if (file.size > maxBytes) {
    message("文件超过 2 MB，无法打开");
    return;
  }
  try {
    const decoder = new TextDecoder("utf-8", {fatal: true});
    importDocument(file.name, decoder.decode(await file.arrayBuffer()));
  } catch {
    message("无法读取文件，请确认它是 UTF-8 文本");
  }
});

preview.addEventListener("click", event => {
  const link = event.target.closest("a[href]");
  if (!link) return;
  event.preventDefault();
  const url = link.getAttribute("href");
  if (!/^(https?:\/\/|mailto:)/i.test(url)) return;
  if (android) android.openLink(url);
  else window.open(url, "_blank", "noopener,noreferrer");
});
document.querySelector("#export-file").addEventListener("click", exportDocument);
document.querySelector("#open-toc").addEventListener("click", openToc);
document.querySelector("#appearance").addEventListener("click", () => document.querySelector("#appearance-dialog").showModal());
document.querySelector("#help").addEventListener("click", () => help.showModal());
const insertDialog = document.querySelector("#insert-dialog");
document.querySelector("#insert-block").addEventListener("click", () => insertDialog.showModal());
for (const button of insertDialog.querySelectorAll("[data-snippet]")) {
  button.addEventListener("click", () => {
    insertDialog.close();
    insertSnippet(snippets[button.dataset.snippet]);
  });
}
for (const button of document.querySelectorAll("button[data-view]")) {
  button.addEventListener("click", () => changeAppearance("view", button.dataset.view));
}
for (const button of document.querySelectorAll("[data-format]")) {
  button.addEventListener("mousedown", event => event.preventDefault());
  button.addEventListener("click", () => insertFormat(button.dataset.format));
}
for (const input of document.querySelectorAll(".choices input")) {
  input.addEventListener("change", () => changeAppearance(input.name, input.value));
}
document.querySelector("#size").addEventListener("input", event => changeAppearance("size", event.target.valueAsNumber));
if (systemDark.addEventListener) systemDark.addEventListener("change", applyAppearance);
else systemDark.addListener(applyAppearance);
source.addEventListener("keydown", continueListOnEnter);
source.addEventListener("beforeinput", event => {
  if ((event.inputType === "insertLineBreak" || event.inputType === "insertParagraph")
      && !event.isComposing && !source.disabled && !source.readOnly && continueList()) {
    event.preventDefault();
  }
});
source.addEventListener("input", event => {
  saveCurrentNote();
  if (!event.isComposing) updatePreview();
});
source.addEventListener("compositionend", updatePreview);
filename.addEventListener("input", saveCurrentNote);
filename.addEventListener("blur", () => {
  if (filename.disabled) return;
  filename.value = noteTitle(filename.value);
  saveCurrentNote();
});
filename.addEventListener("keydown", event => {
  if (event.key === "Enter") filename.blur();
});

for (const dialog of document.querySelectorAll("dialog")) {
  dialog.addEventListener("click", event => {
    if (event.target === dialog) dialog.close();
  });
}

window.mojianOpen = importDocument;
window.mojianNotice = message;
window.mojianBack = () => {
  const dialogs = document.querySelectorAll("dialog[open]");
  const dialog = dialogs[dialogs.length - 1];
  if (!dialog) return false;
  dialog.close();
  return true;
};

applyAppearance();
noteLibrary.start({
  name: noteTitle(typeof draft.name === "string" ? draft.name : "第一篇手记"),
  text: typeof draft.text === "string" ? draft.text : sample
}, draftKey);
