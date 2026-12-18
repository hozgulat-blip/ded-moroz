```js
// Главный файл: вход, подписки на данные, обработка нажатий.
import "./style.css";
import { state, setState, subscribe } from "./state.js";
import * as db from "./data/index.js";
import { SANTA, SISTERS } from "./config.js";
import { renderApp, renderModal } from "./views.js";
import {
  now, setServerOffset, dayOf, phase, blockWindow, KINDS, KIND_ORDER,
  fromChelInput, fmtCountdown, fmtClock, toast, compressImage, HINT_COST,
} from "./ui.js";

// ---------- Куда рисуем ----------
const appEl = document.getElementById("app") ||
  document.body.appendChild(Object.assign(document.createElement("div"), { id: "app" }));
let modalEl = document.getElementById("modal-root");
if (!modalEl) {
  modalEl = document.createElement("div");
  modalEl.id = "modal-root";
  document.body.appendChild(modalEl);
}

const EMPTY = {
  tab: null, users: [], tasks: [], gifts: [], giftSecrets: [], orders: [], ideas: [],
  items: [], blocks: [], penalties: [], hints: {}, drafts: {},
  shop: { open: false, opensAt: null, openedAt: null }, shopOpen: false,
  clockOk: false, modal: null, error: "",
};

let unsubs = [];
let secretsUnsub = null;
let secretsRetryAt = 0;
let loaded = { items: false, blocks: false, penalties: false };
let currentUid = null;
const kept = {};            // что набрано в полях (чтобы не терялось при обновлении экрана)
const errShown = {};
const penaltyBusy = new Set();
const hintLoading = new Set();

// ---------- Ошибки ----------
const bad = (t) => Object.assign(new Error(t), { friendly: true });
function msg(e) {
  if (e && e.friendly) return e.message;
  const c = String((e && (e.code || e.message)) || e);
  if (/permission/i.test(c)) return "Нет доступа (проверьте правила Firestore)";
  if (/not-enough/.test(c)) return "Не хватает снежинок ❄";
  if (/already/.test(c)) return "Это уже сделано";
  if (/invalid-credential|wrong-password|user-not-found|invalid-login/.test(c)) return "Неверный пароль";
  if (/too-many/.test(c)) return "Слишком много попыток, подождите";
  if (/network|unavailable|offline/i.test(c)) return "Нет связи с интернетом";
  return "Ошибка: " + c;
}
let busy = false;
async function run(fn, okText) {
  if (busy) return;
  busy = true;
  try {
    const r = await fn();
    if (r !== false && okText) toast(okText);
  } catch (e) {
    console.error(e);
    toast(msg(e));
  } finally {
    busy = false;
  }
}

// ---------- Рисование ----------
let lastModal = null;
let lastSig = "";
function phaseSig(t) {
  const day = dayOf(t);
  return day + KIND_ORDER.map((k) => phase(day, k, t)[0]).join("");
}
function restoreKept(root) {
  root.querySelectorAll("[data-keep]").forEach((el) => {
    const v = kept[el.dataset.keep];
    if (v !== undefined) el.value = v;
  });
}
function render() {
  const a = document.activeElement;
  const keepId = a && a.dataset && a.dataset.keep && appEl.contains(a) ? a.dataset.keep : null;
  const s1 = keepId ? a.selectionStart : null;
  const s2 = keepId ? a.selectionEnd : null;
  appEl.innerHTML = renderApp();
  restoreKept(appEl);
  if (keepId) {
 const el = appEl.querySelector('[data-keep="' + keepId + '"]');
    if (el) {
      el.focus();
      try { el.setSelectionRange(s1, s2); } catch (e) { /* не страшно */ }
    }
  }
  if (state.modal !== lastModal) {
    lastModal = state.modal;
    modalEl.innerHTML = renderModal();
  }
  lastSig = state.user ? phaseSig(now()) : "";
}
subscribe(render);

// ---------- Серверное время ----------
async function syncClockSafe() {
  if (!currentUid) return;
  try {
    const off = await Promise.race([
      db.syncClock(currentUid),
      new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 8000)),
    ]);
    setServerOffset(off);
    setState({ clockOk: true });
  } catch (e) {
    console.warn("clock", e);
  }
}

// ---------- Магазин ----------
function refreshShopOpen() {
  const s = state.shop || {};
  const open = !!s.open || (!!s.opensAt && now() >= s.opensAt);
  if (open !== state.shopOpen) setState({ shopOpen: open });
  syncSecrets();
}
function syncSecrets() {
  const u = state.user;
  const want = u && (u.role === "santa" || state.shopOpen);
  if (want && !secretsUnsub && Date.now() >= secretsRetryAt) {
    secretsUnsub = db.watch("giftSecrets", [], (l) => setState({ giftSecrets: l }), () => {
      if (secretsUnsub) secretsUnsub();
      secretsUnsub = null;
      secretsRetryAt = Date.now() + 4000;
    });
  } else if (!want && secretsUnsub) {
    secretsUnsub();
    secretsUnsub = null;
    setState({ giftSecrets: [] });
  }
}

// ---------- Штрафы ----------
function checkPenalties() {
  const u = state.user;
  if (!u || !state.clockOk || !(loaded.items && loaded.blocks && loaded.penalties)) return;
  const t = now();
  const groups = {};
  state.items.forEach((it) => {
    if (it.createdAt == null || t < it.closesAt) return; // окно ещё не закончилось
    if (it.createdAt >= it.opensAt) return;             // создано уже после начала окна
    groups[`${it.userId}_${it.day}_${it.kind}`] = it;
  });
  Object.keys(groups).forEach((key) => {
    if (state.blocks.some((b) => b.id === key)) return;
    if (state.penalties.some((p) => p.id === key)) return;
    if (penaltyBusy.has(key)) return;
    penaltyBusy.add(key);
    const it = groups[key];
    db.applyPenalty(it.userId, it.day, it.kind)
      .catch((e) => console.warn("penalty", e))
      .finally(() => penaltyBusy.delete(key));
  });
}
function checkNotices() {
  const u = state.user;
  if (!u || u.role !== "sister" || state.modal) return;
  if (state.penalties.some((p) => p.userId === u.id && !p.seen)) {
    setState({ modal: { type: "penalty", sticky: true } });
  }
}
function loadHints() {
  if (!state.user || state.user.role !== "sister") return;
  state.items.forEach((i) => {
    if (i.hintBought && state.hints[i.id] === undefined && !hintLoading.has(i.id)) {
      hintLoading.add(i.id);
      db.getOne("hints", i.id)
        .then((h) => setState({ hints: { ...state.hints, [i.id]: h ? h.text : "" } }))
        .catch(() => {})
        .finally(() => hintLoading.delete(i.id));
    }
  });
}
function afterData() {
  checkPenalties();
  checkNotices();
  loadHints();
}
function dataError(col, e) {
  if (errShown[col]) return;
  errShown[col] = true;
  toast("Нет доступа к данным: " + col);
}

// ---------- Сессия ----------
function stopSession() {
  unsubs.forEach((f) => f());
  unsubs = [];
  if (secretsUnsub) secretsUnsub();
  secretsUnsub = null;
  loaded = { items: false, blocks: false, penalties: false };
}
async function setupWorkshop() {
  try {
    for (const s of SISTERS) {
      const u = await db.getOne("users", s.id);
      if (!u) await db.setDoc("users", s.id, { name: s.name, balance: 0 });
    }
  } catch (e) {
    console.warn("setup", e);
  }
}
function startSession(user, fbUser) {
  currentUid = fbUser.uid;
  loaded = { items: false, blocks: false, penalties: false };
  setState({
    ...EMPTY, user, ready: true,
    tab: user.role === "santa" ? "check" : "today",
    modal: user.role === "sister" ? { type: "warn", sticky: true } : null,
  });
  syncClockSafe();
  if (user.role === "santa") setupWorkshop();
  const mine = user.role === "sister" ? [["userId", "==", user.id]] : [];
  const sub = (col, filters, key) =>
    unsubs.push(db.watch(col, filters, (l) => {
      if (key in loaded) loaded[key] = true;
      setState({ [key]: l });
      afterData();
    }, (e) => dataError(col, e)));
  sub("users", [], "users");
  sub("tasks", [], "tasks");
  sub("gifts", [], "gifts");
  sub("orders", mine, "orders");
  sub("ideas", mine, "ideas");
  sub("items", mine, "items");
  sub("blocks", mine, "blocks");
  sub("penalties", mine, "penalties");
  unsubs.push(db.watchDoc("config", "shop", (d) => {
    setState({ shop: d || { open: false, opensAt: null, openedAt: null } });
    refreshShopOpen();
  }, (e) => dataError("config", e)));
  if (user.role === "santa") {
    unsubs.push(db.watch("hints", [], (l) => {
      const m = {};
      l.forEach((h) => { m[h.id] = h.text; });
      setState({ hints: m });
    }, (e) => dataError("hints", e)));
  }
}

db.onAuth((fbUser) => {
  stopSession();
  if (!fbUser) {
    currentUid = null;
    setState({ ...EMPTY, user: null, ready: true });
    return;
  }
  const email = (fbUser.email || "").toLowerCase();
  let user = null;
  if (email === SANTA.email) {
    user = { role: "santa", id: "santa", name: SANTA.name, email };
  } else {
    const s = SISTERS.find((x) => x.email === email);
    if (s) user = { role: "sister", id: s.id, name: s.name, email };
  }
  if (!user) {
    db.signOut();
    return;
  }
  startSession(user, fbUser);
});

// ---------- Секундный таймер ----------
setInterval(() => {
  const t = now();
  document.querySelectorAll("[data-countdown]").forEach((el) => {
    el.textContent = fmtCountdown(Number(el.dataset.countdown) - t);
  });
  document.querySelectorAll("[data-clock]").forEach((el) => { el.textContent = fmtClock(t); });
  if (state.user) {
    refreshShopOpen();
    if (phaseSig(t) !== lastSig) {
      render();
      checkPenalties();
    }
  }
}, 1000);
setInterval(checkPenalties, 20000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) syncClockSafe(); });

// ---------- Нажатия ----------
const findItem = (id) => state.items.find((i) => i.id === id);
const closeModal = () => { setState({ modal: null }); checkNotices(); };

const actions = {
  tab: (d) => { setState({ tab: d.tab }); window.scrollTo(0, 0); },
  logout: () => db.signOut(),
  closeModal,
  ackWarn: closeModal,
  dismissPenalty: () => {
    const u = state.user;
    state.penalties.filter((p) => p.userId === u.id && !p.seen)
      .forEach((p) => db.updateDoc("penalties", p.id, { seen: true }).catch(() => {}));
    setState({ modal: null });
  },

  // ----- сестра -----
  startBlock: (d) => run(async () => {
    const day = dayOf();
    if (phase(day, d.kind) !== "open") throw bad("Сейчас это окно закрыто");
    const w = blockWindow(day, d.kind);
    await db.startBlock(state.user.id, day, d.kind, w.opensAt, w.closesAt);
  }),
  answerTest: (d) => run(async () => {
    const it = findItem(d.id);
    const el = document.querySelector(`[data-keep="ans_${d.id}"]`);
    const text = ((el && el.value) || kept["ans_" + d.id] || "").trim();
    if (!text) throw bad("Сначала напишите ответ");
    if (phase(it.day, "test") !== "open") throw bad("Время теста вышло");
    if (!confirm("Отправить ответ? Изменить его потом будет нельзя.")) return false;
    await db.answerTest(it.id, text, now());
    delete kept["ans_" + d.id];
  }, "Ответ отправлен ✅"),
  buyHint: (d) => run(async () => {
    if (!confirm(`Купить подсказку за ${HINT_COST} ❄?`)) return false;
    await db.buyHint(d.id);
  }, "Подсказка куплена 💡"),
  pickQuiz: (d) => run(async () => {
    const it = findItem(d.id);
    if (phase(it.day, "quiz") !== "open") throw bad("Время викторины вышло");
    if (!confirm("Выбрать этот ответ? Изменить нельзя.")) return false;
    const ok = await db.answerQuiz(it.id, Number(d.idx), now());
    toast(ok ? `Верно! +${it.reward} ❄` : "Неверно 😔");
    return false;
  }),
  removePhoto: (d) => {
    const cur = [...(state.drafts[d.id] || [])];
    cur.splice(Number(d.idx), 1);
    setState({ drafts: { ...state.drafts, [d.id]: cur } });
  },
  submitTask: (d) => run(async () => {
    const it = findItem(d.id);
    const photos = state.drafts[d.id] || [];
    if (!photos.length) throw bad("Добавьте хотя бы одно фото");
    if (phase(it.day, "task") !== "open") throw bad("Время задания вышло");
    if (!confirm("Отправить на проверку?")) return false;
    await db.submitTask(it, photos, now());
    const dr = { ...state.drafts };
    delete dr[d.id];
    setState({ drafts: dr });
  }, "Отправлено на проверку ✅"),
  doTask: (d) => run(async () => {
    if (!confirm("Отметить дело сделанным?")) return false;
    await db.updateDoc("tasks", d.id, { status: "wait", doneBy: state.user.id });
  }, "Отправлено на проверку ✅"),
  newIdea: () => setState({ modal: { type: "idea" } }),
  orderGift: (d) => run(async () => {
    const g = state.gifts.find((x) => x.id === d.id);
    const s = state.giftSecrets.find((x) => x.id === d.id) || {};
    const name = s.name || s.title || g.name || "Подарок";
    if (!confirm(`Заказать «${name}» за ${g.price} ❄?`)) return false;
    await db.placeOrder(state.user.id, g, name);
  }, "Заказано! 🎁"),

  // ----- Дед Мороз -----
  reviewTest: (d) => run(() => db.reviewItem(d.id, d.ok === "1"), "Готово"),
  openTaskReview: async (d) => {
    setState({ modal: { type: "taskReview", id: d.id, photos: null } });
    try {
      const photos = await db.getAll("photos", [["itemId", "==", d.id]]);
      if (state.modal && state.modal.id === d.id) {
        setState({ modal: { type: "taskReview", id: d.id, photos } });
      }
    } catch (e) {
      toast(msg(e));
    }
  },
  rejectTask: (d) => run(async () => {
    await db.reviewItem(d.id, false);
    setState({ modal: null });
  }, "Отклонено"),
  approveOld: (d) => run(() => db.approveTask(state.tasks.find((t) => t.id === d.id)), "Принято ✅"),
  rejectOld: (d) => run(() => db.rejectTask(d.id), "Отклонено"),
  rejectIdea: (d) => run(() => db.rejectIdea(d.id), "Отклонено"),
  newItem: () => setState({ modal: { type: "newItem" } }),
  deleteItem: (d) => run(async () => {
    if (!confirm("Удалить это?")) return false;
    await db.deleteItemFull(findItem(d.id));
  }, "Удалено"),
  newPTask: () => setState({ modal: { type: "ptask" } }),
  deleteTask: (d) => run(async () => {
    if (!confirm("Удалить это дело?")) return false;
    await db.deleteDoc("tasks", d.id);
  }, "Удалено"),
  openGift: (d) => setState({ modal: { type: "gift", id: d.id || null } }),
  deleteGift: (d) => run(async () => {
    if (!confirm("Удалить подарок?")) return false;
    await db.deleteGift(d.id);
  }, "Удалено"),
  openShopNow: () => run(async () => {
    if (!confirm("Открыть магазин прямо сейчас?")) return false;
    await db.mergeDoc("config", "shop", { open: true, openedAt: now() });
  }, "Магазин открыт 🎄"),
  closeShop: () => run(async () => {
    if (!confirm("Закрыть магазин и сбросить таймер?")) return false;
    await db.mergeDoc("config", "shop", { open: false, opensAt: null, openedAt: null });
  }, "Магазин закрыт"),
  doneOrder: (d) => run(() => db.updateDoc("orders", d.id, { status: "done" }), "Отмечено"),
  refundOrder: (d) => run(async () => {
    if (!confirm("Вернуть снежинки за этот заказ?")) return false;
    await db.refundOrder(state.orders.find((o) => o.id === d.id));
  }, "Снежинки возвращены"),
  openBalance: (d) => setState({ modal: { type: "balance", userId: d.id } }),
};

document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-action]");
  if (el && !el.disabled) {
    const fn = actions[el.dataset.action];
    if (fn) fn(el.dataset, el, e);
    return;
  }
  if (e.target.classList && e.target.classList.contains("overlay") && state.modal && !state.modal.sticky) {
    closeModal();
  }
});

document.addEventListener("input", (e) => {
  const k = e.target.dataset && e.target.dataset.keep;
  if (k) kept[k] = e.target.value;
});

document.addEventListener("change", async (e) => {
  const t = e.target;
  if (t.matches("[data-kindswitch]")) {
    t.closest("form").dataset.kind = t.value;
    return;
  }
  if (t.matches("input[data-photo]")) {
    const id = t.dataset.photo;
    const files = [...t.files];
    t.value = "";
    const cur = [...(state.drafts[id] || [])];
    const room = 6 - cur.length;
    if (files.length > room) toast("Максимум 6 фото");
    if (room > 0 && files.length) toast("Обрабатываю фото…");
    for (const f of files.slice(0, Math.max(0, room))) {
      try { cur.push(await compressImage(f)); } catch (err) { toast("Не удалось обработать фото"); }
    }
    setState({ drafts: { ...state.drafts, [id]: cur } });
  }
});

// ---------- Формы ----------
const forms = {
  login: async (f, fd) => {
    const who = fd.get("who");
    const pw = fd.get("pw");
    const email = who === "santa" ? SANTA.email : (SISTERS.find((s) => s.id === who) || {}).email;
    if (!pw) { setState({ error: "Введите пароль" }); return; }
    try {
      setState({ error: "" });
      await db.signIn(email, pw);
      delete kept.login_pw;
    } catch (e) {
      setState({ error: msg(e) });
    }
  },
  idea: (f, fd) => run(async () => {
    const name = (fd.get("name") || "").trim();
    if (!name) throw bad("Напишите, что хотите");
    await db.addDoc("ideas", {
      userId: state.user.id, name, note: (fd.get("note") || "").trim(), status: "wait", createdAt: now(),
    });
    setState({ modal: null });
  }, "Идея отправлена 💡"),
  approveIdea: (f, fd) => run(async () => {
    const price = Math.round(Number(fd.get("price")));
    if (!(price >= 1)) throw bad("Укажите цену от 1 ❄");
    await db.approveIdea(state.ideas.find((i) => i.id === f.dataset.id), price);
    delete kept["price_" + f.dataset.id];
  }, "Идея одобрена"),
  acceptTask: (f, fd) => run(async () => {
    const reward = Math.round(Number(fd.get("reward")));
    if (!(reward >= 0)) throw bad("Награда — число от 0");
    await db.reviewItem(f.dataset.id, true, reward);
    setState({ modal: null });
  }, "Принято ✅"),
  newItem: (f, fd, e) => run(async () => {
    const kind = fd.get("kind");
    const day = fd.get("day");
    const who = fd.get("who");
    const title = (fd.get("title") || "").trim();
    const reward = Math.round(Number(fd.get("reward")));
    if (!day) throw bad("Выберите дату");
    if (!title) throw bad("Напишите текст");
    if (!(reward >= 1)) throw bad("Награда — от 1 ❄");
    const w = blockWindow(day, kind);
    if (now() >= w.closesAt) throw bad("Время этого блока уже прошло — выберите другую дату");
    const item = {
      kind, day, title, description: "", reward, opensAt: w.opensAt, closesAt: w.closesAt,
      status: "new", createdAt: now(),
    };
    let hint = "";
    if (kind === "test") {
      hint = (fd.get("hint") || "").trim();
      item.hasHint = !!hint;
      item.hintBought = false;
    }
    if (kind === "task") item.description = (fd.get("description") || "").trim();
    if (kind === "quiz") {
      const raw = [0, 1, 2, 3].map((i) => ({ t: (fd.get("o" + i) || "").trim(), i })).filter((o) => o.t);
      if (raw.length < 2) throw bad("Нужно минимум 2 варианта ответа");
      const pos = raw.findIndex((o) => o.i === Number(fd.get("correct")));
      if (pos < 0) throw bad("Правильный ответ должен быть среди заполненных вариантов");
      item.options = raw.map((o) => o.t);
      item.correct = pos;
    }
    const ids = who === "all" ? SISTERS.map((s) => s.id) : [who];
    await db.createItems(ids.map((uid) => ({ item: { ...item, userId: uid }, hint })));
    if (e.submitter && e.submitter.value === "1") {
      ["title", "description", "hint", "o0", "o1", "o2", "o3"].forEach((n) => {
        const el = f.elements[n];
        if (el) el.value = "";
      });
    } else {
      setState({ modal: null });
    }
  }, "Добавлено ✅"),
  ptask: (f, fd) => run(async () => {
    const title = (fd.get("title") || "").trim();
    const reward = Math.round(Number(fd.get("reward")));
    if (!title) throw bad("Напишите название");
    if (!(reward >= 1)) throw bad("Награда — от 1 ❄");
    await db.addDoc("tasks", {
      title, desc: (fd.get("desc") || "").trim(), reward, emoji: "✨",
      userId: fd.get("who"), status: "open", createdAt: now(),
    });
    setState({ modal: null });
  }, "Добавлено ✅"),
  gift: (f, fd) => run(async () => {
    const name = (fd.get("name") || "").trim();
    const price = Math.round(Number(fd.get("price")));
    if (!name) throw bad("Напишите название");
    if (!(price >= 1)) throw bad("Цена — от 1 ❄");
    await db.saveGift({ id: f.dataset.id || null, name, emoji: (fd.get("emoji") || "").trim() || "🎁", price });
    setState({ modal: null });
  }, "Сохранено ✅"),
  setTimer: (f, fd) => run(async () => {
    const at = fd.get("at");
    if (!at) throw bad("Выберите дату и время");
    const ms = fromChelInput(at);
    await db.mergeDoc("config", "shop", { opensAt: ms, open: false, openedAt: null });
  }, "Таймер задан ⏰"),
  balance: (f, fd) => run(async () => {
    const delta = Math.round(Number(fd.get("delta")));
    if (!delta) throw bad("Введите число, например 5 или -3");
    await db.adjustBalance(f.dataset.id, delta);
    setState({ modal: null });
  }, "Баланс изменён"),
};

document.addEventListener("submit", (e) => {
  const f = e.target.closest("[data-form]");
  if (!f) return;
  e.preventDefault();
  const h = forms[f.dataset.form];
  if (h) h(f, new FormData(f), e);
});

render();
```

---
