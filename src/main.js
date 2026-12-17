import "./style.css";
import { state, isSetUp, userById } from "./state.js";
import { getBackend, isDemo } from "./data/index.js";
import { currentView } from "./views.js";
import { SISTERS, EXAMPLE_TASKS, EXAMPLE_GIFTS } from "./config.js";
import { openModal, confirmDialog, toast, hashPin, startSnow } from "./ui.js";

const $ = (s) => document.querySelector(s);
let db;

/* ───────── отрисовка ───────── */

let raf = 0;
function render() {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(() => {
    const content = $("#content");
    const scroll = content ? content.scrollTop : 0;
    $("#app").innerHTML = currentView();
    const again = $("#content");
    if (again) again.scrollTop = scroll;
  });
}

/* ───────── ошибки ───────── */

const ERRORS = {
  NO_FUNDS: "Не хватает снежинок",
  STATE: "Статус уже изменился — обновил список",
  NOT_FOUND: "Не нашёл запись, возможно её уже удалили",
};
async function run(fn) {
  try { return await fn(); }
  catch (e) {
    toast(ERRORS[e?.message] || "Нет связи или ошибка. Попробуй ещё раз");
    console.error(e);
  }
}

/* ───────── вход ───────── */

const saveSession = () => {
  try {
    if (state.session?.role === "sister") localStorage.setItem("dm_session", JSON.stringify(state.session));
    else localStorage.removeItem("dm_session");
  } catch {}
};

function pinField(label) {
  return { name: "pin", label, type: "password", maxlength: 8, placeholder: "••••" };
}
const validPin = (p) => /^\d{4,8}$/.test(p || "");

async function santaLogin() {
  if (!isSetUp()) {
    openModal({
      title: "Первый запуск 🎅",
      text: "Придумай PIN-код (4–8 цифр). Он защищает режим Деда Мороза от любопытных сестёр.",
      fields: [pinField("PIN-код"), { ...pinField("Повтори PIN-код"), name: "pin2" }],
      submit: "Открыть мастерскую",
      onSubmit: async ({ pin, pin2 }) => {
        if (!validPin(pin)) return "PIN — от 4 до 8 цифр";
        if (pin !== pin2) return "PIN-коды не совпали";
        await setupWorkshop(pin);
        state.session = { role: "santa" }; state.tab = "review"; render();
      },
    });
    return;
  }
  openModal({
    title: "Дед Мороз 🎅",
    fields: [pinField("PIN-код")],
    submit: "Войти",
    onSubmit: async ({ pin }) => {
      const cfg = state.config.find((c) => c.id === "app");
      if ((await hashPin(pin)) !== cfg.pinHash) return "Неверный PIN";
      state.session = { role: "santa" }; state.tab = "review"; render();
    },
  });
}

async function setupWorkshop(pin) {
  // Ничего не затираем: если PIN сбросили, баланс и списки останутся как были.
  for (const s of SISTERS) {
    if (!userById(s.id)) await db.setDoc("users", s.id, { name: s.name, balance: 0 });
  }
  if (!state.tasks.length) {
    for (const t of EXAMPLE_TASKS) {
      for (const s of SISTERS) {
        await db.addDoc("tasks", { title: t.title, reward: t.reward, userId: s.id, status: "open", createdAt: Date.now() });
      }
    }
  }
  if (!state.gifts.length) {
    for (const g of EXAMPLE_GIFTS) await db.addDoc("gifts", g);
  }
  await db.setDoc("config", "app", { pinHash: await hashPin(pin), createdAt: Date.now() });
}

/* ───────── действия ───────── */

const sisterOptions = [
  ...SISTERS.map((s) => ({ value: s.id, label: s.name })),
  { value: "both", label: "Обеим" },
];

