"use strict";

function closingMathDelimiter(opening) {
  if (opening === "\\(") return "\\)";
  if (opening === "\\[") return "\\]";
  return opening;
}

function findMathEnd(source, start, closing, multiline) {
  for (let index = start; index < source.length; index++) {
    if (!multiline && (source[index] === "\n" || source[index] === "`")) return -1;
    if (source.startsWith(closing, index)) return index;
    if (source[index] === "\\") index++;
  }
  return -1;
}

function mathPlaceholder(token) {
  const element = document.createElement("span");
  element.className = token.display ? "math-display" : "math-inline";
  element.textContent = token.text;
  return element.outerHTML;
}

const mathExtensions = [
  {
    name: "mathBlock",
    level: "block",
    start(source) {
      const match = /^ {0,3}(?:\$\$|\\\[)/m.exec(source);
      if (match) return match.index;
    },
    tokenizer(source) {
      const opening = /^ {0,3}(\$\$|\\\[)/.exec(source);
      if (!opening) return;
      const start = opening[0].length;
      const closing = closingMathDelimiter(opening[1]);
      const end = findMathEnd(source, start, closing, true);
      if (end === -1) return;
      const after = /^[ \t]*(?:\n|$)/.exec(source.slice(end + closing.length));
      const text = source.slice(start, end).trim();
      if (!after || !text) return;
      return {type: "mathBlock", raw: source.slice(0, end + closing.length + after[0].length), text, display: true};
    },
    renderer: mathPlaceholder
  },
  {
    name: "mathInline",
    level: "inline",
    start(source) {
      const index = source.search(/\$|\\(?:\(|\[)/);
      if (index !== -1) return index;
    },
    tokenizer(source) {
      const opening = /^(?:\${1,2}|\\(?:\(|\[))/.exec(source);
      if (!opening) return;
      const delimiter = opening[0];
      const start = delimiter.length;
      const closing = closingMathDelimiter(delimiter);
      const end = findMathEnd(source, start, closing, false);
      if (end === -1) return;
      const text = source.slice(start, end).trim();
      if (!text) return;
      // Keep dollar amounts from being mistaken for closing delimiters.
      if (delimiter === "$" && (/\s/.test(source[start]) ||
          /\s/.test(source[end - 1]) || /[\d$]/.test(source[end + 1] || ""))) return;
      return {
        type: "mathInline", raw: source.slice(0, end + closing.length), text,
        display: delimiter === "$$" || delimiter === "\\["
      };
    },
    renderer: mathPlaceholder
  }
];

function renderMath(fragment) {
  if (!window.katex) return;
  for (const element of fragment.querySelectorAll(".math-inline, .math-display")) {
    const tex = element.textContent;
    try {
      window.katex.render(tex, element, {
        displayMode: element.classList.contains("math-display"),
        throwOnError: false,
        trust: false,
        strict: "ignore",
        maxSize: 20
      });
    } catch {
      element.textContent = tex;
    }
  }
}
