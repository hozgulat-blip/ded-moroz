// Вспомогательные функции: время (по Челябинску), форматирование, фото.
import { TZ } from "./config.js";

export const HINT_COST = 5; // цена подсказки в снежинках
export const PENALTY = 5;   // штраф за ненайчатый блок

// ---------- Время ----------
// Челябинск = UTC+5 круглый год (без перехода на летнее время).
const OFFSET_MS = 5 * 3600 * 1000;
const HOUR = 3600 * 1000;
const DAY_MS = 24 * HOUR;

let serverOffset = 0;
export function setServerOffset(ms) {
  serverOffset = Number(ms) || 0;
}
// Текущее время с поправкой на серверное
export function now() {
  return Date.now() + serverOffset;
}

function pad(n) {
  return String(n).padStart(2, "0");
}

// Части даты по Челябинску
function parts(ms) {
  const d = new Date(ms + OFFSET_MS);
  return {
    y: d.getUTCFullYear(),
    m: d.getUTCMonth() + 1,
    d: d.getUTCDate(),
    h: d.getUTCHours(),
    min: d.getUTCMinutes(),
    s: d.getUTCSeconds(),
    wd: d.getUTCDay(),
  };
}

// День "ГГГГ-ММ-ДД" по Челябинску
export function dayOf(ms) {
  const p = parts(ms);
  return p.y + "-" + pad(p.m) + "-" + pad(p.d);
}

// Начало дня (00:00 по Челябинску) в миллисекундах
export function dayStart(day) {
  return Date.parse(day + "T00:00:00+05:00");
}

export function addDays(day, n) {
  return dayOf(dayStart(day) + n * DAY_MS + 12 * HOUR);
}

// Сутки по Москве: прошедшие дни скрываются и дела освобождаются в 00:00 МСК
export function mskDay(ms) {
  return dayOf(ms - 2 * HOUR);
}
export function nextMskMidnight(ms) {
  return Date.parse(addDays(mskDay(ms), 1) + "T00:00:00+03:00");
}

// Постоянное дело: "new" свободно, "doing" занято, "wait" на проверке, "ok" сделано сегодня
export function choreStatus(task, t) {
  const s = task.status || "new";
  if ((s === "doing" || s === "ok") && (task.freeAt || 0) <= t) return "new";
  return s;
}

// ---------- Блоки дня ----------
export const KINDS = {
  test: { name: "Тест", emoji: "📝", from: 8, to: 15, unit: "Вопросов" },
  task: { name: "Задание", emoji: "📸", from: 15, to: 20, unit: "Заданий" },
  quiz: { name: "Викторина", emoji: "🎯", from: 20, to: 24, unit: "Вопросов" },
};
export const KIND_ORDER = ["test", "task", "quiz"];

export function blockWindow(day, kind) {
  const K = KINDS[kind];
  const start = dayStart(day);
  return { opensAt: start + K.from * HOUR, closesAt: start + K.to * HOUR };
}

// "before" | "open" | "closed"
export function phase(day, kind, t) {
  const w = blockWindow(day, kind);
  if (t < w.opensAt) return "before";
  if (t < w.closesAt) return "open";
  return "closed";
}

export function windowText(kind) {
  const K = KINDS[kind];
  const end = K.to === 24 ? "23:59" : pad(K.to) + ":00";
  return pad(K.from) + ":00–" + end;
}

// ---------- Форматирование ----------
const MONTHS = [
  "января", "февраля", "марта", "апреля", "мая", "июня",
  "июля", "августа", "сентября", "октября", "ноября", "декабря",
];
const WEEKDAYS = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];

export function fmtDay(day) {
  const a = String(day).split("-");
  const y = Number(a[0]);
  const m = Number(a[1]);
  const d = Number(a[2]);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return d + " " + MONTHS[m - 1] + ", " + WEEKDAYS[wd];
}

export function fmtClock(ms) {
  const p = parts(ms);
  return pad(p.h) + ":" + pad(p.min) + ":" + pad(p.s);
}

export function fmtDateTime(ms) {
  if (!ms) return "";
  const p = parts(ms);
  return pad(p.d) + "." + pad(p.m) + " " + pad(p.h) + ":" + pad(p.min);
}

// Обратный отсчёт: "2 д 03:04:05" или "03:04:05"
export function fmtCountdown(ms) {
  let s = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(s / 86400);
  s -= days * 86400;
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  s -= m * 60;
  const t = pad(h) + ":" + pad(m) + ":" + pad(s);
  return days > 0 ? days + " д " + t : t;
}

// Для поля <input type="datetime-local">: время по Челябинску
export function toChelInput(ms) {
  if (!ms) return "";
  const p = parts(ms);
  return p.y + "-" + pad(p.m) + "-" + pad(p.d) + "T" + pad(p.h) + ":" + pad(p.min);
}

export function fromChelInput(str) {
  if (!str) return null;
  let s = String(str);
  if (s.length === 16) s = s + ":00";
  const ms = Date.parse(s + "+05:00");
  return isNaN(ms) ? null : ms;
}

// Защита от HTML в тексте
export function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Всплывающее сообщение внизу экрана
let toastTimer = null;
export function toast(text) {
  let el = document.getElementById("toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    el.className = "toast";
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () {
    el.classList.remove("show");
  }, 3000);
}

// ---------- Фото ----------
// Сжимает фото до JPEG (длинная сторона до 1000 px, не больше ~600 тыс. символов)
export function compressImage(file) {
  return new Promise(function (resolve, reject) {
    const reader = new FileReader();
    reader.onerror = function () {
      reject(new Error("Не удалось прочитать фото"));
    };
    reader.onload = function () {
      const img = new Image();
      img.onerror = function () {
        reject(new Error("Это не картинка"));
      };
      img.onload = function () {
        let scale = Math.min(1, 1000 / Math.max(img.width, img.height));
        let data = "";
        for (let attempt = 0; attempt < 6; attempt++) {
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          let q = 0.65;
          data = canvas.toDataURL("image/jpeg", q);
          while (data.length > 600000 && q > 0.3) {
            q -= 0.05;
            data = canvas.toDataURL("image/jpeg", q);
          }
          if (data.length <= 600000) break;
          scale = scale * 0.8;
        }
        resolve(data);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// TZ нужен конфигу и другим файлам; здесь только для справки
export const TIME_ZONE = TZ;
