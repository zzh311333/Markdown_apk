"use strict";

let mermaidLoader;
let diagramJobs = Promise.resolve();
let diagramId = 0;
let recentDiagrams = new Map();

function loadMermaid() {
  if (typeof window.structuredClone !== "function") {
    return Promise.reject(new Error("当前 WebView 版本较旧，更新 Android System WebView 后可预览 Mermaid 图表。"));
  }
  if (!mermaidLoader) {
    mermaidLoader = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "vendor/mermaid.min.js";
      script.onload = () => resolve(window.mermaid);
      script.onerror = () => {
        mermaidLoader = null;
        script.remove();
        reject(new Error("无法加载 Mermaid 组件"));
      };
      document.head.append(script);
    });
  }
  return mermaidLoader;
}

function diagramImage(svg) {
  // Display the SVG as an image, without inserting its markup into the editor DOM.
  const fragment = DOMPurify.sanitize(svg, {
    USE_PROFILES: {svg: true, svgFilters: true},
    FORBID_TAGS: ["foreignObject"],
    ADD_TAGS: ["style"],
    RETURN_DOM_FRAGMENT: true
  });
  const drawing = fragment.querySelector("svg");
  if (!drawing) throw new Error("Mermaid 没有返回图形");
  const bounds = (drawing.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number);
  if (bounds.length === 4 && bounds[2] > 0 && bounds[3] > 0) {
    drawing.setAttribute("width", bounds[2]);
    drawing.setAttribute("height", bounds[3]);
  }
  const title = drawing.querySelector("title");
  return {
    src: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(drawing)),
    alt: title ? title.textContent : "Mermaid 图表"
  };
}

function showDiagram(figure, drawing) {
  const image = document.createElement("img");
  image.src = drawing.src;
  image.alt = drawing.alt;
  figure.textContent = "";
  figure.append(image);
}

function showDiagramError(figure, error) {
  const details = document.createElement("details");
  details.className = "diagram-error";
  const summary = document.createElement("summary");
  summary.textContent = "图表暂时无法渲染 · 查看语法提示";
  const detail = document.createElement("pre");
  detail.textContent = String(error.message || error);
  details.append(summary, detail);
  figure.textContent = "";
  figure.append(details);
}

function renderMermaidBlocks(preview) {
  const blocks = preview.querySelectorAll('pre > code[class~="language-mermaid" i]');
  const previous = recentDiagrams;
  const current = new Map();
  recentDiagrams = current;
  if (!blocks.length) return;

  const root = document.documentElement;
  const style = getComputedStyle(root);
  const [paper, tint, accent, ink, edge] = ["--paper", "--tint", "--accent", "--ink", "--edge"]
    .map(property => style.getPropertyValue(property).trim());
  const darkMode = root.dataset.mode === "dark";
  const theme = [paper, tint, accent, ink, edge].join(",");
  const pending = [];
  for (const block of blocks) {
    const definition = block.textContent.trim();
    const key = theme + "\n" + definition;
    const figure = document.createElement("figure");
    figure.className = "diagram";
    block.parentElement.replaceWith(figure);
    if (previous.has(key)) {
      const drawing = previous.get(key);
      current.set(key, drawing);
      showDiagram(figure, drawing);
    } else {
      const loading = document.createElement("figcaption");
      loading.className = "diagram-loading";
      loading.textContent = "正在绘制 Mermaid 图表…";
      figure.append(loading);
      pending.push({key, figure, definition});
    }
  }
  if (!pending.length) return;

  diagramJobs = diagramJobs.then(async () => {
    if (!pending.some(job => job.figure.isConnected)) return;
    const mermaid = await loadMermaid();
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      suppressErrorRendering: true,
      htmlLabels: false,
      secure: ["secure", "securityLevel", "startOnLoad", "maxTextSize", "maxEdges",
        "suppressErrorRendering", "htmlLabels", "dompurifyConfig"],
      theme: "base",
      look: "classic",
      themeVariables: {
        darkMode, background: paper, primaryColor: tint, primaryTextColor: ink,
        primaryBorderColor: accent, secondaryColor: paper, tertiaryColor: tint,
        lineColor: accent, textColor: ink, actorBorder: accent, actorBkg: tint,
        actorTextColor: ink, actorLineColor: edge, signalColor: accent, signalTextColor: ink,
        fontFamily: "system-ui, sans-serif",
        fontSize: "15px"
      }
    });
    for (const {key, figure, definition} of pending) {
      if (!figure.isConnected) continue;
      try {
        let drawing = current.get(key);
        if (!drawing) {
          const {svg} = await mermaid.render("mojian-graph-" + ++diagramId, definition);
          drawing = diagramImage(svg);
          current.set(key, drawing);
        }
        showDiagram(figure, drawing);
      } catch (error) {
        showDiagramError(figure, error);
      }
    }
  }).catch(error => {
    for (const {figure} of pending) {
      if (figure.isConnected) showDiagramError(figure, error);
    }
  });
}
