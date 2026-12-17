// Все экраны и окна приложения. Здесь только внешний вид (HTML),
// логика нажатий находится в main.js.
import { SISTERS } from "./config.js";
import { esc, toChelInput, fmtDateTime, fmtCountdown } from "./ui.js";

// ---------- Мелочи ----------

const nameOf = (id) => (SISTERS.find((x) => x.id === id) || {}).name || id || "";

function button(label, action, attrs, cls) {
  return `<button class="btn ${cls || ""}" data-action="${action}" ${attrs || ""}>${label}</button>`;
}

function idAttr(id) {
  return `data-id="${esc(id)}"`;
}

function tabs(s, list) {
  return `<nav class="tabs">${list
    .map(
      ([id, label, badge]) =>
        `<button class="tab ${s.tab === id ? "active" : ""}" data-action="tab" data-tab="${id}">${label}${
          badge ? `<span class="dot">${badge}</span>` : ""
        }</button>`
    )
    .join("")}</nav>`;
}

function empty(text) {
  return `<div class="empty">${esc(text)}</div>`;
}

function section(title, inner) {
  return `<h3 class="section-title">${esc(title)}</h3>${inner}`;
}

const TASK_ORDER = { open: 0, pending: 1, done: 2 };

const ORDER_LABEL = {
  new: "Ждёт Деда Мороза",
  ready: "Готов к выдаче",
  delivered: "Вручён",
  cancelled: "Отменён, снежинки возвращены",
};

// ---------- Главная функция ----------

export function renderApp(s) {
  if (!s.ready) return `<div class="center muted">Загрузка…</div>`;
  if (!s.user) return renderLogin();
  return s.user.role === "santa" ? renderSanta(s) : renderSister(s);
}

// ---------- Вход ----------

function renderLogin() {
  const sisters = SISTERS.map((x) =>
    button(`❄ ${esc(x.name)}`, "login-as", `data-who="${x.id}"`, "primary big")
  ).join("");
  return `<div class="login">
    <div class="logo">🎄</div>
    <h1>Дед Мороз</h1>
    <p class="muted">Кто заходит?</p>
    ${sisters}
    ${button("🎅 Дед Мороз", "login-as", 'data-who="santa"', "ghost big")}
  </div>`;
}

// ---------- Сёстры ----------

function renderSister(s) {
  const me = s.users.find((x) => x.id === s.user.id);
  const balance = me && typeof me.balance === "number" ? me.balance : 0;
  const tab = s.tab || "tasks";
  let body = "";
  if (tab === "tasks") body = sisterTasks(s);
  else if (tab === "gifts") body = sisterGifts(s, balance);
  else body = sisterOrders(s);

  return `<header class="topbar">
      <div class="who">❄ ${esc(s.user.name)}</div>
      <div class="balance">${esc(balance)} ❄</div>
      ${button("Выйти", "logout", "", "ghost small")}
    </header>
    ${tabs(s, [
      ["tasks", "Задания"],
      ["gifts", "Подарки"],
      ["orders", "Заказы"],
    ])}
    <main class="content">${body}</main>`;
}

function sisterTasks(s) {
  const list = [...s.tasks].sort(
    (a, b) =>
      (TASK_ORDER[a.status] ?? 9) - (TASK_ORDER[b.status] ?? 9) ||
      (a.createdAt || 0) - (b.createdAt || 0)
  );
  if (!list.length) return empty("Заданий пока нет");
  return list
    .map((t) => {
      let action = "";
      if (t.status === "open") {
        action = button("Выполнено", "submit-task", idAttr(t.id), "primary small");
      } else if (t.status === "pending") {
        action = `<span class="badge wait">На проверке</span>`;
      } else {
        action = `<span class="badge ok">Принято +${esc(t.reward)} ❄</span>`;
      }
      return `<div class="card">
        <div class="emoji">${esc(t.emoji || "⭐")}</div>
        <div class="info">
          <div class="title">${esc(t.title)}</div>
          ${t.description ? `<div class="desc">${esc(t.description)}</div>` : ""}
          <div class="meta">Награда: ${esc(t.reward)} ❄</div>
        </div>
        <div class="side">${action}</div>
      </div>`;
    })
    .join("");
}

