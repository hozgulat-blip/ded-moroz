// Серия идеальных дней: в этот день ВСЕ тесты, задания и викторины выполнены на отлично.
import { KINDS, blockWindow } from "./ui.js";

export const STREAK_START = "2026-12-26"; // с этого дня (по Челябинску) считаются серии
export const DEFAULT_BONUSES = [2, 3, 5, 8, 10, 12, 15]; // 1-й день, 2-й, 3-й...

// Бонус за n-й день серии. Дальше конца списка действует последнее число.
export function bonusFor(amounts, n) {
  const a = amounts && amounts.length ? amounts : DEFAULT_BONUSES;
  return n > 0 ? Number(a[Math.min(n, a.length) - 1]) || 0 : 0;
}

// "ok" идеально, "fail" серия прервана, "pending" ещё не решено
function dayResult(items, t) {
  let pending = false;
  for (const it of items) {
    const st = it.status || "new";
    if (st === "no") return "fail";
    if (st === "new" && t >= blockWindow(it.day, it.kind).closesAt) return "fail";
    if (st !== "ok") pending = true;
  }
  return pending ? "pending" : "ok";
}

// Дни без заданий серию не прерывают и не увеличивают
export function streakInfo(allItems, uid, t) {
  const days = {};
  allItems.forEach(function (it) {
    if (it.userId !== uid || !KINDS[it.kind] || !it.day || it.day < STREAK_START) return;
    if (blockWindow(it.day, "test").opensAt - 8 * 3600000 > t) return; // будущий день
    (days[it.day] = days[it.day] || []).push(it);
  });
  let count = 0;
  let waiting = false;
  const perfect = [];
  Object.keys(days).sort().forEach(function (day) {
    const r = dayResult(days[day], t);
    if (r === "fail") {
      count = 0;
      waiting = false;
    } else if (r === "pending") {
      waiting = true;
    } else {
      count++;
      // пока более ранний день не проверен, номер дня в серии неизвестен
      if (!waiting) perfect.push({ day: day, n: count });
    }
  });
  return { count: count, perfect: perfect };
}
