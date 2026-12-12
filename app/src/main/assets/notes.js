"use strict";

const activeNoteKey = "mojian.active-note.v1";

function noteTitle(name) {
  return name.trim().replace(/\.md$/i, "").trim() || "未命名笔记";
}

function openNotesDatabase(initialNote) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("mojian.notes", 1);
    let created = false;
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore("notes", {keyPath: "id", autoIncrement: true});
      store.add({...initialNote, updatedAt: Date.now()});
      created = true;
    };
    request.onsuccess = () => resolve({database: request.result, created});
    request.onerror = () => reject(request.error);
  });
}

function noteOperation(database, mode, operation) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("notes", mode);
    const request = operation(transaction.objectStore("notes"));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error || request.error);
  });
}

function createNoteLibrary({onSelect, onCreate, onRename, onStatus, notify}) {
  const panel = document.querySelector("#notes-dialog");
  const open = document.querySelector("#open-notes");
  const search = document.querySelector("#notes-search");
  const list = document.querySelector("#notes-list");
  const createButton = document.querySelector("#new-note");
  const rename = document.querySelector("#rename-dialog");
  const renameForm = document.querySelector("#rename-form");
  const renameInput = document.querySelector("#rename-input");
  const renameError = document.querySelector("#rename-error");
  const renameSubmit = renameForm.querySelector("button[type=submit]");
  const notes = new Map();
  const dirty = new Set();
  const dateFormat = new Intl.DateTimeFormat("zh-CN", {month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit"});
  let db;
  let ready;
  let activeId;
  let renameId;

  function byRecent() {
    return [...notes.values()].sort((left, right) => right.updatedAt - left.updatedAt || right.id - left.id);
  }

  function select(note) {
    activeId = note ? note.id : null;
    writeLocal(activeNoteKey, {id: activeId});
    onSelect(note);
    if (note && dirty.has(note.id)) onStatus("笔记有待保存的更改", true);
    else onStatus(note ? "已保存到本机" : "还没有笔记");
  }

  function renderList() {
    list.textContent = "";
    const query = search.value.trim().toLocaleLowerCase();
    for (const note of byRecent()) {
      if (query && !note.name.toLocaleLowerCase().includes(query) && !note.text.toLocaleLowerCase().includes(query)) continue;
      const row = document.createElement("article");
      row.className = "note-row";
      const noteButton = document.createElement("button");
      noteButton.type = "button";
      noteButton.className = "note-open";
      noteButton.setAttribute("aria-label", "打开 " + note.name);
      if (note.id === activeId) noteButton.setAttribute("aria-current", "true");
      noteButton.addEventListener("click", () => {
        select(notes.get(note.id));
        panel.close();
      });
      const title = document.createElement("strong");
      title.textContent = note.name;
      const excerpt = document.createElement("span");
      const text = note.text.trim().replace(/^#{1,6}[ \t]+[^\n]+\n+/, "");
      excerpt.textContent = text.replace(/^[#>\s]+/, "").replace(/\s+/g, " ").slice(0, 100) || "空白笔记";
      const time = document.createElement("time");
      time.dateTime = new Date(note.updatedAt).toISOString();
      time.textContent = dateFormat.format(note.updatedAt);
      noteButton.append(title, excerpt, time);

      const actions = document.createElement("div");
      actions.className = "note-actions";
      const renameButton = document.createElement("button");
      renameButton.type = "button";
      renameButton.textContent = "重命名";
      renameButton.addEventListener("click", () => {
        renameId = note.id;
        renameInput.value = notes.get(note.id).name;
        renameError.hidden = true;
        rename.showModal();
        renameInput.focus();
        renameInput.select();
      });
      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.textContent = "删除";
      deleteButton.addEventListener("click", async () => {
        if (!window.confirm("删除《" + note.name + "》？此操作无法撤回。")) return;
        deleteButton.disabled = true;
        try {
          await noteOperation(db, "readwrite", store => store.delete(note.id));
          notes.delete(note.id);
          dirty.delete(note.id);
          if (activeId === note.id) select(byRecent()[0]);
          renderList();
        } catch {
          deleteButton.disabled = false;
          notify("删除失败，请重试");
        }
      });
      actions.append(renameButton, deleteButton);
      row.append(noteButton, actions);
      list.append(row);
    }
    if (!list.firstChild) {
      const empty = document.createElement("p");
      empty.className = "notes-empty";
      empty.textContent = query ? "没有找到匹配的笔记。" : "还没有笔记。点「新建」开始写作。";
      list.append(empty);
    }
  }

  async function create(name, text) {
    await ready;
    if (!db) return;
    const note = {name: noteTitle(name), text, updatedAt: Date.now()};
    try {
      note.id = await noteOperation(db, "readwrite", store => store.add(note));
      notes.set(note.id, note);
      if (panel.open) panel.close();
      select(note);
      onCreate();
    } catch {
      notify("无法新建笔记，请重试");
    }
  }

  renameForm.addEventListener("submit", async event => {
    event.preventDefault();
    const previous = notes.get(renameId);
    if (!previous || renameSubmit.disabled) return;
    renameSubmit.disabled = true;
    renameError.hidden = true;
    const note = {...previous, name: noteTitle(renameInput.value), updatedAt: Date.now()};
    try {
      await noteOperation(db, "readwrite", store => store.put(note));
      notes.set(note.id, note);
      dirty.delete(note.id);
      if (activeId === note.id) {
        onRename(note.name);
        onStatus("已保存到本机");
      }
      renderList();
      rename.close();
    } catch {
      renameError.textContent = "名称保存失败，请重试。";
      renameError.hidden = false;
    } finally {
      renameSubmit.disabled = false;
    }
  });

  open.addEventListener("click", () => {
    search.value = "";
    document.querySelector("#notes-feedback").hidden = true;
    renderList();
    panel.showModal();
  });
  search.addEventListener("input", renderList);
  createButton.addEventListener("click", async () => {
    createButton.disabled = true;
    await create("", "");
    createButton.disabled = false;
  });

  return {
    start(initialNote, legacyKey) {
      ready = (async () => {
        try {
          const opened = await openNotesDatabase(initialNote);
          db = opened.database;
          const items = await noteOperation(db, "readonly", store => store.getAll());
          for (const note of items) notes.set(note.id, note);
          if (opened.created && items.length) {
            try {
              localStorage.removeItem(legacyKey);
            } catch {
              // Retain the older copy if WebView denies its removal.
            }
          }
        } catch {
          if (db) db.close();
          db = null;
          onSelect(initialNote, false);
          onStatus("笔记库暂不可用，当前内容可导出", true);
          return;
        }
        open.disabled = false;
        select(notes.get(readLocal(activeNoteKey).id) || byRecent()[0]);
      })();
    },
    create,
    async save(name, text) {
      const previous = notes.get(activeId);
      if (!previous) return;
      const title = noteTitle(name);
      if (title === previous.name && text === previous.text && !dirty.has(previous.id)) return;
      const note = {...previous, name: title, text, updatedAt: Date.now()};
      notes.set(note.id, note);
      dirty.add(note.id);
      onStatus("正在保存…");
      try {
        await noteOperation(db, "readwrite", store => store.put(note));
        if (notes.get(note.id) !== note) return;
        dirty.delete(note.id);
        if (activeId === note.id) onStatus("已保存到本机");
      } catch {
        if (activeId === note.id && notes.get(note.id) === note) onStatus("笔记保存失败，可先导出", true);
      }
    }
  };
}