function ideasBlock(s) {
  const list = [...s.ideas].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const cards = list.length
    ? list
        .map((i) => {
          let st = "";
          if (i.status === "approved") {
            st = s.shopOpen
              ? `<span class="badge ok">Одобрена · ${esc(i.price)} ❄</span>`
              : `<span class="badge ok">Одобрена</span><div class="meta">Цена появится после открытия магазина</div>`;
          } else if (i.status === "rejected") {
            st = `<span class="badge no">Отклонена</span>`;
          } else {
            st = `<span class="badge wait">На рассмотрении</span>`;
          }
          return `<div class="card">
            <div class="emoji">💡</div>
            <div class="info">
              <div class="title">${esc(i.title)}</div>
              ${i.description ? `<div class="desc">${esc(i.description)}</div>` : ""}
            </div>
            <div class="side">${st}</div>
          </div>`;
        })
        .join("")
    : empty("Ты ещё не предлагала идей");
  return (
    section("Твои идеи подарков", cards) +
    `<div class="center-btn">${button("💡 Предложить идею подарка", "new-idea", "", "primary")}</div>`
  );
}

function sisterGifts(s, balance) {
  if (!s.shopOpen) {
    const o = s.shop && s.shop.opensAt;
    const lock = `<div class="card lock">
      <div class="emoji">🔒</div>
      <div class="info">
        <div class="title">Магазин закрыт</div>
        ${
          o
            ? `<div class="desc">Откроется ${esc(fmtDateTime(o))} (время Челябинска)</div>
               <div class="countdown" data-countdown="${o}">${esc(fmtCountdown(o - Date.now()))}</div>`
            : `<div class="desc">Дед Мороз откроет магазин позже</div>`
        }
        <div class="meta">Копи снежинки: названия подарков увидишь, когда магазин откроется</div>
      </div>
    </div>`;
    const prices = [...s.gifts].sort((a, b) => (a.price || 0) - (b.price || 0));
    const cards = prices.length
      ? prices
          .map((g) => {
            const need = (g.price || 0) - balance;
            return `<div class="card">
              <div class="emoji">🎁</div>
              <div class="info">
                <div class="title">???</div>
                <div class="meta">${need > 0 ? `Не хватает ${esc(need)} ❄` : "Снежинок хватает"}</div>
              </div>
              <div class="side"><div class="price">${esc(g.price)} ❄</div></div>
            </div>`;
          })
          .join("")
      : empty("Подарков пока нет");
    return lock + section("Цены подарков", cards) + ideasBlock(s);
  }

  const list = [...s.giftSecrets].sort((a, b) => (a.price || 0) - (b.price || 0));
  const cards = list.length
    ? list
        .map((g) => {
          const need = (g.price || 0) - balance;
          const act =
            need <= 0
              ? button("Заказать", "buy", idAttr(g.id), "primary small")
              : `<button class="btn small" disabled>Не хватает ${esc(need)} ❄</button>`;
          return `<div class="card">
            <div class="emoji">${esc(g.emoji || "🎁")}</div>
            <div class="info">
              <div class="title">${esc(g.title)}</div>
              ${g.description ? `<div class="desc">${esc(g.description)}</div>` : ""}
              ${g.ownerId !== "all" ? `<div class="meta">💡 Твоя идея</div>` : ""}
            </div>
            <div class="side"><div class="price">${esc(g.price)} ❄</div>${act}</div>
          </div>`;
        })
        .join("")
    : empty("Подарков пока нет");
  return (
    `<div class="card banner"><div class="emoji">🎄</div><div class="info"><div class="title">Магазин открыт!</div><div class="desc">Выбирай подарок и заказывай за снежинки</div></div></div>` +
    cards +
    ideasBlock(s)
  );
}

function sisterOrders(s) {
  const list = [...s.orders].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  if (!list.length) return empty("Заказов пока нет");
  return list
    .map(
      (o) => `<div class="card">
        <div class="emoji">${esc(o.emoji || "🎁")}</div>
        <div class="info">
          <div class="title">${esc(o.title)}</div>
          <div class="meta">${esc(fmtDateTime(o.createdAt))}</div>
        </div>
        <div class="side">
          <div class="price">${esc(o.price)} ❄</div>
          <span class="badge ${o.status === "cancelled" ? "no" : o.status === "delivered" ? "ok" : "wait"}">${esc(
            ORDER_LABEL[o.status] || o.status
          )}</span>
        </div>
      </div>`
    )
    .join("");
}

// ---------- Дед Мороз ----------

