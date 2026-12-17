// Главный файл: вход, подписка на данные, обработка нажатий.
//
// Договорённости с views.js:
//  - кнопки:   data-action="имя" (+ data-id, data-tab, data-who, data-user)
//  - формы:    <form data-form="имя"> внутри окна
//  - отсчёт:   <span data-countdown="время в мс">
//  - ошибка в окне: <div id="modal-error">
import "./style.css";
import { state, setState, subscribe } from "./state.js";
import * as db from "./data/index.js";
import { SANTA, SISTERS, EXAMPLE_TASKS, EXAMPLE_GIFTS } from "./config.js";
import { toast, fromChelInput, fmtCountdown } from "./ui.js";
import { renderApp, renderModal } from "./views.js";

const appRoot = document.getElementById("app");
const modalRoot = document.getElementById("modal");

// ---------- Отрисовка ----------

let lastModal = null;
let queued = false;

function render() {
  const y = window.scrollY;
  appRoot.innerHTML = renderApp(state);
  window.scrollTo(0, y);
  // Окно перерисовываем только когда оно открылось или сменилось,
  // иначе пропадёт то, что человек уже набрал.
  if (state.modal !== lastModal) {
    lastModal = state.modal;
    modalRoot.innerHTML = renderModal(state);
    const first = modalRoot.querySelector("input, textarea");
    if (first) first.focus();
  }
}

function schedule() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    render();
  });
}

subscribe(schedule);

// ---------- Вспомогательное ----------

function onErr(err) {
  console.error(err);
}

function msg(err) {
  const code = (err && err.code) || "";
  if (
    code === "auth/invalid-credential" ||
    code === "auth/wrong-password" ||
    code === "auth/user-not-found" ||
    code === "auth/invalid-login-credentials"
  ) {
    return "Неверный пароль";
  }
  if (code === "auth/too-many-requests") return "Слишком много попыток. Подождите немного";
  if (code === "auth/network-request-failed") return "Нет интернета";
  if (code === "permission-denied" || code === "firestore/permission-denied") {
    return "Нет доступа";
  }
  if (code.startsWith("auth/")) return "Не удалось войти";
  return (err && err.message) || "Что-то пошло не так";
}

function showModalError(text) {
  const el = document.getElementById("modal-error");
  if (el) el.textContent = text;
  else toast(text);
}

function openModal(m) {
  setState({ modal: m });
}

function closeModal() {
  setState({ modal: null });
}

function num(v) {
  return Number(String(v).replace(",", "."));
}

// ---------- Магазин: открыт или нет ----------

function computeShopOpen() {
  const s = state.shop || {};
  return !!(s.open || (s.opensAt && Date.now() >= s.opensAt));
}

function refreshShopOpen() {
  const open = computeShopOpen();
  if (open === !!state.shopOpen) return;
  setState({ shopOpen: open });
  if (state.user && state.user.role === "sister") syncSecrets();
}

// ---------- Подписки ----------

let unsubs = [];
let secretUnsubs = [];

function stopSecrets() {
  secretUnsubs.forEach((f) => f());
  secretUnsubs = [];
}

function stopAll() {
  unsubs.forEach((f) => f());
  unsubs = [];
  stopSecrets();
}

// Сёстры читают названия подарков только когда магазин открыт
function syncSecrets() {
  stopSecrets();
  if (!state.shopOpen || !state.user) {
    setState({ giftSecrets: [] });
    return;
  }
  const uid = state.user.id;
  let a = [];
  let b = [];
  const push = () => setState({ giftSecrets: [...a, ...b] });
  secretUnsubs.push(
    db.watch("giftSecrets", [["ownerId", "==", "all"]], (l) => { a = l; push(); }, onErr)
  );
  secretUnsubs.push(
    db.watch("giftSecrets", [["ownerId", "==", uid]], (l) => { b = l; push(); }, onErr)
  );
}

