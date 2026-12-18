```js
// Экраны приложения. Здесь только HTML, без обращения к базе.
import { state } from "./state.js";
import { SANTA, SISTERS } from "./config.js";
import {
  esc, now, dayOf, addDays, KINDS, KIND_ORDER, blockWindow, phase, windowText,
  fmtDay, fmtDateTime, fmtCountdown, fmtClock, toChelInput, HINT_COST, PENALTY,
} from "./ui.js";

// ---------- Мелочи ----------
const bal = (id) => (state.users.find((u) => u.id === id) || {}).balance || 0;
const nm = (id) => (SISTERS.find((s) => s.id === id) || {}).name || id;
const stNorm = (s) => ({ pending: "wait", approved: "ok", rejected: "no" }[s] || s);
const badge = (cls, t) => '<span class="badge ' + cls + '">' + t + "</span>";
const empty = (t) => `<div class="empty">${t}</div>`;
const secret = (id) => state.giftSecrets.find((x) => x.id === id) || {};
const gName = (g) => secret(g.id).name || secret(g.id).title || g.name || "Подарок";
const gEmoji = (g) => secret(g.id).emoji || g.emoji || "🎁";
const tTitle = (t) => t.title || t.name || "Дело";
const tDesc = (t) => t.desc || t.description || "";
const isWaitTask = (t) => t.status === "wait" || t.status === "pending";
const byNew = (a, b) => (b.createdAt || 0) - (a.createdAt || 0);

function statusBadge(i) {
  if (i.status === "wait") return badge("wait", "⏳ Ждёт проверки");
  if (i.status === "ok") return badge("ok", `✅ ${i.kind === "task" ? "Принято" : "Верно"} +${i.reward} ❄`);
  if (i.status === "no") return badge("no", `❌ ${i.kind === "task" ? "Отклонено" : "Неверно"}`);
  return "";
}

function shell(name, right, body, tabs, dots) {
  return `<div class="screen">
    <header class="top"><div class="who">${name}</div><div class="bal">${right}</div>
      <button class="btn ghost small" data-action="logout">Выйти</button></header>
    <main class="content">${body}</main>
    <nav class="tabs">${tabs.map(([id, ic, label]) =>
      `<button class="tab ${state.tab === id ? "active" : ""}" data-action="tab" data-tab="${id}"><span>${ic}</span>${label}${dots[id] ? `<i class="dot"></i>` : ""}</button>`
    ).join("")}</nav></div>`;
}

export function renderApp() {
  if (!state.ready) return `<div class="center-msg">Загрузка…</div>`;
  if (!state.user) return loginView();
  return state.user.role === "santa" ? santaView() : sisterView();
}

// ---------- Вход ----------
function loginView() {
  const opts = SISTERS.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join("") +
    `<option value="santa">🎅 ${esc(SANTA.name)}</option>`;
  return `<div class="login"><div class="logo">🎄</div><h1>Дед Мороз</h1>
    <p class="muted">Снежинки за дела — подарки к Новому году</p>
    <form data-form="login" class="card form">
      <label class="field">Кто вы?<select name="who" data-keep="login_who">${opts}</select></label>
      <label class="field">Пароль<input type="password" name="pw" data-keep="login_pw" autocomplete="current-password"></label>
      ${state.error ? `<div class="error">${esc(state.error)}</div>` : ""}
      <button class="btn primary big" type="submit">Войти</button>
    </form></div>`;
}

// =====================================================================
//                              СЕСТРА
// =====================================================================
function sisterView() {
  const me = state.user;
  const tabs = [["today", "📅", "Сегодня"], ["gifts", "🎁", "Подарки"], ["orders", "📦", "Заказы"]];
  const body = state.tab === "gifts" ? sisterGifts() : state.tab === "orders" ? sisterOrders() : sisterToday();
  return shell(esc(me.name), `❄ ${bal(me.id)}`, body, tabs, {});
}

function sisterToday() {
  const me = state.user.id;
  const t = now();
  const day = dayOf(t);
  return `<div class="clockbar">🕒 Время Челябинска: <b data-clock>${fmtClock(t)}</b><br><span>${fmtDay(day)}</span></div>` +
    KIND_ORDER.map((k) => blockView(k, me, day, t)).join("") +
    earlierView(me, day) + constantView(me);
}

function blockView(kind, me, day, t) {
  const K = KINDS[kind];
  const w = blockWindow(day, kind);
  const ph = phase(day, kind, t);
  const items = state.items.filter((i) => i.userId === me && i.day === day && i.kind === kind)
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const key = `${me}_${day}_${kind}`;
  const started = state.blocks.some((b) => b.id === key);
  const pen = state.penalties.find((p) => p.id === key);
  const head = `<div class="block-head"><span class="emoji">${K.emoji}</span><div>
    <div class="title">${K.name}</div><div class="meta">${windowText(kind)} (время Челябинска)</div></div></div>`;
  let body;
  if (!items.length) {
    body = `<div class="note">На сегодня здесь ничего нет.</div>`;
  } else if (ph === "before") {
    body = `<div class="note">Откроется через <b data-countdown="${w.opensAt}">${fmtCountdown(w.opensAt - t)}</b><br>${K.unit}: ${items.length}</div>`;
  } else if (!started && ph === "open") {
    body = `<div class="note">${K.unit}: ${items.length}. Нажмите «Начать» — после этого штрафа не будет.</div>
      <div class="center-btn"><button class="btn primary big" data-action="startBlock" data-kind="${kind}">▶ Начать</button></div>
      <div class="note small">Осталось: <b data-countdown="${w.closesAt}">${fmtCountdown(w.closesAt - t)}</b></div>`;
  } else if (!started) {
    body = `<div class="note">Не начато.${pen ? ` Штраф: −${pen.amount} ❄` : ""}</div>`;
  } else {
    body = (ph === "open" ? `<div class="note small">Осталось: <b data-countdown="${w.closesAt}">${fmtCountdown(w.closesAt - t)}</b></div>` : `<div class="note small">Время вышло</div>`) +
      items.map((i) => (i.kind === "test" ? testCard(i, ph) : i.kind === "task" ? taskCard(i, ph) : quizCard(i, ph))).join("");
  }
  return `<section class="block">${head}${body}</section>`;
}

function testCard(i, ph) {
  const answered = i.answer != null;
  let act;
  if (answered) act = `<div class="answer">Ваш ответ: «${esc(i.answer)}»</div>${statusBadge(i)}`;
  else if (ph === "open") act = `<textarea rows="3" placeholder="Ваш ответ" data-keep="ans_${i.id}"></textarea>
    <button class="btn primary" data-action="answerTest" data-id="${i.id}">Ответить</button>`;
  else act = `<div class="note">Не отвечено</div>`;
  let hint = "";
  if (i.hasHint) {
    if (i.hintBought) hint = `<div class="hint">💡 ${state.hints[i.id] !== undefined ? esc(state.hints[i.id]) : "Загружаем подсказку…"}</div>`;
    else if (ph === "open" && !answered) hint = `<button class="btn ghost small" data-action="buyHint" data-id="${i.id}">💡 Подсказка (−${HINT_COST} ❄)</button>`;
  }
  return `<div class="qcard"><div class="title">${esc(i.title)}</div>
    <div class="meta">Награда: ❄ ${i.reward}</div>${hint}${act}</div>`;
}

function taskCard(i, ph) {
  let act;
  if (i.status === "new") {
    if (ph !== "open") act = `<div class="note">Не отправлено</div>`;
    else {
      const dr = state.drafts[i.id] || [];
      act = `<div class="thumbs">${dr.map((p, n) => `<div class="thumb"><img src="${p}" alt=""><button data-action="removePhoto" data-id="${i.id}" data-idx="${n}">✕</button></div>`).join("")}</div>
        <div class="actions-row">
          ${dr.length < 6 ? `<label class="btn ghost small">📷 Добавить фото (${dr.length}/6)<input type="file" accept="image/*" multiple hidden data-photo="${i.id}"></label>` : `<span class="meta">Максимум 6 фото</span>`}
          <button class="btn primary" data-action="submitTask" data-id="${i.id}">Готово</button>
        </div>`;
    }
  } else {
    act = `<div class="meta">Отправлено фото: ${i.photoCount || 0}</div>${statusBadge(i)}`;
  }
  return `<div class="qcard"><div class="title">${esc(i.title)}</div>
    ${i.description ? `<div class="desc">${esc(i.description)}</div>` : ""}
    <div class="meta">Награда: ❄ ${i.reward}</div>${act}</div>`;
}

function quizCard(i, ph) {
  const answered = i.chosen != null;
  const opts = (i.options || []).map((o, idx) => {
    let cls = "opt";
    if (answered && idx === i.chosen) cls += i.ok ? " ok" : " no";
    const attr = !answered && ph === "open" ? `data-action="pickQuiz" data-id="${i.id}" data-idx="${idx}"` : "disabled";
    return `<button class="${cls}" ${attr}>${esc(o)}</button>`;
  }).join("");
  const res = answered ? (i.ok ? badge("ok", `✅ Верно! +${i.reward} ❄`) : badge("no", "❌ Неверно")) :
    ph !== "open" ? `<div class="note">Не отвечено</div>` : "";
  return `<div class="qcard"><div class="title">${esc(i.title)}</div>
    <div class="meta">Награда: ❄ ${i.reward}</div><div class="opts">${opts}</div>${res}</div>`;
}

function earlierView(me, day) {
  const list = state.items.filter((i) => i.userId === me && i.day < day && i.status !== "new")
    .sort(byNew).slice(0, 8);
  if (!list.length) return "";
  return `<h2 class="section-title">Раньше</h2>` + list.map((i) =>
    `<div class="row"><span>${KINDS[i.kind].emoji} ${esc(i.title)}</span>${statusBadge(i)}</div>`).join("");
}

function constantView(me) {
  const list = state.tasks.filter((t) => !t.userId || t.userId === "all" || t.userId === me);
  if (!list.length) return "";
  return `<h2 class="section-title">Постоянные дела</h2>` + list.map((t) => {
    const w = isWaitTask(t);
    return `<div class="card"><div class="emoji">${esc(t.emoji || "✨")}</div>
      <div class="info"><div class="title">${esc(tTitle(t))}</div>${tDesc(t) ? `<div class="desc">${esc(tDesc(t))}</div>` : ""}
      <div class="meta">Награда: ❄ ${t.reward || 0}</div></div>
      <div class="side">${w ? badge("wait", "⏳ Проверка") : `<button class="btn primary small" data-action="doTask" data-id="${t.id}">Сделано</button>`}</div></div>`;
  }).join("");
}

function sisterGifts() {
  const me = state.user.id;
  const open = state.shopOpen;
  const sh = state.shop || {};
  const gifts = state.gifts.filter((g) => !g.forUserId || g.forUserId === me).sort((a, b) => (a.price || 0) - (b.price || 0));
  let html = "";
  if (!open) {
    html += `<div class="lock"><div class="emoji">🔒</div><div><div class="title">Магазин закрыт</div>${
      sh.opensAt ? `<div class="meta">Откроется через <b data-countdown="${sh.opensAt}">${fmtCountdown(sh.opensAt - now())}</b><br>(${fmtDateTime(sh.opensAt)} по Челябинску)</div>`
        : `<div class="meta">Дед Мороз скажет, когда он откроется</div>`}</div></div>`;
    html += gifts.map(() => `<div class="card"><div class="emoji">🎁</div><div class="info"><div class="title">Секретный подарок</div></div><div class="side"><div class="price">❄ ???</div></div></div>`).join("");
  } else {
    const b = bal(me);
    html += gifts.length ? gifts.map((g) => `<div class="card"><div class="emoji">${esc(gEmoji(g))}</div>
      <div class="info"><div class="title">${esc(gName(g))}</div></div>
      <div class="side"><div class="price">❄ ${g.price}</div>
      ${b >= g.price ? `<button class="btn primary small" data-action="orderGift" data-id="${g.id}">Заказать</button>` : `<div class="meta">нужно ещё ${g.price - b}</div>`}</div></div>`).join("")
      : empty("Подарков пока нет");
  }
  const ideas = state.ideas.filter((x) => x.userId === me).sort(byNew);
  html += `<h2 class="section-title">Мои идеи</h2>
    <div class="center-btn"><button class="btn primary" data-action="newIdea">💡 Предложить идею</button></div>`;
  html += ideas.length ? ideas.map((x) => {
    const s = stNorm(x.status);
    const label = s === "ok" ? badge("ok", "Одобрена") : s === "no" ? badge("no", "Отклонена") : badge("wait", "На рассмотрении");
    return `<div class="card"><div class="emoji">💡</div><div class="info"><div class="title">${open ? esc(x.name || x.title || "") : "Секретная идея"}</div>
      ${open && s === "ok" && x.price ? `<div class="meta">Цена: ❄ ${x.price}</div>` : ""}</div><div class="side">${label}</div></div>`;
  }).join("") : empty("Идей пока нет");
  return html;
}

function sisterOrders() {
  const list = state.orders.filter((o) => o.userId === state.user.id).sort(byNew);
  if (!list.length) return empty("Заказов пока нет");
  return list.map(orderCard).join("");
}
function orderCard(o, admin) {
  const label = o.status === "done" ? badge("ok", "Готово 🎁") : o.status === "refunded" ? badge("no", "Возврат ❄") : badge("wait", "Заказано");
  return `<div class="card"><div class="emoji">📦</div><div class="info"><div class="title">${esc(o.giftName || "Подарок")}</div>
    <div class="meta">${admin ? esc(nm(o.userId)) + " · " : ""}❄ ${o.price} · ${fmtDateTime(o.createdAt || 0)}</div></div>
    <div class="side">${label}${admin && o.status === "new" ? `<button class="btn primary small" data-action="doneOrder" data-id="${o.id}">Выдано</button><button class="btn danger small" data-action="refundOrder" data-id="${o.id}">Вернуть ❄</button>` : ""}</div></div>`;
}

// =====================================================================
//                            ДЕД МОРОЗ
// =====================================================================
function santaView() {
  const tabs = [["check", "✅", "Проверка"], ["tasks", "📋", "Задания"], ["gifts", "🎁", "Подарки"], ["sisters", "👭", "Сёстры"]];
  const pend = pending();
  const body = state.tab === "tasks" ? santaTasks() : state.tab === "gifts" ? santaGifts()
    : state.tab === "sisters" ? santaSisters() : santaCheck(pend);
  return shell(`🎅 ${esc(SANTA.name)}`, "", body, tabs, { check: pend.total > 0 });
}
function pending() {
  const tests = state.items.filter((i) => i.kind === "test" && i.status === "wait");
  const tasks = state.items.filter((i) => i.kind === "task" && i.status === "wait");
  const ideas = state.ideas.filter((i) => stNorm(i.status) === "wait");
  const olds = state.tasks.filter(isWaitTask);
  return { tests, tasks, ideas, olds, total: tests.length + tasks.length + ideas.length + olds.length };
}

function santaCheck(p) {
  if (!p.total) return empty("Пока нечего проверять ✨");
  let h = "";
  if (p.tests.length) {
    h += `<h2 class="section-title">📝 Тесты</h2>` + p.tests.map((i) => `<div class="qcard">
      <div class="meta">${esc(nm(i.userId))} · ${fmtDay(i.day)}</div><div class="title">${esc(i.title)}</div>
      <div class="answer">Ответ: «${esc(i.answer)}»</div>
      <div class="meta">Награда: ❄ ${i.reward}${i.hintBought ? " · подсказка куплена" : ""}</div>
      <div class="actions-row"><button class="btn primary" data-action="reviewTest" data-id="${i.id}" data-ok="1">✓ Верно (+${i.reward})</button>
      <button class="btn danger" data-action="reviewTest" data-id="${i.id}" data-ok="0">✗ Неверно</button></div></div>`).join("");
  }
  if (p.tasks.length) {
    h += `<h2 class="section-title">📸 Задания</h2>` + p.tasks.map((i) => `<div class="qcard">
      <div class="meta">${esc(nm(i.userId))} · ${fmtDay(i.day)}</div><div class="title">${esc(i.title)}</div>
      <div class="meta">Награда: ❄ ${i.reward} · фото: ${i.photoCount || 0}</div>
      <button class="btn primary" data-action="openTaskReview" data-id="${i.id}">Посмотреть фото</button></div>`).join("");
  }
  if (p.ideas.length) {
    h += `<h2 class="section-title">💡 Идеи подарков</h2>` + p.ideas.map((i) => `<div class="qcard">
      <div class="meta">${esc(nm(i.userId))}</div><div class="title">${esc(i.name || i.title || "")}</div>
      ${i.note ? `<div class="desc">${esc(i.note)}</div>` : ""}
      <form data-form="approveIdea" data-id="${i.id}" class="actions-row">
        <input type="number" name="price" min="1" placeholder="Цена ❄" data-keep="price_${i.id}">
        <button class="btn primary" type="submit">Одобрить</button>
        <button class="btn danger" type="button" data-action="rejectIdea" data-id="${i.id}">Отклонить</button></form></div>`).join("");
  }
  if (p.olds.length) {
    h += `<h2 class="section-title">✨ Постоянные дела</h2>` + p.olds.map((t) => `<div class="qcard">
      <div class="meta">${esc(nm(t.doneBy))}</div><div class="title">${esc(tTitle(t))}</div>
      <div class="meta">Награда: ❄ ${t.reward || 0}</div>
      <div class="actions-row"><button class="btn primary" data-action="approveOld" data-id="${t.id}">Принять</button>
      <button class="btn danger" data-action="rejectOld" data-id="${t.id}">Отклонить</button></div></div>`).join("");
  }
  return h;
}

function adminStatus(i) {
  if (i.status === "wait") return "ждёт проверки";
  if (i.status === "ok") return "принято ✅";
  if (i.status === "no") return "неверно ❌";
  return "не выполнено";
}
function adminItem(i) {
  const K = KINDS[i.kind];
  let extra = "";
  if (i.kind === "quiz") {
    extra = (i.options || []).map((o, n) => `<div class="optline ${n === i.correct ? "right" : ""}">${n === i.correct ? "✓" : "•"} ${esc(o)}</div>`).join("");
  } else if (i.kind === "test" && i.hasHint) {
    extra = `<div class="hint">💡 ${esc(state.hints[i.id] || "")}${i.hintBought ? " (куплена)" : ""}</div>`;
  }
  return `<div class="card"><div class="emoji">${K.emoji}</div><div class="info">
    <div class="title">${esc(i.title)}</div>${i.description ? `<div class="desc">${esc(i.description)}</div>` : ""}${extra}
    <div class="meta">${esc(nm(i.userId))} · ❄ ${i.reward} · ${adminStatus(i)}</div></div>
    <div class="side"><button class="btn danger small" data-action="deleteItem" data-id="${i.id}">🗑</button></div></div>`;
}
function santaTasks() {
  const today = dayOf(now());
  const days = [...new Set(state.items.map((i) => i.day))].filter((d) => d >= addDays(today, -3)).sort().reverse();
  let h = `<div class="center-btn"><button class="btn primary big" data-action="newItem">＋ Тест / задание / викторина</button></div>`;
  h += days.length ? days.map((d) => `<h2 class="section-title">${fmtDay(d)}${d === today ? " · сегодня" : ""}</h2>` +
    KIND_ORDER.map((k) => state.items.filter((i) => i.day === d && i.kind === k)
      .sort((a, b) => (a.userId > b.userId ? 1 : -1)).map(adminItem).join("")).join("")).join("")
    : empty("Пока ничего не создано");
  h += `<h2 class="section-title">Постоянные дела</h2>
    <div class="center-btn"><button class="btn ghost" data-action="newPTask">＋ Добавить дело</button></div>`;
  h += state.tasks.length ? state.tasks.map((t) => `<div class="card"><div class="emoji">${esc(t.emoji || "✨")}</div>
    <div class="info"><div class="title">${esc(tTitle(t))}</div>${tDesc(t) ? `<div class="desc">${esc(tDesc(t))}</div>` : ""}
    <div class="meta">❄ ${t.reward || 0} · ${t.userId && t.userId !== "all" ? esc(nm(t.userId)) : "для обеих"}</div></div>
    <div class="side"><button class="btn danger small" data-action="deleteTask" data-id="${t.id}">🗑</button></div></div>`).join("")
    : empty("Дел нет");
  return h;
}

function santaGifts() {
  const sh = state.shop || {};
  const open = state.shopOpen;
  let status;
  if (open) {
    status = `<div class="title">🟢 Магазин открыт</div>${sh.openedAt ? `<div class="meta">Открыт: ${fmtDateTime(sh.openedAt)}</div>` : sh.opensAt ? `<div class="meta">Открылся по таймеру: ${fmtDateTime(sh.opensAt)}</div>` : ""}`;
  } else {
    status = `<div class="title">🔒 Магазин закрыт</div>${sh.opensAt
      ? `<div class="meta">Откроется ${fmtDateTime(sh.opensAt)} (Челябинск) — через <b data-countdown="${sh.opensAt}">${fmtCountdown(sh.opensAt - now())}</b></div>`
      : `<div class="meta">Таймер не задан</div>`}`;
  }
  let h = `<div class="shopcard">${status}
    <form data-form="setTimer" class="timer"><label class="field">Открыть в (время Челябинска)
      <input type="datetime-local" name="at" value="${toChelInput(sh.opensAt || now() + 3600000)}" data-keep="timer_at"></label>
      <button class="btn primary" type="submit">Задать таймер</button></form>
    <div class="actions-row">${open ? "" : `<button class="btn ghost" data-action="openShopNow">Открыть сейчас</button>`}
      <button class="btn ghost" data-action="closeShop">Закрыть и сбросить</button></div></div>`;
  h += `<h2 class="section-title">Подарки</h2><div class="center-btn"><button class="btn primary" data-action="openGift">＋ Добавить подарок</button></div>`;
  const gifts = [...state.gifts].sort((a, b) => (a.price || 0) - (b.price || 0));
  h += gifts.length ? gifts.map((g) => `<div class="card"><div class="emoji">${esc(gEmoji(g))}</div>
    <div class="info"><div class="title">${esc(gName(g))}</div>
    <div class="meta">❄ ${g.price}${g.forUserId ? " · идея " + esc(nm(g.forUserId)) : ""}</div></div>
    <div class="side"><button class="btn ghost small" data-action="openGift" data-id="${g.id}">✏️</button>
    <button class="btn danger small" data-action="deleteGift" data-id="${g.id}">🗑</button></div></div>`).join("")
    : empty("Подарков нет");
  h += `<h2 class="section-title">Заказы</h2>`;
  const orders = [...state.orders].sort(byNew);
  h += orders.length ? orders.map((o) => orderCard(o, true)).join("") : empty("Заказов нет");
  return h;
}

function santaSisters() {
  let h = SISTERS.map((s) => `<div class="card"><div class="emoji">👧</div>
    <div class="info"><div class="title">${esc(s.name)}</div><div class="meta">Баланс</div></div>
    <div class="side"><div class="price">❄ ${bal(s.id)}</div>
    <button class="btn ghost small" data-action="openBalance" data-id="${s.id}">Изменить</button></div></div>`).join("");
  h += `<h2 class="section-title">Штрафы</h2>`;
  const pens = [...state.penalties].sort(byNew).slice(0, 10);
  h += pens.length ? pens.map((p) => `<div class="row"><span>${esc(nm(p.userId))} · ${KINDS[p.kind].name} · ${fmtDay(p.day)}</span>${badge("no", "−" + p.amount + " ❄")}</div>`).join("")
    : empty("Штрафов не было");
  return h;
}

// =====================================================================
//                              ОКНА
// =====================================================================
export function renderModal() {
  const m = state.modal;
  if (!m) return "";
  const wrap = (inner, cls = "") => `<div class="overlay"><div class="modal ${cls}">${inner}</div></div>`;
  const cancel = `<button type="button" class="btn ghost" data-action="closeModal">Отмена</button>`;

  if (m.type === "warn") {
    return wrap(`<h2>⚠️ ВНИМАНИЕ!!!</h2>
      <p>За каждый блок дня, который вы <b>не начали</b> вовремя, списывается штраф <b>−${PENALTY} ❄</b>:</p>
      <ul><li>📝 Тест — ${windowText("test")}</li><li>📸 Задание — ${windowText("task")}</li><li>🎯 Викторина — ${windowText("quiz")}</li></ul>
      <p>Время — по Челябинску. Нажали «Начать» — штрафа нет, даже если не успели ответить.</p>
      <button class="btn primary big" data-action="ackWarn">Понятно</button>`, "warn");
  }
  if (m.type === "penalty") {
    const list = state.penalties.filter((p) => p.userId === state.user.id && !p.seen);
    return wrap(`<h2>⚠️ Штраф</h2>${list.map((p) => `<p>${KINDS[p.kind].emoji} ${KINDS[p.kind].name} за ${fmtDay(p.day)} не начат: <b>−${p.amount} ❄</b>${p.amount === 0 ? " (баланс уже был 0)" : ""}</p>`).join("")}
      <button class="btn primary big" data-action="dismissPenalty">Понятно</button>`, "warn");
  }
  if (m.type === "idea") {
    return wrap(`<h2>💡 Идея подарка</h2><form data-form="idea">
      <label class="field">Что хотите?<input name="name" required></label>
      <label class="field">Пояснение (необязательно)<textarea name="note" rows="2"></textarea></label>
      <div class="actions">${cancel}<button class="btn primary" type="submit">Отправить</button></div></form>`);
  }
  if (m.type === "taskReview") {
    const it = state.items.find((i) => i.id === m.id);
    if (!it) return "";
    const photos = m.photos == null ? `<div class="note">Загружаем фото…</div>`
      : m.photos.length ? `<div class="photos">${m.photos.map((p) => `<img src="${p.data}" alt="">`).join("")}</div>` : `<div class="note">Фото нет</div>`;
    return wrap(`<h2>${esc(it.title)}</h2><div class="meta">${esc(nm(it.userId))}</div>${photos}
      <form data-form="acceptTask" data-id="${it.id}">
      <label class="field">Награда ❄<input type="number" name="reward" min="0" value="${it.reward}"></label>
      <div class="actions"><button type="button" class="btn danger" data-action="rejectTask" data-id="${it.id}">Отклонить</button>
      <button class="btn primary" type="submit">Принять</button></div></form>
      <button class="btn ghost" data-action="closeModal">Закрыть</button>`);
  }
  if (m.type === "newItem") {
    const today = dayOf(now());
    const who = `<option value="all">Для обеих</option>` + SISTERS.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join("");
    return wrap(`<h2>Новое</h2><form data-form="newItem" data-kind="test">
      <label class="field">Что добавить
        <select name="kind" data-kindswitch>
          <option value="test">📝 Тест (${windowText("test")})</option>
          <option value="task">📸 Задание (${windowText("task")})</option>
          <option value="quiz">🎯 Викторина (${windowText("quiz")})</option></select></label>
      <label class="field">Дата<input type="date" name="day" value="${today}" min="${today}"></label>
      <label class="field">Для кого<select name="who">${who}</select></label>
      <label class="field"><span class="k-test k-quiz">Вопрос</span><span class="k-task">Название задания</span>
        <textarea name="title" rows="2"></textarea></label>
      <label class="field k-task">Описание (необязательно)<textarea name="description" rows="2"></textarea></label>
      <label class="field">Награда ❄<input type="number" name="reward" min="1" value="3"></label>
      <label class="field k-test">Подсказка (необязательно, стоит ${HINT_COST} ❄)<textarea name="hint" rows="2"></textarea></label>
      <div class="k-quiz">
        <label class="field">Вариант 1<input name="o0"></label><label class="field">Вариант 2<input name="o1"></label>
        <label class="field">Вариант 3 (необязательно)<input name="o2"></label><label class="field">Вариант 4 (необязательно)<input name="o3"></label>
        <label class="field">Правильный ответ<select name="correct"><option value="0">Вариант 1</option><option value="1">Вариант 2</option><option value="2">Вариант 3</option><option value="3">Вариант 4</option></select></label>
      </div>
      <div class="actions">${cancel}<button class="btn ghost" type="submit" name="more" value="1">Добавить и ещё</button>
      <button class="btn primary" type="submit" name="more" value="0">Добавить</button></div></form>`);
  }
  if (m.type === "ptask") {
    return wrap(`<h2>Постоянное дело</h2><form data-form="ptask">
      <label class="field">Название<input name="title"></label>
      <label class="field">Описание<textarea name="desc" rows="2"></textarea></label>
      <label class="field">Награда ❄<input type="number" name="reward" min="1" value="2"></label>
      <label class="field">Для кого<select name="who"><option value="all">Для обеих</option>${SISTERS.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join("")}</select></label>
      <div class="actions">${cancel}<button class="btn primary" type="submit">Добавить</button></div></form>`);
  }
  if (m.type === "gift") {
    const g = m.id ? state.gifts.find((x) => x.id === m.id) : null;
    return wrap(`<h2>${g ? "Подарок" : "Новый подарок"}</h2><form data-form="gift" data-id="${g ? g.id : ""}">
      <label class="field">Название<input name="name" value="${g ? esc(gName(g)) : ""}"></label>
      <label class="field">Смайлик<input name="emoji" value="${g ? esc(gEmoji(g)) : "🎁"}"></label>
      <label class="field">Цена ❄<input type="number" name="price" min="1" value="${g ? g.price : ""}"></label>
      <div class="actions">${cancel}<button class="btn primary" type="submit">Сохранить</button></div></form>`);
  }
  if (m.type === "balance") {
    return wrap(`<h2>${esc(nm(m.userId))}: ❄ ${bal(m.userId)}</h2><form data-form="balance" data-id="${m.userId}">
      <label class="field">Изменить на (например 5 или -3)<input type="number" name="delta"></label>
      <div class="actions">${cancel}<button class="btn primary" type="submit">Применить</button></div></form>`);
  }
  return "";
}
```

---
