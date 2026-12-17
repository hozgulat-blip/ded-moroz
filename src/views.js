import { state, isSetUp, allLoaded, userById } from "./state.js";
import { esc, fmtDate } from "./ui.js";
import { SISTERS } from "./config.js";

const sisterName = (id) => userById(id)?.name || SISTERS.find((s) => s.id === id)?.name || "—";
const byNew = (a, b) => (b.createdAt || 0) - (a.createdAt || 0);

/* ───────── общие куски ───────── */

function shell({ title, subtitle, chip = "", tabs, content }) {
  return `
    <header class="top">
      <div class="grow"><div class="hello">${title}</div><div class="muted">${subtitle}</div></div>
      ${chip}
      <button class="icon-btn txt" data-action="logout">Выйти</button>
    </header>
    <div class="content" id="content">${content}</div>
    <nav class="tabs">${tabs.map((t) => `
      <button class="${state.tab === t.id ? "on" : ""}" data-action="tab" data-tab="${t.id}">
        <span class="ti">${t.icon}</span>${t.label}${t.badge ? `<b class="badge">${t.badge}</b>` : ""}
      </button>`).join("")}</nav>`;
}

const empty = (text) => `<p class="empty">${text}</p>`;
const section = (title, body) => `<h2 class="sec">${title}</h2>${body}`;

/* ───────── служебные экраны ───────── */

export function loadingView() {
  if (state.fatal) {
    return `<main class="center"><div class="logo">⚠️</div><h1>Что-то пошло не так</h1>
      <p class="sub">${esc(state.fatal)}</p>
      <button class="btn" data-action="reload">Попробовать снова</button></main>`;
  }
  return `<main class="center"><div class="logo spin">❄️</div><h1>Загружаю…</h1>
    ${state.slow ? `<p class="sub">Долго нет ответа. Проверь интернет — как только он появится, всё загрузится само.</p>` : ""}
  </main>`;
}

export function loginView() {
  return `<main class="center login">
    <div class="logo">❄️</div>
    <h1>Почта Деда Мороза</h1>
    <p class="sub">Выполняй задания, копи снежинки и заказывай подарки</p>
    <div class="who">
      ${SISTERS.map((s) => `<button class="big" data-action="login-sister" data-id="${s.id}">
        <span>${s.emoji}</span>${esc(userById(s.id)?.name || s.name)}</button>`).join("")}
      <button class="big santa" data-action="login-santa"><span>🎅</span>Я — Дед Мороз</button>
    </div>
    ${state.demo ? `<p class="demo">Демо-режим: база Firebase не подключена, данные хранятся только на этом устройстве.</p>` : ""}
  </main>`;
}

/* ───────── сестра ───────── */

export function sisterView() {
  const uid = state.session.userId;
  const me = userById(uid);
  const balance = me?.balance ?? 0;
  const tab = state.tab || "tasks";
  const readyOrders = state.orders.filter((o) => o.userId === uid && o.status === "ready").length;

  let content;
  if (tab === "shop") content = sisterShop(balance);
  else if (tab === "orders") content = sisterOrders(uid);
  else content = sisterTasks(uid);

  return shell({
    title: `Привет, ${esc(me?.name || "")}!`,
    subtitle: "Что сегодня сделаем?",
    chip: `<div class="chip gold big-chip" aria-label="Баланс">❄ ${balance}</div>`,
    tabs: [
      { id: "tasks", icon: "📝", label: "Задания" },
      { id: "shop", icon: "🎁", label: "Магазин" },
      { id: "orders", icon: "📦", label: "Заказы", badge: readyOrders || "" },
    ],
    content,
  });
}