const actions = {
  reload: () => location.reload(),

  "login-sister"(el) {
    if (!isSetUp()) return toast("Дед Мороз ещё не открыл мастерскую. Пусть зайдёт первым 🎅");
    state.session = { role: "sister", userId: el.dataset.id };
    state.tab = "tasks"; saveSession(); render();
  },
  "login-santa": () => santaLogin(),
  logout() { $("#toast").classList.remove("show"); state.session = null; state.tab = null; saveSession(); render(); },
  tab(el) { state.tab = el.dataset.tab; render(); },

  /* сестра */
  async "task-done"(el) {
    const ok = await run(async () => {
      await db.updateDoc("tasks", el.dataset.id, { status: "pending", returned: false, requestedAt: Date.now() });
      return true;
    });
    if (ok) toast("Отправлено Деду Морозу на проверку 🎅");
  },
  async "shop-order"(el) {
    const gift = state.gifts.find((g) => g.id === el.dataset.id);
    if (!gift) return;
    const ok = await confirmDialog("Заказать подарок?", `${gift.emoji || "🎁"} ${gift.title} — ${gift.price} ❄`, { ok: "Заказать" });
    if (!ok) return;
    await run(async () => {
      await db.placeOrder(state.session.userId, gift);
      toast("Заказ отправлен Деду Морозу 🎁");
      state.tab = "orders"; render();
    });
  },

  /* Дед Мороз: проверка */
  async "task-approve"(el) {
    const ok = await run(async () => { await db.approveTask(el.dataset.id); return true; });
    if (ok) toast("Снежинки начислены ❄");
  },
  "task-return"(el) { return run(() => db.updateDoc("tasks", el.dataset.id, { status: "open", returned: true })); },
  "order-ready"(el) { return run(() => db.updateDoc("orders", el.dataset.id, { status: "ready" })); },
  "order-delivered"(el) { return run(() => db.updateDoc("orders", el.dataset.id, { status: "delivered", deliveredAt: Date.now() })); },
  async "order-cancel"(el) {
    if (!(await confirmDialog("Отменить заказ?", "Снежинки вернутся сестре.", { ok: "Отменить заказ", danger: true }))) return;
    await run(() => db.refundOrder(el.dataset.id));
  },

  /* Дед Мороз: задания */
  "task-new"() {
    openModal({
      title: "Новое задание",
      fields: [
        { name: "title", label: "Что нужно сделать", placeholder: "Например, помыть посуду" },
        { name: "reward", label: "Награда, ❄", type: "number", value: 5, min: 1, max: 9999 },
        { name: "whom", label: "Кому", type: "select", options: sisterOptions, value: "both" },
      ],
      submit: "Создать",
      onSubmit: async ({ title, reward, whom }) => {
        title = title.trim(); reward = Math.round(Number(reward));
        if (!title) return "Напиши, что нужно сделать";
        if (!(reward >= 1 && reward <= 9999)) return "Награда — от 1 до 9999";
        const ids = whom === "both" ? SISTERS.map((s) => s.id) : [whom];
        for (const userId of ids) {
          await db.addDoc("tasks", { title, reward, userId, status: "open", createdAt: Date.now() });
        }
      },
    });
  },
  async "task-delete"(el) {
    if (!(await confirmDialog("Удалить задание?", "", { ok: "Удалить", danger: true }))) return;
    await run(() => db.deleteDoc("tasks", el.dataset.id));
  },
  async "tasks-clear"() {
    if (!(await confirmDialog("Убрать выполненные?", "Они пропадут из списков. Снежинки останутся у сестёр.", { ok: "Убрать" }))) return;
    await run(async () => {
      for (const t of state.tasks.filter((t) => t.status === "done")) await db.deleteDoc("tasks", t.id);
    });
  },

  /* Дед Мороз: подарки */
  "gift-new": () => giftForm(null),
  "gift-edit": (el) => giftForm(state.gifts.find((g) => g.id === el.dataset.id)),
  async "gift-delete"(el) {
    if (!(await confirmDialog("Удалить подарок из каталога?", "Уже сделанные заказы останутся.", { ok: "Удалить", danger: true }))) return;
    await run(() => db.deleteDoc("gifts", el.dataset.id));
  },

  /* Дед Мороз: сёстры */
  "bal-adjust"(el) {
    const u = userById(el.dataset.id);
    openModal({
      title: `Баланс: ${u.name}`,
      text: `Сейчас ❄ ${u.balance}. Введи, на сколько изменить: плюс — добавить, минус — забрать.`,
      fields: [{ name: "delta", label: "Изменение, ❄", type: "number", value: 10, min: -9999, max: 9999 }],
      submit: "Применить",
      onSubmit: async ({ delta }) => {
        delta = Math.round(Number(delta));
        if (!delta || Math.abs(delta) > 9999) return "Введи число от −9999 до 9999, кроме нуля";
        await db.adjustBalance(u.id, delta);
      },
    });
  },
  "change-pin"() {
    openModal({
      title: "Новый PIN-код",
      fields: [{ ...pinField("Новый PIN"), name: "pin" }, { ...pinField("Повтори"), name: "pin2" }],
      onSubmit: async ({ pin, pin2 }) => {
        if (!validPin(pin)) return "PIN — от 4 до 8 цифр";
        if (pin !== pin2) return "PIN-коды не совпали";
        await db.updateDoc("config", "app", { pinHash: await hashPin(pin) });
        toast("PIN изменён");
      },
    });
  },
};

