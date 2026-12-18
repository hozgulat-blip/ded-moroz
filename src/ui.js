```js
// Вспомогательные функции: время (Челябинск), форматирование, фото, уведомления.
import { TZ } from "./config.js";

export const HINT_COST = 5; // цена подсказки
export const PENALTY = 5;   // штраф за непройденный блок

const HOUR = 3600 * 1000;
const CHEL = 5 * HOUR; // Челябинск = UTC+5

// ---- Серверное время: телефон может ошибаться, поэтому считаем поправку ----
let offset = 0;
export function setServerOffset(ms) { offset = ms; }
export function now() { return Date.now() + offset; }

export function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// ---- Блоки дня ----
export const KINDS = {
  test: { name: "Тест", emoji: "📝", from: 10, to: 13, unit: "Вопросов" },
  task: { name: "Задание", emoji: "📸", from: 13, to: 20, unit: "Заданий" },
  quiz: { name: "Викторина", emoji: "🎯", from: 20, to: 24, unit: "Вопросов" },
};
export const KIND_ORDER = ["test", "task", "quiz"];

// Дата "ГГГГ-ММ-ДД" по Челябинску
export function dayOf(ms = now()) {
  return new Date(ms + CHEL).toISOString().slice(0, 10);
}
// Начало дня (мс) по Челябинску
export function dayStart(day) {
  const [y, m, d] = day.split("-").map(Number);
  return Date.UTC(y, m - 1, d) - CHEL;
}
export function addDays(day, n) {
  return dayOf(dayStart(day) + n * 24 * HOUR);
}
export function blockWindow(day, kind) {
  const s = dayStart(day);
  return { opensAt: s + KINDS[kind].from * HOUR, closesAt: s + KINDS[kind].to * HOUR };
}
// "before" — ещё не началось, "open" — идёт, "closed" — закончилось
export function phase(day, kind, t = now()) {
  const w = blockWindow(day, kind);
  return t < w.opensAt ? "before" : t < w.closesAt ? "open" : "closed";
}
export function windowText(kind) {
  const K = KINDS[kind];
  return K.from + ":00-" + (K.to === 24 ? "23:59" : K.to + ":00");
}

// ---- Форматирование ----
export function fmtDay(day) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("ru-RU", {
    day: "numeric", month: "long", weekday: "short", timeZone: "UTC",
  });
}
export function fmtClock(ms) {
  return new Date(ms).toLocaleTimeString("ru-RU", {
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: TZ,
  });
}
export function fmtDateTime(ms) {
  return new Date(ms).toLocaleString("ru-RU", {
    day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: TZ,
  });
}
const pad = (n) => String(n).padStart(2, "0");
export function fmtCountdown(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${d ? d + " д " : ""}${pad(h)}:${pad(m)}:${pad(s)}`;
}

// Для поля datetime-local (время Челябинска)
export function toChelInput(ms) {
  return new Date(ms + CHEL).toISOString().slice(0, 16);
}
export function fromChelInput(str) {
  return Date.parse(str + ":00+05:00");
}

// ---- Уведомление внизу экрана ----
export function toast(text) {
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

// ---- Сжатие фото в JPEG (чтобы поместилось в базу) ----
export function compressImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1000 / Math.max(img.width, img.height));
      const w = Math.round(img.width * k);
      const h = Math.round(img.height * k);
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      c.getContext("2d").drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      let q = 0.65;
      let out = c.toDataURL("image/jpeg", q);
      while (out.length > 600000 && q > 0.3) {
        q -= 0.1;
        out = c.toDataURL("image/jpeg", q);
      }
      resolve(out);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("img"));
    };
    img.src = url;
  });
}
```

---
