// Вспомогательные функции для интерфейса.
import { TZ } from "./config.js";

// Защита от подстановки HTML в текст
export function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Время Челябинска = UTC+5 (без перехода на летнее время)
const OFFSET_MS = 5 * 60 * 60 * 1000;

// Миллисекунды -> строка для поля datetime-local (по Челябинску)
export function toChelInput(ts) {
  if (!ts) return "";
  return new Date(ts + OFFSET_MS).toISOString().slice(0, 16);
}

// Строка из поля datetime-local (по Челябинску) -> миллисекунды
export function fromChelInput(str) {
  if (!str) return null;
  const ms = Date.parse(str + ":00+05:00");
  return Number.isNaN(ms) ? null : ms;
}

// Красивая дата и время по Челябинску
export function fmtDateTime(ts) {
  if (!ts) return "";
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: TZ,
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ts));
}

// Обратный отсчёт: "3 д 04:05:06"
export function fmtCountdown(ms) {
  if (!ms || ms < 0) ms = 0;
  const total = Math.floor(ms / 1000);
  const days = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const p = (n) => String(n).padStart(2, "0");
  const time = `${p(h)}:${p(m)}:${p(s)}`;
  return days > 0 ? `${days} д ${time}` : time;
}

// Короткое всплывающее сообщение внизу экрана
export function toast(text) {
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = text;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2800);
}