function giftForm(gift) {
  openModal({
    title: gift ? "Изменить подарок" : "Новый подарок",
    fields: [
      { name: "emoji", label: "Значок (эмодзи)", value: gift?.emoji || "🎁", maxlength: 4 },
      { name: "title", label: "Название", value: gift?.title || "", placeholder: "Например, вечер кино" },
      { name: "price", label: "Цена, ❄", type: "number", value: gift?.price ?? 20, min: 1, max: 9999 },
    ],
    submit: gift ? "Сохранить" : "Добавить",
    onSubmit: async ({ emoji, title, price }) => {
      title = title.trim(); price = Math.round(Number(price));
      if (!title) return "Напиши название";
      if (!(price >= 1 && price <= 9999)) return "Цена — от 1 до 9999";
      const data = { emoji: emoji.trim() || "🎁", title, price };
      if (gift) await db.updateDoc("gifts", gift.id, data); else await db.addDoc("gifts", data);
    },
  });
}

document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-action]");
  if (!el || el.disabled) return;
  const fn = actions[el.dataset.action];
  if (fn) fn(el);
});

/* ───────── запуск ───────── */

async function boot() {
  state.demo = isDemo;
  startSnow();
  render();
  const slowTimer = setTimeout(() => { state.slow = true; render(); }, 8000);
  try {
    db = await getBackend();
  } catch (e) {
    console.error(e);
    state.fatal = e?.code === "auth/operation-not-allowed" || e?.code === "auth/admin-restricted-operation"
      ? "В Firebase не включён анонимный вход (Authentication → Sign-in method → Anonymous)."
      : "Не удалось подключиться к базе Firebase. Проверь интернет и настройки в src/config.js.";
    render(); return;
  }
  for (const col of ["config", "users", "tasks", "gifts", "orders"]) {
    db.watch(col, (rows) => {
      state[col] = rows; state.loaded[col] = true;
      if (state.loaded.config && state.loaded.users) clearTimeout(slowTimer);
      restoreSession(); render();
    }, (err) => {
      console.error(err);
      state.fatal = "Нет доступа к базе. Проверь правила Firestore (см. README, шаг 1).";
      render();
    });
  }
}

let restored = false;
function restoreSession() {
  if (restored || !state.loaded.config || !state.loaded.users) return;
  restored = true;
  try {
    const s = JSON.parse(localStorage.getItem("dm_session"));
    if (s?.role === "sister" && SISTERS.some((x) => x.id === s.userId) && isSetUp()) {
      state.session = s; state.tab = "tasks";
    }
  } catch {}
}

boot();