function sisterTasks(uid) {
  const mine = state.tasks.filter((t) => t.userId === uid);
  const open = mine.filter((t) => t.status === "open").sort(byNew);
  const pending = mine.filter((t) => t.status === "pending").sort(byNew);
  const done = mine.filter((t) => t.status === "done").sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0)).slice(0, 5);

  const card = (t, action) => `
    <article class="card row">
      <div class="grow"><h3>${esc(t.title)}</h3>
        ${t.returned && t.status === "open" ? `<p class="note">Дед Мороз вернул задание — доделай 🙂</p>` : ""}
        ${t.status === "done" ? `<p class="muted">${fmtDate(t.doneAt)}</p>` : ""}
      </div>
      <span class="chip gold">+${t.reward} ❄</span>${action}
    </article>`;

  return [
    section("Нужно сделать", open.length
      ? open.map((t) => card(t, `<button class="btn" data-action="task-done" data-id="${t.id}">Готово</button>`)).join("")
      : empty("Пока заданий нет. Загляни позже — Дед Мороз что-нибудь придумает 🎅")),
    pending.length ? section("Дед Мороз проверяет", pending.map((t) => card(t, `<span class="status wait">⏳</span>`)).join("")) : "",
    done.length ? section("Выполнено", done.map((t) => card(t, `<span class="status ok">✓</span>`)).join("")) : "",
  ].join("");
}

function sisterShop(balance) {
  const gifts = [...state.gifts].sort((a, b) => a.price - b.price);
  if (!gifts.length) return empty("Дед Мороз ещё не выложил подарки 🎅");
  return `<div class="grid">${gifts.map((g) => {
    const can = balance >= g.price;
    return `<article class="card gift">
      <div class="emoji">${esc(g.emoji || "🎁")}</div>
      <h3>${esc(g.title)}</h3>
      <div class="chip gold">${g.price} ❄</div>
      <button class="btn ${can ? "" : "off"}" data-action="shop-order" data-id="${g.id}" ${can ? "" : "disabled"}>
        ${can ? "Заказать" : `Не хватает ${g.price - balance} ❄`}</button>
    </article>`;
  }).join("")}</div>`;
}

const ORDER_STATUS = {
  new: ["⏳", "Дед Мороз получил заказ"],
  ready: ["🎁", "Готово — забирай!"],
  delivered: ["✓", "Получено"],
  cancelled: ["↩", "Отменён, снежинки вернулись"],
};

function sisterOrders(uid) {
  const mine = state.orders.filter((o) => o.userId === uid).sort(byNew);
  if (!mine.length) return empty("Заказов пока нет. Загляни в магазин 🎁");
  return mine.map((o) => {
    const [icon, text] = ORDER_STATUS[o.status] || ["", ""];
    return `<article class="card row">
      <div class="emoji sm">${esc(o.emoji || "🎁")}</div>
      <div class="grow"><h3>${esc(o.title)}</h3><p class="muted">${fmtDate(o.createdAt)} · ${icon} ${text}</p></div>
      <span class="chip">${o.price} ❄</span></article>`;
  }).join("");
}

/* ───────── Дед Мороз ───────── */

export function santaView() {
  const pendingTasks = state.tasks.filter((t) => t.status === "pending");
  const activeOrders = state.orders.filter((o) => o.status === "new" || o.status === "ready");
  const tab = state.tab || "review";

  let content;
  if (tab === "tasks") content = santaTasks();
  else if (tab === "gifts") content = santaGifts();
  else if (tab === "sisters") content = santaSisters();
  else content = santaReview(pendingTasks, activeOrders);

  return shell({
    title: "Дед Мороз 🎅",
    subtitle: "Мастерская",
    tabs: [
      { id: "review", icon: "✅", label: "Проверка", badge: pendingTasks.length + state.orders.filter((o) => o.status === "new").length || "" },
      { id: "tasks", icon: "📝", label: "Задания" },
      { id: "gifts", icon: "🎁", label: "Подарки" },
      { id: "sisters", icon: "👧", label: "Сёстры" },
    ],
    content,
  });
}