function renderSanta(s) {
  const pendingTasks = s.tasks.filter((t) => t.status === "pending");
  const pendingIdeas = s.ideas.filter((i) => i.status === "pending");
  const newOrders = s.orders.filter((o) => o.status === "new");
  const badge = pendingTasks.length + pendingIdeas.length + newOrders.length;

  const tab = s.tab || "check";
  let body = "";
  if (tab === "check") body = santaCheck(s);
  else if (tab === "tasks") body = santaTasks(s);
  else if (tab === "gifts") body = santaGifts(s);
  else body = santaSisters(s);

  return `<header class="topbar">
      <div class="who">🎅 Дед Мороз</div>
      ${button("Выйти", "logout", "", "ghost small")}
    </header>
    ${tabs(s, [
      ["check", "Проверка", badge],
      ["tasks", "Задания"],
      ["gifts", "Подарки"],
      ["sisters", "Сёстры"],
    ])}
    <main class="content">${body}</main>`;
}

function santaCheck(s) {
  const tasks = s.tasks
    .filter((t) => t.status === "pending")
    .sort((a, b) => (a.submittedAt || 0) - (b.submittedAt || 0));
  const ideas = s.ideas
    .filter((i) => i.status === "pending")
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const orders = s.orders
    .filter((o) => o.status === "new" || o.status === "ready")
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

  const taskCards = tasks.length
    ? tasks
        .map(
          (t) => `<div class="card">
            <div class="emoji">${esc(t.emoji || "⭐")}</div>
            <div class="info">
              <div class="title">${esc(t.title)}</div>
              <div class="meta">${esc(nameOf(t.userId))} · награда ${esc(t.reward)} ❄</div>
              ${t.description ? `<div class="desc">${esc(t.description)}</div>` : ""}
            </div>
            <div class="side">
              ${button("Принять", "approve-task", idAttr(t.id), "primary small")}
              ${button("Вернуть", "return-task", idAttr(t.id), "ghost small")}
            </div>
          </div>`
        )
        .join("")
    : empty("Нет заданий на проверке");

  const ideaCards = ideas.length
    ? ideas
        .map(
          (i) => `<div class="card">
            <div class="emoji">💡</div>
            <div class="info">
              <div class="title">${esc(i.title)}</div>
              <div class="meta">Идея от: ${esc(nameOf(i.userId))}</div>
              ${i.description ? `<div class="desc">${esc(i.description)}</div>` : ""}
            </div>
            <div class="side">
              ${button("Одобрить", "approve-idea", idAttr(i.id), "primary small")}
              ${button("Отклонить", "reject-idea", idAttr(i.id), "ghost small")}
            </div>
          </div>`
        )
        .join("")
    : empty("Нет новых идей");

  const orderCards = orders.length
    ? orders
        .map(
          (o) => `<div class="card">
            <div class="emoji">${esc(o.emoji || "🎁")}</div>
            <div class="info">
              <div class="title">${esc(o.title)}</div>
              <div class="meta">${esc(nameOf(o.userId))} · ${esc(o.price)} ❄ · ${esc(fmtDateTime(o.createdAt))}</div>
              <div class="meta">${esc(ORDER_LABEL[o.status] || o.status)}</div>
            </div>
            <div class="side">
              ${o.status === "new" ? button("Готов", "order-ready", idAttr(o.id), "small") : ""}
              ${button("Вручён", "order-delivered", idAttr(o.id), "primary small")}
              ${button("Отменить", "order-cancel", idAttr(o.id), "danger small")}
            </div>
          </div>`
        )
        .join("")
    : empty("Нет активных заказов");

  return (
    section("Задания на проверке", taskCards) +
    section("Идеи подарков", ideaCards) +
    section("Заказы", orderCards)
  );
}

function santaTasks(s) {
  const list = [...s.tasks].sort(
    (a, b) =>
      nameOf(a.userId).localeCompare(nameOf(b.userId)) ||
      (TASK_ORDER[a.status] ?? 9) - (TASK_ORDER[b.status] ?? 9) ||
      (a.createdAt || 0) - (b.createdAt || 0)
  );
  const STATUS = { open: "Не выполнено", pending: "На проверке", done: "Принято" };
  const cards = list.length
    ? list
        .map(
          (t) => `<div class="card">
            <div class="emoji">${esc(t.emoji || "⭐")}</div>
            <div class="info">
              <div class="title">${esc(t.title)}</div>
              <div class="meta">${esc(nameOf(t.userId))} · ${esc(t.reward)} ❄ · ${esc(STATUS[t.status] || t.status)}</div>
              ${t.description ? `<div class="desc">${esc(t.description)}</div>` : ""}
            </div>
            <div class="side">${button("Удалить", "delete-task", idAttr(t.id), "danger small")}</div>
          </div>`
        )
        .join("")
    : empty("Заданий пока нет");
  return `<div class="center-btn">${button("+ Новое задание", "new-task", "", "primary")}</div>${cards}`;
}