function startSession(u) {
  stopAll();
  setState({
    user: u,
    tab: u.role === "santa" ? "check" : "tasks",
    modal: null,
    error: "",
    shop: { open: false, opensAt: null, openedAt: null },
    shopOpen: false,
    users: [],
    tasks: [],
    gifts: [],
    giftSecrets: [],
    orders: [],
    ideas: [],
  });

  unsubs.push(
    db.watchDoc("config", "shop", (d) => {
      setState({ shop: d || { open: false, opensAt: null, openedAt: null } });
      refreshShopOpen();
    }, onErr)
  );

  if (u.role === "santa") {
    unsubs.push(db.watch("users", [], (l) => setState({ users: l }), onErr));
    unsubs.push(db.watch("tasks", [], (l) => setState({ tasks: l }), onErr));
    unsubs.push(db.watch("gifts", [], (l) => setState({ gifts: l }), onErr));
    unsubs.push(db.watch("giftSecrets", [], (l) => setState({ giftSecrets: l }), onErr));
    unsubs.push(db.watch("orders", [], (l) => setState({ orders: l }), onErr));
    unsubs.push(db.watch("ideas", [], (l) => setState({ ideas: l }), onErr));
    setupWorkshop();
  } else {
    const mine = [["userId", "==", u.id]];
    unsubs.push(
      db.watchDoc("users", u.id, (d) => setState({ users: d ? [d] : [] }), onErr)
    );
    unsubs.push(db.watch("tasks", mine, (l) => setState({ tasks: l }), onErr));
    unsubs.push(db.watch("orders", mine, (l) => setState({ orders: l }), onErr));
    unsubs.push(db.watch("ideas", mine, (l) => setState({ ideas: l }), onErr));
    unsubs.push(db.watch("gifts", [], (l) => setState({ gifts: l }), onErr));
    refreshShopOpen();
  }
}

// ---------- Первая настройка (при входе Деда Мороза) ----------

async function setupWorkshop() {
  try {
    // 1. Сёстры: профили, убрать старый PIN
    for (const s of SISTERS) {
      const u = await db.getOne("users", s.id);
      if (!u) {
        await db.setDoc("users", s.id, { name: s.name, balance: 0 });
      } else {
        if (u.pinHash !== undefined) await db.removeField("users", s.id, "pinHash");
        if (!u.name) await db.mergeDoc("users", s.id, { name: s.name });
        if (typeof u.balance !== "number") await db.mergeDoc("users", s.id, { balance: 0 });
      }
    }

    // 2. Подарки из старого формата переносим в новый
    const oldGifts = (await db.getAll("gifts")).filter((g) => g.title !== undefined);
    for (const g of oldGifts) await db.migrateGift(g);

    // 3. Задания без хозяйки раздаём обеим сёстрам
    const tasks = await db.getAll("tasks");
    for (const t of tasks.filter((x) => !x.userId)) {
      for (const s of SISTERS) {
        await db.addDoc("tasks", {
          userId: s.id,
          title: t.title || "",
          description: t.description || "",
          reward: Number(t.reward) || 0,
          emoji: t.emoji || "⭐",
          status: "open",
          createdAt: Date.now(),
        });
      }
      await db.deleteDoc("tasks", t.id);
    }

    // 4. Примеры (только самый первый раз)
    const appDoc = await db.getOne("config", "app");
    if (!appDoc) {
      if (!tasks.length) {
        for (const s of SISTERS) {
          for (const ex of EXAMPLE_TASKS) {
            await db.addDoc("tasks", {
              ...ex,
              userId: s.id,
              status: "open",
              createdAt: Date.now(),
            });
          }
        }
      }
      const gifts = await db.getAll("gifts");
      if (!gifts.length) {
        for (const ex of EXAMPLE_GIFTS) await db.saveGift({ ...ex, ownerId: "all" });
      }
      await db.setDoc("config", "app", { version: 1, createdAt: Date.now() });
    }

    // 5. Настройки магазина
    const shop = await db.getOne("config", "shop");
    if (!shop) {
      await db.setDoc("config", "shop", { open: false, opensAt: null, openedAt: null });
    }
  } catch (err) {
    console.error(err);
    toast("Настройка не завершилась: " + msg(err));
  }
}

// ---------- Вход ----------

