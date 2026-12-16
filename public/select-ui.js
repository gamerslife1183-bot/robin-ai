// Robin-styled dropdowns. Every <select> in the app gets a button + menu in Robin's look instead of the
// system list. The real <select> stays in the page (hidden) and keeps the value, so all existing code
// (sel.value, "change" listeners, adding options) works unchanged.

const NATIVE = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
const NATIVE_INDEX = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "selectedIndex");
const TAG_RE = /\s+·\s+(needs key)$/i;
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const split = (text = "") => {
  const m = TAG_RE.exec(text);
  return m ? { label: text.slice(0, m.index), tag: m[1] } : { label: text, tag: "" };
};

let open = null; // { sel, btn, menu, close }

function label(sel) {
  const o = sel.options[sel.selectedIndex];
  return o ? split(o.textContent.trim()) : { label: "Choose…", tag: "" };
}

function refresh(sel) {
  const btn = sel._rsel;
  if (!btn) return;
  const { label: text, tag } = label(sel);
  btn.querySelector(".rsel-text").textContent = text;
  const t = btn.querySelector(".rsel-tag");
  t.textContent = tag;
  t.hidden = !tag;
  btn.disabled = sel.disabled;
}

function choose(sel, o) {
  if (NATIVE_INDEX.get.call(sel) !== o.index) {
    NATIVE_INDEX.set.call(sel, o.index);
    sel.dispatchEvent(new Event("input", { bubbles: true }));
    sel.dispatchEvent(new Event("change", { bubbles: true }));
  }
  refresh(sel);
}

function closeMenu() {
  if (!open) return;
  const o = open;
  open = null;
  o.menu.remove();
  o.btn.classList.remove("open");
  o.btn.setAttribute("aria-expanded", "false");
  window.removeEventListener("resize", o.close);
  document.removeEventListener("scroll", o.onScroll, true);
  document.removeEventListener("pointerdown", o.onDown, true);
}

function openMenu(sel, btn) {
  if (open?.sel === sel) return closeMenu();
  closeMenu();
  const menu = el("div", "rsel-menu");
  menu.setAttribute("role", "listbox");
  const many = sel.options.length > 9;
  const search = many ? el("input", "rsel-search") : null;
  if (search) {
    search.type = "text";
    search.placeholder = "Search…";
    search.autocomplete = "off";
    menu.append(search);
  }
  const list = el("div", "rsel-list");
  menu.append(list);
  const rows = [];
  const curIndex = NATIVE_INDEX.get.call(sel);
  const addOption = (o, into) => {
    const { label: text, tag } = split(o.textContent.trim());
    const on = o.index === curIndex;
    const row = el("div", "rsel-opt" + (on ? " on" : "") + (tag ? " locked" : "") + (o.disabled ? " disabled" : ""));
    row.setAttribute("role", "option");
    row.dataset.value = o.value;
    row.append(el("span", "rsel-check", on ? "✓" : ""), el("span", "rsel-name", text));
    if (tag) row.append(el("span", "rsel-badge", tag));
    if (!o.disabled)
      row.addEventListener("click", () => {
        closeMenu();
        choose(sel, o);
        btn.focus();
      });
    row.addEventListener("pointermove", () => setActive(rows.indexOf(row)));
    into.append(row);
    rows.push(row);
  };
  for (const child of sel.children) {
    if (child.tagName === "OPTGROUP") {
      const g = el("div", "rsel-group");
      g.append(el("div", "rsel-group-name", child.label));
      for (const o of child.children) addOption(o, g);
      list.append(g);
    } else if (child.tagName === "OPTION") addOption(child, list);
  }

  let active = Math.max(0, rows.findIndex((r) => r.classList.contains("on")));
  const visible = () => rows.filter((r) => !r.hidden && !r.classList.contains("disabled"));
  function setActive(i) {
    rows.forEach((r) => r.classList.remove("active"));
    active = i;
    rows[i]?.classList.add("active");
  }
  const move = (d) => {
    const v = visible();
    if (!v.length) return;
    const at = v.indexOf(rows[active]);
    const next = v[(at + d + v.length) % v.length];
    setActive(rows.indexOf(next));
    next.scrollIntoView({ block: "nearest" });
  };
  setActive(active);

  if (search)
    search.addEventListener("input", () => {
      const q = search.value.trim().toLowerCase();
      for (const r of rows) r.hidden = !!q && !r.textContent.toLowerCase().includes(q);
      for (const g of list.querySelectorAll(".rsel-group")) g.hidden = ![...g.querySelectorAll(".rsel-opt")].some((r) => !r.hidden);
      const v = visible();
      if (v.length) setActive(rows.indexOf(v[0]));
    });

  menu.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") (e.preventDefault(), move(1));
    else if (e.key === "ArrowUp") (e.preventDefault(), move(-1));
    else if (e.key === "Enter") {
      e.preventDefault();
      rows[active] && !rows[active].hidden && rows[active].click();
    } else if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      closeMenu();
      btn.focus();
    }
  });

  document.body.append(menu);
  // Place under the button (or above it when there's no room), at least as wide as the button.
  const place = () => {
    const r = btn.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const up = below < 260 && above > below;
    const max = Math.min(420, up ? above : below);
    menu.style.minWidth = `${Math.max(r.width, 200)}px`;
    menu.style.maxHeight = `${max}px`;
    const w = menu.offsetWidth;
    menu.style.left = `${Math.min(Math.max(8, r.left), window.innerWidth - w - 8)}px`;
    menu.style.top = up ? "" : `${r.bottom + 6}px`;
    menu.style.bottom = up ? `${window.innerHeight - r.top + 6}px` : "";
    menu.classList.toggle("up", up);
  };
  place();
  rows[active]?.scrollIntoView({ block: "nearest" });
  btn.classList.add("open");
  btn.setAttribute("aria-expanded", "true");
  open = {
    sel,
    btn,
    menu,
    close: closeMenu,
    onScroll: (e) => !menu.contains(e.target) && closeMenu(),
    onDown: (e) => !menu.contains(e.target) && !btn.contains(e.target) && closeMenu(),
  };
  window.addEventListener("resize", closeMenu);
  document.addEventListener("scroll", open.onScroll, true);
  document.addEventListener("pointerdown", open.onDown, true);
  (search || menu).focus({ preventScroll: true });
  if (!search) menu.tabIndex = -1, menu.focus({ preventScroll: true });
}

