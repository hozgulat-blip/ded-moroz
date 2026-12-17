const $ = (s) => document.querySelector(s);

export const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const fmtDate = (ts) =>
  ts ? new Date(ts).toLocaleDateString("ru-RU", { day: "numeric", month: "short" }) : "";

export async function hashPin(pin) {
  const text = "dm-salt:" + pin;
  if (globalThis.crypto?.subtle) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  let h = 5381;
  for (const ch of text) h = ((h << 5) + h + ch.charCodeAt(0)) >>> 0;
  return "x" + h;
}

let toastTimer;
export function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
}

/**
 * Окно с формой.
 * fields: [{ name, label, type, value, placeholder, options, min, max }]
 * onSubmit(values) может вернуть строку — это текст ошибки, окно останется открытым.
 */
export function openModal({ title, text = "", fields = [], submit = "Сохранить", cancel = "Отмена", danger = false, onSubmit }) {
  const root = $("#modal-root");
  const inputs = fields.map((f) => {
    const id = "f_" + f.name;
    let control;
    if (f.type === "select") {
      control = `<select id="${id}" name="${f.name}">${f.options.map((o) =>
        `<option value="${esc(o.value)}"${o.value === f.value ? " selected" : ""}>${esc(o.label)}</option>`).join("")}</select>`;
    } else {
      const num = f.type === "number";
      control = `<input id="${id}" name="${f.name}" type="${num ? "number" : f.type || "text"}"
        ${num ? 'inputmode="numeric"' : ""} ${f.type === "password" ? 'inputmode="numeric" autocomplete="off"' : ""}
        ${f.min != null ? `min="${f.min}"` : ""} ${f.max != null ? `max="${f.max}"` : ""}
        ${f.maxlength ? `maxlength="${f.maxlength}"` : ""}
        value="${esc(f.value ?? "")}" placeholder="${esc(f.placeholder ?? "")}" autocomplete="off" />`;
    }
    return `<label class="field"><span>${esc(f.label)}</span>${control}</label>`;
  }).join("");

  root.innerHTML = `
    <div class="backdrop" data-close>
      <form class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <h2>${esc(title)}</h2>
        ${text ? `<p class="modal-text">${esc(text)}</p>` : ""}
        ${inputs}
        <p class="form-error" hidden></p>
        <div class="modal-actions">
          <button type="button" class="btn ghost" data-close>${esc(cancel)}</button>
          <button type="submit" class="btn ${danger ? "danger" : ""}">${esc(submit)}</button>
        </div>
      </form>
    </div>`;

  const close = () => { root.innerHTML = ""; };
  const form = root.querySelector("form");
  const errEl = root.querySelector(".form-error");
  root.querySelector(".backdrop").addEventListener("click", (e) => {
    if (e.target.hasAttribute("data-close")) close();
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(form).entries());
    errEl.hidden = true;
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      const err = await onSubmit?.(values);
      if (err) { errEl.textContent = err; errEl.hidden = false; btn.disabled = false; return; }
      close();
    } catch (ex) {
      errEl.textContent = "Не получилось. Проверь интернет и попробуй ещё раз.";
      errEl.hidden = false;
      btn.disabled = false;
    }
  });
  root.querySelector("input,select")?.focus();
  return close;
}

export function confirmDialog(title, text, { ok = "Да", danger = false } = {}) {
  return new Promise((resolve) => {
    let answered = false;
    openModal({
      title, text, submit: ok, cancel: "Нет", danger,
      onSubmit: () => { answered = true; resolve(true); },
    });
    const root = $("#modal-root");
    // закрытие без подтверждения = «нет»
    const obs = new MutationObserver(() => {
      if (!root.firstChild) { obs.disconnect(); if (!answered) resolve(false); }
    });
    obs.observe(root, { childList: true });
  });
}

export function startSnow() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = $("#snow");
  box.innerHTML = Array.from({ length: 28 }, () => {
    const size = 4 + Math.random() * 8;
    return `<i style="left:${Math.random() * 100}%;width:${size}px;height:${size}px;
      animation-duration:${9 + Math.random() * 12}s;animation-delay:${-Math.random() * 20}s;
      opacity:${0.15 + Math.random() * 0.35}"></i>`;
  }).join("");
}