db.onAuth((fu) => {
  if (!fu) {
    stopAll();
    setState({
      ready: true,
      user: null,
      tab: null,
      modal: null,
      shopOpen: false,
      users: [],
      tasks: [],
      gifts: [],
      giftSecrets: [],
      orders: [],
      ideas: [],
    });
    return;
  }
  const email = (fu.email || "").toLowerCase();
  let u = null;
  if (email === SANTA.email) {
    u = { role: "santa", id: "santa", name: SANTA.name, email };
  } else {
    const s = SISTERS.find((x) => x.email === email);
    if (s) u = { role: "sister", id: s.id, name: s.name, email };
  }
  if (!u) {
    // Старый анонимный вход или чужой аккаунт
    db.signOut();
    return;
  }
  setState({ ready: true });
  startSession(u);
});

// ---------- Кнопки ----------

const actions = {
  tab(d) {
    setState({ tab: d.tab });
  },
  "close-modal"(d, e, el) {
    if (e.target !== el && !el.matches("button")) return;
    closeModal();
  },
  "login-as"(d) {
    openModal({ type: "login", who: d.who });
  },
  async logout() {
    await db.signOut();
  },

  // --- Дед Мороз: задания ---
  "new-task"() {
    openModal({ type: "task" });
  },
  async "delete-task"(d) {
    if (!confirm("Удалить задание?")) return;
    await db.deleteDoc("tasks", d.id);
  },
  "approve-task"(d) {
    openModal({ type: "reward", taskId: d.id });
  },
  async "return-task"(d) {
    await db.updateDoc("tasks", d.id, { status: "open" });
    toast("Задание возвращено");
  },

  // --- Дед Мороз: подарки ---
  "new-gift"() {
    openModal({ type: "gift", gift: null });
  },
  "edit-gift"(d) {
    const g = state.giftSecrets.find((x) => x.id === d.id);
    if (g) openModal({ type: "gift", gift: g });
  },
  async "delete-gift"(d) {
    if (!confirm("Удалить подарок?")) return;
    await db.deleteGift(d.id);
  },

  // --- Дед Мороз: идеи ---
  "approve-idea"(d) {
    openModal({ type: "price", ideaId: d.id });
  },
  async "reject-idea"(d) {
    const idea = state.ideas.find((x) => x.id === d.id);
    if (!idea) return;
    if (!confirm("Отклонить идею?")) return;
    await db.rejectIdea(idea);
  },

  // --- Дед Мороз: заказы ---
  async "order-ready"(d) {
    await db.updateDoc("orders", d.id, { status: "ready" });
  },
  async "order-delivered"(d) {
    await db.updateDoc("orders", d.id, { status: "delivered" });
  },
  async "order-cancel"(d) {
    const o = state.orders.find((x) => x.id === d.id);
    if (!o) return;
    if (!confirm("Отменить заказ и вернуть снежинки?")) return;
    await db.refundOrder(o);
    toast("Заказ отменён, снежинки возвращены");
  },

  // --- Дед Мороз: магазин ---
  "shop-timer"() {
    openModal({ type: "timer" });
  },
  async "clear-timer"() {
    await db.mergeDoc("config", "shop", { opensAt: null });
  },
  async "open-shop"() {
    const s = state.shop || {};
    const early = s.opensAt && Date.now() < s.opensAt;
    const q = early
      ? "Таймер ещё не закончился. Точно открыть раньше срока?"
      : "Открыть магазин для сестёр?";
    if (!confirm(q)) return;
    await db.mergeDoc("config", "shop", { open: true, openedAt: Date.now() });
    toast("Магазин открыт 🎄");
  },
  async "close-shop"() {
    if (!confirm("Закрыть магазин? Сёстры снова увидят только цены.")) return;
    await db.mergeDoc("config", "shop", { open: false, opensAt: null });
  },

  // --- Дед Мороз: сёстры ---
  adjust(d) {
    openModal({ type: "adjust", userId: d.user });
  },

  // --- Сёстры ---
  async "submit-task"(d) {
    await db.updateDoc("tasks", d.id, { status: "pending", submittedAt: Date.now() });
    toast("Отправлено на проверку");
  },
  async buy(d) {
    const g = state.giftSecrets.find((x) => x.id === d.id);
    if (!g) return;
    const me = state.users[0];
    const balance = (me && me.balance) || 0;
    if (balance < g.price) {
      toast("Не хватает снежинок");
      return;
    }
    if (!confirm(`Заказать «${g.title}» за ${g.price} ❄?`)) return;
    await db.placeOrder(state.user.id, g);
    toast("Заказ отправлен Деду Морозу 🎁");
  },
  "new-idea"() {
    openModal({ type: "idea" });
  },
};