function santaGifts(s) {
  const sh = s.shop || {};
  let status = "";
  if (sh.open) status = "Магазин открыт";
  else if (s.shopOpen) status = "Магазин открыт по таймеру";
  else if (sh.opensAt) status = "Магазин закрыт";
  else status = "Магазин закрыт, таймер не задан";

  let timerInfo = "";
  if (sh.opensAt && !s.shopOpen) {
    timerInfo = `<div class="desc">Откроется ${esc(fmtDateTime(sh.opensAt))} (время Челябинска)</div>
      <div class="countdown" data-countdown="${sh.opensAt}">${esc(fmtCountdown(sh.opensAt - Date.now()))}</div>`;
  } else if (sh.opensAt && s.shopOpen && !sh.open) {
    timerInfo = `<div class="desc">Таймер сработал: ${esc(fmtDateTime(sh.opensAt))} (время Челябинска)</div>`;
  }

  let shopButtons = "";
  if (s.shopOpen) {
    shopButtons = button("Закрыть магазин", "close-shop", "", "danger small");
  } else {
    shopButtons =
      button("⏰ Задать таймер", "shop-timer", "", "small") +
      button("Открыть магазин", "open-shop", "", "primary small") +
      (sh.opensAt ? button("Сбросить таймер", "clear-timer", "", "ghost small") : "");
  }

  const shopCard = `<div class="card shopcard">
    <div class="emoji">${s.shopOpen ? "🎄" : "🔒"}</div>
    <div class="info">
      <div class="title">${esc(status)}</div>
      ${timerInfo}
      <div class="actions-row">${shopButtons}</div>
    </div>
  </div>`;

  const catalog = s.giftSecrets
    .filter((g) => g.ownerId === "all")
    .sort((a, b) => (a.price || 0) - (b.price || 0));
  const catalogCards = catalog.length
    ? catalog
        .map(
          (g) => `<div class="card">
            <div class="emoji">${esc(g.emoji || "🎁")}</div>
            <div class="info">
              <div class="title">${esc(g.title)}</div>
              ${g.description ? `<div class="desc">${esc(g.description)}</div>` : ""}
              <div class="meta">${esc(g.price)} ❄</div>
            </div>
            <div class="side">
              ${button("Изменить", "edit-gift", idAttr(g.id), "small")}
              ${button("Удалить", "delete-gift", idAttr(g.id), "danger small")}
            </div>
          </div>`
        )
        .join("")
    : empty("Подарков пока нет");

  const ideaGifts = s.giftSecrets.filter((g) => g.ownerId !== "all");
  const ideaCards = ideaGifts.length
    ? ideaGifts
        .map(
          (g) => `<div class="card">
            <div class="emoji">💡</div>
            <div class="info">
              <div class="title">${esc(g.title)}</div>
              <div class="meta">Только для: ${esc(nameOf(g.ownerId))} · ${esc(g.price)} ❄</div>
              ${g.description ? `<div class="desc">${esc(g.description)}</div>` : ""}
            </div>
            <div class="side">${
              g.ideaId
                ? button("Убрать", "reject-idea", `data-id="${esc(g.ideaId)}"`, "danger small")
                : button("Удалить", "delete-gift", idAttr(g.id), "danger small")
            }</div>
          </div>`
        )
        .join("")
    : empty("Одобренных идей пока нет");

  return (
    shopCard +
    section("Общие подарки", `<div class="center-btn">${button("+ Новый подарок", "new-gift", "", "primary")}</div>${catalogCards}`) +
    section("Подарки по идеям сестёр", ideaCards)
  );
}

function santaSisters(s) {
  const list = [...s.users].sort((a, b) => nameOf(a.id).localeCompare(nameOf(b.id)));
  const cards = list.length
    ? list
        .map(
          (u) => `<div class="card">
            <div class="emoji">❄</div>
            <div class="info">
              <div class="title">${esc(u.name || nameOf(u.id))}</div>
              <div class="meta">Баланс: ${esc(u.balance || 0)} ❄</div>
            </div>
            <div class="side">${button("± Баланс", "adjust", `data-user="${esc(u.id)}"`, "small")}</div>
          </div>`
        )
        .join("")
    : empty("Сёстры появятся после первой настройки");
  return (
    cards +
    `<div class="note">Пароли сестёр меняются в консоли Firebase: Authentication → Users → три точки справа от пользователя.</div>`
  );
}