function santaReview(pendingTasks, activeOrders) {
  const taskCards = pendingTasks.sort(byNew).map((t) => `
    <article class="card">
      <div class="row"><div class="grow"><h3>${esc(t.title)}</h3><p class="muted">${esc(sisterName(t.userId))}</p></div>
        <span class="chip gold">+${t.reward} ❄</span></div>
      <div class="actions">
        <button class="btn ghost" data-action="task-return" data-id="${t.id}">Вернуть</button>
        <button class="btn" data-action="task-approve" data-id="${t.id}">Принять ✓</button>
      </div></article>`).join("");

  const orderCards = activeOrders.sort(byNew).map((o) => `
    <article class="card">
      <div class="row"><div class="emoji sm">${esc(o.emoji || "🎁")}</div>
        <div class="grow"><h3>${esc(o.title)}</h3>
          <p class="muted">${esc(sisterName(o.userId))} · ${fmtDate(o.createdAt)} · ${o.status === "ready" ? "готово к выдаче" : "новый заказ"}</p></div>
        <span class="chip">${o.price} ❄</span></div>
      <div class="actions">
        <button class="btn ghost danger-text" data-action="order-cancel" data-id="${o.id}">Отменить</button>
        ${o.status === "new"
          ? `<button class="btn" data-action="order-ready" data-id="${o.id}">Готово</button>`
          : `<button class="btn" data-action="order-delivered" data-id="${o.id}">Вручено 🎁</button>`}
      </div></article>`).join("");

  return [
    section("Задания на проверке", taskCards || empty("Всё проверено 🎄")),
    section("Заказы подарков", orderCards || empty("Новых заказов нет")),
  ].join("");
}

function santaTasks() {
  const active = state.tasks.filter((t) => t.status === "open" || t.status === "pending").sort(byNew);
  const doneCount = state.tasks.filter((t) => t.status === "done").length;
  return `
    <button class="btn wide" data-action="task-new">+ Новое задание</button>
    ${section("Активные", active.length ? active.map((t) => `
      <article class="card row">
        <div class="grow"><h3>${esc(t.title)}</h3>
          <p class="muted">${esc(sisterName(t.userId))}${t.status === "pending" ? " · ждёт проверки" : ""}</p></div>
        <span class="chip gold">+${t.reward} ❄</span>
        <button class="icon-btn" data-action="task-delete" data-id="${t.id}" aria-label="Удалить">🗑</button>
      </article>`).join("") : empty("Активных заданий нет"))}
    ${doneCount ? `<button class="btn ghost wide" data-action="tasks-clear">Убрать выполненные (${doneCount})</button>` : ""}`;
}

function santaGifts() {
  const gifts = [...state.gifts].sort((a, b) => a.price - b.price);
  return `
    <button class="btn wide" data-action="gift-new">+ Новый подарок</button>
    ${section("Каталог", gifts.length ? gifts.map((g) => `
      <article class="card row">
        <div class="emoji sm">${esc(g.emoji || "🎁")}</div>
        <div class="grow"><h3>${esc(g.title)}</h3></div>
        <span class="chip">${g.price} ❄</span>
        <button class="icon-btn" data-action="gift-edit" data-id="${g.id}" aria-label="Изменить">✏️</button>
        <button class="icon-btn" data-action="gift-delete" data-id="${g.id}" aria-label="Удалить">🗑</button>
      </article>`).join("") : empty("Каталог пуст — добавь первый подарок"))}`;
}

function santaSisters() {
  const sisters = SISTERS.map((s) => userById(s.id)).filter(Boolean);
  return `
    ${section("Баланс сестёр", sisters.map((u) => `
      <article class="card">
        <div class="row"><div class="grow"><h3>${esc(u.name)}</h3></div>
          <div class="chip gold big-chip">❄ ${u.balance}</div></div>
        <div class="actions">
          <button class="btn ghost" data-action="bal-adjust" data-id="${u.id}">Изменить баланс</button>
        </div></article>`).join(""))}
    ${section("Настройки", `<button class="btn ghost wide" data-action="change-pin">Сменить PIN-код</button>`)}`;
}

/* ───────── выбор экрана ───────── */

export function currentView() {
  if (state.fatal || !allLoaded()) return loadingView();
  const s = state.session;
  if (s?.role === "santa") return santaView();
  if (s?.role === "sister" && isSetUp()) return sisterView();
  return loginView();
}