let busy = false;
document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-action]");
  if (!el) return;
  const fn = actions[el.dataset.action];
  if (!fn || busy) return;
  busy = true;
  try {
    await fn(el.dataset, e, el);
  } catch (err) {
    console.error(err);
    toast(msg(err));
  } finally {
    busy = false;
  }
});

// ---------- Формы в окнах ----------

const forms = {
  async login(f) {
    const who = state.modal.who;
    const email =
      who === "santa" ? SANTA.email : SISTERS.find((s) => s.id === who).email;
    await db.signIn(email, f.password || "");
    return false; // окно закроется само после входа
  },

  async task(f) {
    const title = (f.title || "").trim();
    const reward = num(f.reward);
    if (!title) throw new Error("Напишите название");
    if (!(reward >= 0 && reward <= 100000)) throw new Error("Награда указана неверно");
    const ids = f.userId === "both" ? SISTERS.map((s) => s.id) : [f.userId];
    for (const id of ids) {
      await db.addDoc("tasks", {
        userId: id,
        title,
        description: (f.description || "").trim(),
        reward,
        emoji: (f.emoji || "").trim() || "⭐",
        status: "open",
        createdAt: Date.now(),
      });
    }
    toast("Задание добавлено");
  },

  async gift(f) {
    const title = (f.title || "").trim();
    const price = num(f.price);
    if (!title) throw new Error("Напишите название");
    if (!(price > 0)) throw new Error("Цена должна быть больше нуля");
    const old = state.modal.gift;
    await db.saveGift({
      id: old ? old.id : null,
      title,
      description: (f.description || "").trim(),
      emoji: (f.emoji || "").trim() || "🎁",
      price,
      ownerId: "all",
    });
    toast("Подарок сохранён");
  },

  async idea(f) {
    const title = (f.title || "").trim();
    if (!title) throw new Error("Напишите, что хотите");
    await db.addDoc("ideas", {
      userId: state.user.id,
      title,
      description: (f.description || "").trim(),
      status: "pending",
      createdAt: Date.now(),
    });
    toast("Идея отправлена Деду Морозу 💡");
  },

  async reward(f) {
    const task = state.tasks.find((t) => t.id === state.modal.taskId);
    if (!task) throw new Error("Задание не найдено");
    const r = num(f.reward);
    if (!(r >= 0 && r <= 100000)) throw new Error("Награда указана неверно");
    await db.approveTask(task, r);
    toast("Награда начислена ❄");
  },

  async price(f) {
    const idea = state.ideas.find((i) => i.id === state.modal.ideaId);
    if (!idea) throw new Error("Идея не найдена");
    const p = num(f.price);
    if (!(p > 0)) throw new Error("Цена должна быть больше нуля");
    await db.approveIdea(idea, p);
    toast("Идея одобрена");
  },

  async timer(f) {
    const ts = fromChelInput(f.when);
    if (!ts) throw new Error("Выберите дату и время");
    await db.mergeDoc("config", "shop", { opensAt: ts });
    toast("Таймер сохранён");
  },

  async adjust(f) {
    const d = num(f.delta);
    if (!d) throw new Error("Введите число, например 5 или -5");
    await db.adjustBalance(state.modal.userId, d);
    toast("Баланс изменён");
  },
};

document.addEventListener("submit", async (e) => {
  const form = e.target.closest("form[data-form]");
  if (!form) return;
  e.preventDefault();
  const fn = forms[form.dataset.form];
  if (!fn) return;
  const data = Object.fromEntries(new FormData(form));
  const btn = form.querySelector("button[type=submit]");
  if (btn) btn.disabled = true;
  try {
    const result = await fn(data);
    if (result !== false) closeModal();
  } catch (err) {
    console.error(err);
    showModalError(msg(err));
  } finally {
    if (btn) btn.disabled = false;
  }
});

// ---------- Секундный таймер: обратный отсчёт и открытие по времени ----------

setInterval(() => {
  document.querySelectorAll("[data-countdown]").forEach((el) => {
    el.textContent = fmtCountdown(Number(el.dataset.countdown) - Date.now());
  });
  refreshShopOpen();
}, 1000);

schedule();