function enhance(sel) {
  if (sel._rsel || sel.multiple || sel.size > 1 || sel.dataset.native != null) return;
  const btn = el("button", "rsel-btn " + sel.className);
  btn.type = "button";
  btn.setAttribute("aria-haspopup", "listbox");
  btn.setAttribute("aria-expanded", "false");
  if (sel.title) btn.title = sel.title;
  btn.style.cssText = sel.style.cssText;
  btn.append(el("span", "rsel-text"), el("span", "rsel-tag"), el("span", "rsel-caret"));
  btn.querySelector(".rsel-caret").innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    openMenu(sel, btn);
  });
  btn.addEventListener("pointerdown", (e) => e.stopPropagation()); // don't start a drag in Flows
  btn.addEventListener("keydown", (e) => {
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
      e.preventDefault();
      openMenu(sel, btn);
    }
  });
  sel._rsel = btn;
  sel.classList.add("rsel-native");
  sel.tabIndex = -1;
  sel.after(btn);
  // Code that sets sel.value / selectedIndex directly also updates the button.
  Object.defineProperty(sel, "value", { configurable: true, get: () => NATIVE.get.call(sel), set: (v) => (NATIVE.set.call(sel, v), refresh(sel)) });
  Object.defineProperty(sel, "selectedIndex", { configurable: true, get: () => NATIVE_INDEX.get.call(sel), set: (v) => (NATIVE_INDEX.set.call(sel, v), refresh(sel)) });
  sel.addEventListener("change", () => refresh(sel));
  new MutationObserver(() => refresh(sel)).observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "selected", "label"] });
  refresh(sel);
}

function scan(root) {
  if (root.tagName === "SELECT") enhance(root);
  else root.querySelectorAll?.("select").forEach(enhance);
}

export function installSelects() {
  scan(document.body);
  new MutationObserver((muts) => {
    for (const m of muts) {
      for (const n of m.addedNodes) if (n.nodeType === 1) scan(n);
      for (const n of m.removedNodes) {
        if (n.nodeType !== 1) continue;
        const sels = n.tagName === "SELECT" ? [n] : n.querySelectorAll?.("select") || [];
        for (const s of sels) if (s._rsel && !s.isConnected) (s._rsel.remove(), open?.sel === s && closeMenu());
      }
    }
  }).observe(document.body, { childList: true, subtree: true });
}