// ---------- Окна ----------

function field(label, input) {
  return `<label class="field"><span>${esc(label)}</span>${input}</label>`;
}

function formModal(title, name, fields, submit, intro) {
  return `<h2>${esc(title)}</h2>
    ${intro ? `<p class="muted">${intro}</p>` : ""}
    <form data-form="${name}" autocomplete="off">
      ${fields}
      <div id="modal-error" class="error"></div>
      <div class="actions">
        ${button("Отмена", "close-modal", 'type="button"', "ghost")}
        <button type="submit" class="btn primary">${esc(submit)}</button>
      </div>
    </form>`;
}

export function renderModal(s) {
  const m = s.modal;
  if (!m) return "";
  let body = "";

  if (m.type === "login") {
    const name = m.who === "santa" ? "Дед Мороз" : nameOf(m.who);
    body = formModal(
      `Вход: ${name}`,
      "login",
      field("Пароль", `<input name="password" type="password" autocomplete="current-password" required>`),
      "Войти"
    );
  } else if (m.type === "task") {
    const opts =
      `<option value="both">Обеим сёстрам</option>` +
      SISTERS.map((x) => `<option value="${x.id}">Только ${esc(x.name)}</option>`).join("");
    body = formModal(
      "Новое задание",
      "task",
      field("Кому", `<select name="userId">${opts}</select>`) +
        field("Значок", `<input name="emoji" maxlength="4" placeholder="⭐">`) +
        field("Название", `<input name="title" maxlength="80" required>`) +
        field("Описание", `<textarea name="description" rows="3" maxlength="500"></textarea>`) +
        field("Награда, ❄", `<input name="reward" type="text" inputmode="decimal" required>`),
      "Добавить"
    );
  } else if (m.type === "gift") {
    const g = m.gift || {};
    body = formModal(
      g.id ? "Изменить подарок" : "Новый подарок",
      "gift",
      field("Значок", `<input name="emoji" maxlength="4" value="${esc(g.emoji || "")}" placeholder="🎁">`) +
        field("Название", `<input name="title" maxlength="80" value="${esc(g.title || "")}" required>`) +
        field("Описание", `<textarea name="description" rows="3" maxlength="500">${esc(g.description || "")}</textarea>`) +
        field("Цена, ❄", `<input name="price" type="text" inputmode="decimal" value="${esc(g.price || "")}" required>`),
      "Сохранить"
    );
  } else if (m.type === "idea") {
    body = formModal(
      "Идея подарка",
      "idea",
      field("Что хочешь?", `<input name="title" maxlength="80" required>`) +
        field("Подробности", `<textarea name="description" rows="3" maxlength="500"></textarea>`),
      "Отправить",
      "Идею видит только Дед Мороз. Если он одобрит и назначит цену, подарок появится в магазине только для тебя."
    );
  } else if (m.type === "reward") {
    const t = s.tasks.find((x) => x.id === m.taskId) || {};
    body = formModal(
      "Принять задание",
      "reward",
      field("Награда, ❄", `<input name="reward" type="text" inputmode="decimal" value="${esc(t.reward ?? "")}" required>`),
      "Начислить",
      `${esc(nameOf(t.userId))}: ${esc(t.title || "")}`
    );
  } else if (m.type === "price") {
    const i = s.ideas.find((x) => x.id === m.ideaId) || {};
    body = formModal(
      "Одобрить идею",
      "price",
      field("Цена, ❄", `<input name="price" type="text" inputmode="decimal" required>`),
      "Одобрить",
      `${esc(nameOf(i.userId))}: ${esc(i.title || "")}${i.description ? "<br>" + esc(i.description) : ""}`
    );
  } else if (m.type === "timer") {
    body = formModal(
      "Таймер магазина",
      "timer",
      field(
        "Когда открыть (время Челябинска)",
        `<input name="when" type="datetime-local" value="${esc(toChelInput(s.shop && s.shop.opensAt))}" required>`
      ),
      "Сохранить",
      "Вы в Москве, а время здесь указывается по Челябинску (на 2 часа позже московского)."
    );
  } else if (m.type === "adjust") {
    body = formModal(
      `Баланс: ${nameOf(m.userId)}`,
      "adjust",
      field("Сколько добавить или убрать", `<input name="delta" type="text" placeholder="5 или -5" required>`),
      "Применить",
      "Ниже нуля баланс не опускается."
    );
  }

  return `<div class="overlay" data-action="close-modal"><div class="modal">${body}</div></div>`;
}
