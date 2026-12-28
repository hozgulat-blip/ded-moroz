// Главный файл: вход, подписки на данные, обработка нажатий.
import "./style.css";
import { state, setState, subscribe } from "./state.js";
import * as db from "./data/index.js";
import { startNotifications, stopNotifications } from "./notify.js";
import { SANTA, SISTERS } from "./config.js";
import { renderApp, renderModal } from "./views.js";
import {
  now,
  setServerOffset,
  dayOf,
  phase,
  blockWindow,
  KINDS,
  KIND_ORDER,
  fromChelInput,
  fmtCountdown,
  fmtClock,
  toast,
  compressImage,
  HINT_COST,
  choreStatus,
  mskDay,
} from "./ui.js";

// ---------- Куда рисуем ----------
let appEl = document.getElementById("app");
if (!appEl) {
  appEl = document.createElement("div");
  appEl.id = "app";
  document.body.appendChild(appEl);
}
let modalEl = document.getElementById("modal-root");
if (!modalEl) {
  modalEl = document.createElement("div");
  modalEl.id = "modal-root";
  document.body.appendChild(modalEl);
}

function emptyState() {
  return {
    tab: null,
    users: [],
    tasks: [],
    gifts: [],
    giftSecrets: [],
    orders: [],
    ideas: [],
    items: [],
    blocks: [],
    penalties: [],
    hints: {},
    drafts: {},
    shop: { open: false, opensAt: null, openedAt: null },
    shopOpen: false,
    clockOk: false,
    modal: null,
    error: "",
    streakAmounts: null,
  };
}

let unsubs = [];
let secretsUnsub = null;
let secretsRetryAt = 0;
let loaded = { items: false, blocks: false, penalties: false };
let currentUid = null;
const kept = {}; // что набрано в полях (чтобы не терялось при обновлении экрана)
const errShown = {};
const penaltyBusy = new Set();
const hintLoading = new Set();

// ---------- Ошибки ----------
function bad(text) {
  return Object.assign(new Error(text), { friendly: true });
}
function msg(e) {
  if (e && e.friendly) return e.message;
  const c = String((e && (e.code || e.message)) || e);
  if (/permission/i.test(c)) return "Нет доступа (проверьте правила Firestore)";
  if (/taken/.test(c)) return "Это дело уже заняли";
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

function findById(list, id) {
  return list.find(function (x) {
    return x.id === id;
  });
}

// ---------- Рисование ----------
let lastModal = null;
let lastSig = "";

function phaseSig(t) {
  const day = dayOf(t);
  return (
    mskDay(t) +
    state.tasks.map(function (x) { return choreStatus(x, t)[0]; }).join("") +
    day +
    KIND_ORDER.map(function (k) {
      return phase(day, k, t)[0];
    }).join("")
  );
}

function restoreKept(root) {
  root.querySelectorAll("[data-keep]").forEach(function (el) {
    const v = kept[el.dataset.keep];
    if (v !== undefined) el.value = v;
  });
}

function render() {
  const a = document.activeElement;
  const keepId = a && a.dataset && a.dataset.keep && appEl.contains(a) ? a.dataset.keep : null;
  let s1 = null;
  let s2 = null;
  if (keepId) {
    try {
      s1 = a.selectionStart;
      s2 = a.selectionEnd;
    } catch (e) {
      s1 = null;
    }
  }
  const sy = window.scrollY;
  appEl.innerHTML = renderApp();
  restoreKept(appEl);
  if (keepId) {
    const el = appEl.querySelector('[data-keep="' + keepId + '"]');
    if (el) {
      el.focus();
      try {
        if (s1 !== null) el.setSelectionRange(s1, s2);
      } catch (e) {
        /* не страшно */
      }
    }
  }
  window.scrollTo(0, sy);
  if (state.modal !== lastModal) {
    lastModal = state.modal;
    modalEl.innerHTML = renderModal();
  }
  lastSig = state.user ? phaseSig(now()) : "";
}
subscribe(render);

// ---------- Время ----------
async function syncClockSafe() {
  if (!currentUid) return;
  try {
    const off = await Promise.race([
      db.syncClock(currentUid),
      new Promise(function (_, reject) {
        setTimeout(function () {
          reject(new Error("timeout"));
        }, 8000);
      }),
    ]);
    setServerOffset(off);
    setState({ clockOk: true });
    afterData();
  } catch (e) {
    console.warn("clock", e);
  }
}

// ---------- Магазин ----------
function refreshShop() {
  const s = state.shop;
  const open = !!(s.open || (s.opensAt && now() >= s.opensAt));
  if (open !== state.shopOpen) setState({ shopOpen: open });
  syncSecrets();
}

function syncSecrets() {
  const u = state.user;
  if (!u) return;
  const want = u.role === "santa" || state.shopOpen;
  if (want && !secretsUnsub && Date.now() >= secretsRetryAt) {
    secretsUnsub = db.watch(
      "giftSecrets",
      null,
      function (list) {
        setState({ giftSecrets: list });
      },
      function (err) {
        console.warn("giftSecrets", err);
        secretsUnsub = null;
        secretsRetryAt = Date.now() + 4000;
      }
    );
  } else if (!want && secretsUnsub) {
    secretsUnsub();
    secretsUnsub = null;
    setState({ giftSecrets: [] });
  }
}

// ---------- Штрафы ----------
function checkPenalties() {
  const u = state.user;
  if (!u || !state.clockOk) return;
  if (!(loaded.items && loaded.blocks && loaded.penalties)) return;
  const t = now();
  const groups = {};
  state.items.forEach(function (it) {
    if (!KINDS[it.kind] || !it.userId || !it.day) return;
    if (!it.opensAt || !it.closesAt || it.createdAt == null) return;
    if (t < it.closesAt) return; // окно ещё не закончилось
    if (it.createdAt >= it.opensAt) return; // создано уже после начала окна
    groups[it.userId + "_" + it.day + "_" + it.kind] = it;
  });
  Object.keys(groups).forEach(function (key) {
    const hasBlock = state.blocks.some(function (b) {
      return b.id === key;
    });
    if (hasBlock) return;
    const hasPen = state.penalties.some(function (p) {
      return p.id === key;
    });
    if (hasPen) return;
    if (penaltyBusy.has(key)) return;
    penaltyBusy.add(key);
    const it = groups[key];
    db.applyPenalty(it.userId, it.day, it.kind)
      .catch(function (e) {
        console.warn("penalty", e);
      })
      .finally(function () {
        penaltyBusy.delete(key);
      });
  });
}

function checkNotices() {
  const u = state.user;
  if (!u || u.role !== "sister") return;
  const mine = state.penalties.filter(function (p) {
    return p.userId === u.id && !p.seen;
  });
  mine.forEach(function (p) {
    if (!(p.amount > 0)) {
      db.updateDoc("penalties", p.id, { seen: true }).catch(function () {});
    }
  });
  const real = mine.filter(function (p) {
    return p.amount > 0;
  });
  if (real.length && !state.modal) {
    setState({ modal: { type: "penalty", sticky: true } });
  }
}

// ---------- Подсказки ----------
function loadHints() {
  const u = state.user;
  if (!u || u.role !== "sister") return;
  state.items.forEach(function (it) {
    if (it.kind !== "test" || !it.hintBought) return;
    if (state.hints[it.id] !== undefined || hintLoading.has(it.id)) return;
    hintLoading.add(it.id);
    db.getOne("hints", it.id)
      .then(function (h) {
        const hs = Object.assign({}, state.hints);
        hs[it.id] = h ? h.text : "(подсказка пока не написана)";
        setState({ hints: hs });
      })
      .catch(function (e) {
        console.warn("hint", e);
        const hs = Object.assign({}, state.hints);
        hs[it.id] = "Не удалось загрузить подсказку";
        setState({ hints: hs });
      })
      .finally(function () {
        hintLoading.delete(it.id);
      });
  });
}

// Задания, созданные по старому расписанию, переводим на новое (делает Дед Мороз)
const windowFixed = new Set();
function fixWindows() {
  const u = state.user;
  if (!u || u.role !== "santa" || !state.clockOk) return;
  state.items.forEach(function (it) {
    if (!KINDS[it.kind] || !it.day || (it.status || "new") !== "new" || windowFixed.has(it.id)) return;
    const w = blockWindow(it.day, it.kind);
    if (w.closesAt <= now() || (it.opensAt === w.opensAt && it.closesAt === w.closesAt)) return;
    windowFixed.add(it.id);
    db.updateDoc("items", it.id, { opensAt: w.opensAt, closesAt: w.closesAt }).catch(function (e) {
      windowFixed.delete(it.id);
      console.warn("window", e);
    });
  });
}

let cleaned = false;
function cleanOldPhotos() {
  if (cleaned || !state.user || state.user.role !== "santa" || !state.clockOk) return;
  cleaned = true;
  db.cleanPhotos().catch(function (e) {
    cleaned = false;
    console.warn("clean", e);
  });
}

function afterData() {
  cleanOldPhotos();
  fixWindows();
  checkPenalties();
  checkNotices();
  loadHints();
}

// ---------- Сессия ----------
function onWatchError(col, err) {
  console.warn(col, err);
  if (errShown[col]) return;
  errShown[col] = true;
  toast("Нет доступа к данным: " + col + " (проверьте правила Firestore)");
}

function sub(col, filters, key, flag) {
  unsubs.push(
    db.watch(
      col,
      filters,
      function (list) {
        const patch = {};
        patch[key] = list;
        if (flag) loaded[flag] = true;
        setState(patch);
        afterData();
      },
      function (err) {
        onWatchError(col, err);
      }
    )
  );
}

function stopSession() {
  unsubs.forEach(function (u) {
    try {
      u();
    } catch (e) {
      /* ничего */
    }
  });
  unsubs = [];
  if (secretsUnsub) {
    try {
      secretsUnsub();
    } catch (e) {
      /* ничего */
    }
    secretsUnsub = null;
  }
  secretsRetryAt = 0;
  loaded = { items: false, blocks: false, penalties: false };
  currentUid = null;
  Object.keys(kept).forEach(function (k) {
    delete kept[k];
  });
  Object.keys(errShown).forEach(function (k) {
    delete errShown[k];
  });
  penaltyBusy.clear();
  hintLoading.clear();
}

async function setupWorkshop() {
  try {
    for (const s of SISTERS) {
      const u = await db.getOne("users", s.id);
      if (!u) await db.setDoc("users", s.id, { name: s.name, email: s.email, balance: 0 });
    }
  } catch (e) {
    console.warn("setup", e);
  }
}

function startSession(user, uid) {
  currentUid = uid;
  const sister = user.role === "sister";
  setState(
    Object.assign(emptyState(), {
      user: user,
      ready: true,
      tab: sister ? "today" : "check",
      modal: sister ? { type: "warn", sticky: true } : null,
    })
  );
  syncClockSafe();
  const mine = sister ? [["userId", "==", user.id]] : null;
  if (!sister) {
    setupWorkshop();
    unsubs.push(
      db.watch(
        "hints",
        null,
        function (list) {
          const map = {};
          list.forEach(function (h) {
            map[h.id] = h.text;
          });
          setState({ hints: map });
        },
        function (err) {
          onWatchError("hints", err);
        }
      )
    );
  }
  sub("users", null, "users");
  sub("tasks", null, "tasks");
  sub("gifts", null, "gifts");
  sub("orders", mine, "orders");
  sub("ideas", mine, "ideas");
  sub("items", mine, "items", "items");
  sub("blocks", mine, "blocks", "blocks");
  sub("penalties", mine, "penalties", "penalties");
  unsubs.push(
    db.watchDoc(
      "config",
      "shop",
      function (d) {
        const shop = d
          ? { open: !!d.open, opensAt: d.opensAt || null, openedAt: d.openedAt || null }
          : { open: false, opensAt: null, openedAt: null };
        setState({ shop: shop });
        refreshShop();
      },
      function (err) {
        onWatchError("config", err);
      }
    )
  );
  unsubs.push(
    db.watchDoc(
      "config",
      "streak",
      function (d) {
        setState({ streakAmounts: d && d.amounts ? d.amounts : null });
      },
      function (err) {
        onWatchError("config", err);
      }
    )
  );
  refreshShop();
}

// ---------- Вход ----------
db.onAuth(function (fbUser) {
  if (!fbUser) {
    stopSession();
    setState(Object.assign(emptyState(), { user: null, ready: true }));
    return;
  }
  if (currentUid === fbUser.uid && state.user) return;
  const email = fbUser.email || "";
  let user = null;
  if (email === SANTA.email) {
    user = { role: "santa", id: "santa", name: SANTA.name, email: email };
  } else {
    const s = SISTERS.find(function (x) {
      return x.email === email;
    });
    if (s) user = { role: "sister", id: s.id, name: s.name, email: email };
  }
  if (!user) {
    // например, старый анонимный вход
    db.signOut().catch(function () {});
    return;
  }
  stopSession();
  startSession(user, fbUser.uid);
  startNotifications(user, fbUser.refreshToken);
});

// ---------- Секундный таймер ----------
setInterval(function () {
  if (!state.user) return;
  const t = now();
  document.querySelectorAll("[data-countdown]").forEach(function (el) {
    el.textContent = fmtCountdown(Number(el.dataset.countdown) - t);
  });
  document.querySelectorAll("[data-clock]").forEach(function (el) {
    el.textContent = fmtClock(t);
  });
  refreshShop();
  if (phaseSig(t) !== lastSig) {
    render();
    checkPenalties();
  }
}, 1000);

setInterval(function () {
  if (!state.user) return;
  if (!state.clockOk) syncClockSafe();
  checkPenalties();
}, 20000);

document.addEventListener("visibilitychange", function () {
  if (!document.hidden && state.user) syncClockSafe();
});

// ---------- Действия (кнопки с data-action) ----------
const actions = {
  // навигация и окна
  tab: function (el) {
    setState({ tab: el.dataset.tab });
  },
  logout: function () {
    stopNotifications();
    db.signOut().catch(function () {});
  },
  closeModal: function (el, e) {
    if (state.modal && state.modal.sticky) return;
    if (el.dataset.backdrop !== undefined && e.target !== el) return;
    setState({ modal: null });
  },
  ackWarn: function () {
    setState({ modal: null });
    checkNotices();
  },
  dismissPenalty: function () {
    const u = state.user;
    if (!u) return;
    state.penalties.forEach(function (p) {
      if (p.userId === u.id && !p.seen) {
        db.updateDoc("penalties", p.id, { seen: true }).catch(function () {});
      }
    });
    setState({ modal: null });
  },

  // сестра
  startBlock: function (el) {
    const day = el.dataset.day;
    const kind = el.dataset.kind;
    return run(async function () {
      if (phase(day, kind, now()) !== "open") throw bad("Сейчас это окно закрыто");
      const w = blockWindow(day, kind);
      await db.startBlock(state.user.id, day, kind, w.opensAt, w.closesAt);
    });
  },
  answerTest: function (el) {
    const id = el.dataset.id;
    const it = findById(state.items, id);
    if (!it) return;
    const text = String(kept["ans_" + id] || "").trim();
    if (!text) {
      toast("Напишите ответ");
      return;
    }
    if (!confirm("Отправить ответ? После отправки его нельзя изменить.")) return;
    return run(async function () {
      if (phase(it.day, it.kind, now()) !== "open") throw bad("Время теста вышло");
      await db.answerTest(id, text, now());
      delete kept["ans_" + id];
    }, "Ответ отправлен ✅");
  },
  buyHint: function (el) {
    const id = el.dataset.id;
    if (!confirm("Подсказка стоит " + HINT_COST + " ❄. Купить?")) return;
    return run(async function () {
      await db.buyHint(id);
      loadHints();
    }, "Подсказка куплена 💡");
  },
  pickQuiz: function (el) {
    const id = el.dataset.id;
    const i = Number(el.dataset.i);
    const it = findById(state.items, id);
    if (!it) return;
    return run(async function () {
      if (phase(it.day, it.kind, now()) !== "open") throw bad("Время викторины вышло");
      const ok = await db.answerQuiz(id, i, now());
      toast(ok ? "Верно! +" + it.reward + " ❄" : "Неверно 🙈");
      return false;
    });
  },
  removePhoto: function (el) {
    const id = el.dataset.id;
    const n = Number(el.dataset.n);
    const cur = (state.drafts[id] || []).slice();
    cur.splice(n, 1);
    const d = Object.assign({}, state.drafts);
    d[id] = cur;
    setState({ drafts: d });
  },
  submitTask: function (el) {
    const id = el.dataset.id;
    const it = findById(state.items, id);
    if (!it) return;
    const photos = state.drafts[id] || [];
    if (!photos.length) {
      toast("Добавьте хотя бы одно фото");
      return;
    }
    if (!confirm("Отправить " + photos.length + " фото Деду Морозу?")) return;
    return run(async function () {
      if (phase(it.day, it.kind, now()) !== "open") throw bad("Время задания вышло");
      await db.submitTask(it, photos, now());
      const d = Object.assign({}, state.drafts);
      delete d[id];
      setState({ drafts: d });
    }, "Отправлено на проверку ✅");
  },
  openHistory: function () {
    return run(async function () {
      await db.cleanPhotos();
      const ph = await db.getAll("photos");
      ph.sort(function (a, b) {
        return (b.createdAt || 0) - (a.createdAt || 0);
      });
      setState({ modal: { type: "history", photos: ph } });
      return false;
    });
  },
  openChoreReview: function (el) {
    const t = findById(state.tasks, el.dataset.id);
    if (!t) return;
    return run(async function () {
      const ph = await db.getAll("photos", [["taskId", "==", t.id]]);
      setState({
        modal: {
          type: "choreReview",
          title: t.title || t.name,
          photos: ph.filter(function (p) { return p.runId === t.startedAt; }).sort(function (a, b) { return a.createdAt - b.createdAt; }),
        },
      });
      return false;
    });
  },
  freeChore: function (el) {
    const t = findById(state.tasks, el.dataset.id);
    if (!t) return;
    return run(function () {
      return db.rejectTask(t);
    }, "Дело снова свободно");
  },
  readAppIdea: function (el) {
    if (!confirm("Убрать это предложение из списка?")) return;
    return run(function () {
      return db.deleteDoc("ideas", el.dataset.id);
    }, "Убрано");
  },
  newIdea: function () {
    setState({ modal: { type: "idea" } });
  },
  orderGift: function (el) {
    const id = el.dataset.id;
    if (!state.shopOpen) {
      toast("Магазин ещё закрыт");
      return;
    }
    const g = findById(state.gifts, id);
    if (!g) return;
    const sec = findById(state.giftSecrets, id);
    const name = sec ? sec.name : "";
    if (!confirm("Заказать «" + name + "» за " + g.price + " ❄?")) return;
    return run(function () {
      return db.placeOrder(state.user.id, id, name);
    }, "Заказано 🎁");
  },

  // Дед Мороз
  giveBonus: function (el) {
    const uid = el.dataset.uid;
    const day = el.dataset.day;
    const amount = Math.floor(Number(kept["bonus_" + uid + "_" + day] ?? el.dataset.def));
    if (!(amount >= 0)) {
      toast("Введите число от 0");
      return;
    }
    return run(function () {
      return db.giveStreakBonus(uid, day, amount);
    }, "Бонус выдан 🔥");
  },
  reviewTest: function (el) {
    const id = el.dataset.id;
    const ok = el.dataset.ok === "1";
    return run(function () {
      return db.reviewItem(id, ok, null);
    }, ok ? "Принято ✅" : "Отклонено");
  },
  openTaskReview: function (el) {
    const id = el.dataset.id;
    return run(async function () {
      const ph = await db.getAll("photos", [["itemId", "==", id]]);
      ph.sort(function (a, b) {
        return (a.createdAt || 0) - (b.createdAt || 0);
      });
      setState({
        modal: {
          type: "taskReview",
          itemId: id,
          photos: ph.map(function (p) {
            return p.data;
          }),
        },
      });
      return false;
    });
  },
  rejectTask: function (el) {
    const id = el.dataset.id;
    if (!confirm("Отклонить задание?")) return;
    return run(async function () {
      await db.reviewItem(id, false, null);
      setState({ modal: null });
    }, "Отклонено");
  },
  approveOld: function (el) {
    const t = findById(state.tasks, el.dataset.id);
    if (!t) return;
    return run(function () {
      return db.approveTask(t);
    }, "Принято ✅");
  },
  rejectOld: function (el) {
    const t = findById(state.tasks, el.dataset.id);
    if (!t) return;
    return run(function () {
      return db.rejectTask(t);
    }, "Отклонено");
  },
  rejectIdea: function (el) {
    const id = el.dataset.id;
    return run(function () {
      return db.rejectIdea(id);
    }, "Идея отклонена");
  },
  newItem: function (el) {
    setState({
      modal: {
        type: "newItem",
        day: el.dataset.day || dayOf(now()),
        kind: el.dataset.kind || "test",
      },
    });
  },
  deleteItem: function (el) {
    const id = el.dataset.id;
    if (!confirm("Удалить? Фото и подсказка тоже удалятся.")) return;
    return run(function () {
      return db.deleteItemFull(id);
    }, "Удалено");
  },
  newPTask: function () {
    setState({ modal: { type: "ptask" } });
  },
  deleteTask: function (el) {
    const id = el.dataset.id;
    if (!confirm("Удалить это дело?")) return;
    return run(function () {
      return db.deleteDoc("tasks", id);
    }, "Удалено");
  },
  openGift: function (el) {
    setState({ modal: { type: "gift", id: el.dataset.id || null } });
  },
  deleteGift: function (el) {
    const id = el.dataset.id;
    if (!confirm("Удалить подарок?")) return;
    return run(function () {
      return db.deleteGift(id);
    }, "Удалено");
  },
  openShopNow: function () {
    const s = state.shop;
    if (s.opensAt && s.opensAt > now()) {
      if (!confirm("Таймер ещё не вышел. Открыть магазин прямо сейчас?")) return;
    }
    return run(function () {
      return db.mergeDoc("config", "shop", { open: true, openedAt: now() });
    }, "Магазин открыт 🛍️");
  },
  closeShop: function () {
    if (!confirm("Закрыть магазин?")) return;
    return run(function () {
      return db.mergeDoc("config", "shop", { open: false, opensAt: null, openedAt: null });
    }, "Магазин закрыт");
  },
  doneOrder: function (el) {
    const id = el.dataset.id;
    return run(function () {
      return db.updateDoc("orders", id, { status: "done" });
    }, "Отмечено как выдано ✅");
  },
  refundOrder: function (el) {
    const o = findById(state.orders, el.dataset.id);
    if (!o) return;
    if (!confirm("Вернуть " + o.price + " ❄ за этот заказ?")) return;
    return run(function () {
      return db.refundOrder(o);
    }, "Снежинки возвращены");
  },
  openBalance: function (el) {
    setState({ modal: { type: "balance", id: el.dataset.id } });
  },
};

document.addEventListener("click", function (e) {
  const el = e.target.closest ? e.target.closest("[data-action]") : null;
  if (!el) return;
  const fn = actions[el.dataset.action];
  if (!fn) return;
  if (el.tagName === "A") e.preventDefault();
  fn(el, e);
});

// ---------- Поля ввода ----------
document.addEventListener("input", function (e) {
  const t = e.target;
  if (t && t.dataset && t.dataset.keep) kept[t.dataset.keep] = t.value;
});

async function addPhotos(input) {
  const id = input.dataset.photo;
  const files = Array.from(input.files || []);
  input.value = "";
  if (!files.length) return;
  const cur = (state.drafts[id] || []).slice();
  const room = 6 - cur.length;
  if (room <= 0) {
    toast("Можно не больше 6 фото");
    return;
  }
  if (files.length > room) toast("Можно не больше 6 фото, лишние не добавлены");
  else toast("Обрабатываю фото…");
  const take = files.slice(0, room);
  for (let i = 0; i < take.length; i++) {
    try {
      cur.push(await compressImage(take[i]));
    } catch (err) {
      toast(msg(err));
    }
  }
  const d = Object.assign({}, state.drafts);
  d[id] = cur;
  setState({ drafts: d });
}

document.addEventListener("change", function (e) {
  const t = e.target;
  if (!t || !t.dataset) return;
  if (t.dataset.keep) kept[t.dataset.keep] = t.value;
  if (t.dataset.photo) {
    addPhotos(t);
    return;
  }
  if (t.dataset.kindswitch !== undefined) {
    const f = t.closest("form");
    if (f) f.dataset.kind = t.value;
  }
});

// ---------- Формы (data-form) ----------
const forms = {
  appIdea: function (f, data) {
    const text = String(data.get("name") || "").trim();
    if (!text) return;
    return run(async function () {
      await db.addDoc("ideas", { type: "app", userId: state.user.id, name: text, status: "wait", createdAt: now() });
      delete kept.app_idea;
      f.reset();
    }, "Отправлено Деду Морозу 💌");
  },
  streak: function (f, data) {
    const amounts = String(data.get("amounts") || "").split(/[,;\s]+/).filter(Boolean).map(Number);
    if (!amounts.length || amounts.some(function (n) { return !(n >= 0) || !Number.isInteger(n); })) {
      toast("Введите целые числа через запятую");
      return;
    }
    return run(async function () {
      await db.setDoc("config", "streak", { amounts: amounts });
      delete kept.streak_amounts;
    }, "Сохранено ✅");
  },
  login: function (f, fd) {
    return run(async function () {
      const who = String(fd.get("who") || "");
      let email = "";
      if (who === "santa") {
        email = SANTA.email;
      } else {
        const s = SISTERS.find(function (x) {
          return x.id === who;
        });
        if (s) email = s.email;
      }
      if (!email) throw bad("Выберите, кто вы");
      const pw = String(fd.get("password") || "");
      if (!pw) throw bad("Введите пароль");
      await db.signIn(email, pw);
      return false;
    });
  },
  idea: function (f, fd) {
    return run(async function () {
      const name = String(fd.get("name") || "").trim();
      if (!name) throw bad("Напишите, что хотите");
      await db.addDoc("ideas", {
        userId: state.user.id,
        name: name,
        status: "wait",
        createdAt: now(),
      });
      setState({ modal: null });
    }, "Идея отправлена Деду Морозу 💡");
  },
  approveIdea: function (f, fd) {
    const idea = findById(state.ideas, f.dataset.id);
    return run(async function () {
      if (!idea) throw bad("Идея не найдена");
      const price = Math.round(Number(fd.get("price")));
      if (!(price >= 1)) throw bad("Цена — от 1 ❄");
      await db.approveIdea(idea, price);
    }, "Подарок добавлен в магазин 🎁");
  },
  acceptTask: function (f, fd) {
    const id = f.dataset.id;
    return run(async function () {
      const reward = Math.round(Number(fd.get("reward")));
      if (!(reward >= 0)) throw bad("Введите награду");
      await db.reviewItem(id, true, reward);
      setState({ modal: null });
    }, "Принято ✅");
  },
  newItem: function (f, fd, e) {
    const again = !!(e && e.submitter && e.submitter.value === "1");
    return run(async function () {
      const kind = String(fd.get("kind") || "test");
      if (!KINDS[kind]) throw bad("Выберите тип");
      const day = String(fd.get("day") || "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw bad("Выберите дату");
      const title = String(fd.get("title") || "").trim();
      if (!title) throw bad("Напишите текст");
      const reward = Math.round(Number(fd.get("reward")));
      if (!(reward >= 1)) throw bad("Награда — от 1 ❄");
      const w = blockWindow(day, kind);
      if (w.closesAt <= now()) throw bad("Это окно уже закончилось, выберите другой день");
      const who = String(fd.get("who") || "all");
      const ids =
        who === "all"
          ? SISTERS.map(function (s) {
              return s.id;
            })
          : [who];
      const okIds = ids.every(function (id) {
        return SISTERS.some(function (s) {
          return s.id === id;
        });
      });
      if (!okIds) throw bad("Выберите, для кого");
      const base = {
        kind: kind,
        day: day,
        title: title,
        description: String(fd.get("desc") || "").trim(),
        reward: reward,
        opensAt: w.opensAt,
        closesAt: w.closesAt,
      };
      let hint = "";
      if (kind === "test") hint = String(fd.get("hint") || "").trim();
      if (kind === "quiz") {
        const opts = [];
        let correctIdx = -1;
        const cn = Number(fd.get("correct"));
        for (let i = 1; i <= 4; i++) {
          const o = String(fd.get("o" + i) || "").trim();
          if (o) {
            if (i === cn) correctIdx = opts.length;
            opts.push(o);
          }
        }
        if (opts.length < 2) throw bad("Нужно минимум 2 варианта ответа");
        if (correctIdx < 0) throw bad("Отметьте правильный ответ");
        base.options = opts;
        base.correct = correctIdx;
      }
      const entries = ids.map(function (id) {
        return { item: Object.assign({ userId: id }, base), hint: hint };
      });
      await db.createItems(entries);
      if (again) {
        ["title", "desc", "hint", "o1", "o2", "o3", "o4"].forEach(function (n) {
          const el = f.elements[n];
          if (el) el.value = "";
        });
        if (f.elements.title) f.elements.title.focus();
      } else {
        setState({ modal: null });
      }
    }, "Добавлено ✅");
  },
  ptask: function (f, fd) {
    return run(async function () {
      const title = String(fd.get("title") || "").trim();
      if (!title) throw bad("Напишите название");
      const reward = Math.round(Number(fd.get("reward")));
      if (!(reward >= 1)) throw bad("Награда — от 1 ❄");
      await db.addDoc("tasks", {
        title: title,
        name: title,
        emoji: "✨",
        reward: reward,
        status: "new",
        doneBy: null,
      });
      setState({ modal: null });
    }, "Добавлено ✅");
  },
  gift: function (f, fd) {
    const id = f.dataset.id || null;
    return run(async function () {
      const name = String(fd.get("name") || "").trim();
      const price = Math.round(Number(fd.get("price")));
      if (!name) throw bad("Напишите название");
      if (!(price >= 1)) throw bad("Цена — от 1 ❄");
      const emoji = String(fd.get("emoji") || "").trim() || "🎁";
      await db.saveGift({ id: id, name: name, emoji: emoji, price: price });
      setState({ modal: null });
    }, "Сохранено ✅");
  },
  setTimer: function (f, fd) {
    return run(async function () {
      const at = fd.get("at");
      if (!at) throw bad("Выберите дату и время");
      const ms = fromChelInput(String(at));
      if (!ms) throw bad("Не удалось понять дату");
      await db.mergeDoc("config", "shop", { opensAt: ms, open: false, openedAt: null });
    }, "Таймер задан ⏰");
  },
  balance: function (f, fd) {
    const id = f.dataset.id;
    return run(async function () {
      const delta = Math.round(Number(fd.get("delta")));
      if (!delta) throw bad("Введите число, например 5 или -3");
      await db.adjustBalance(id, delta);
      setState({ modal: null });
    }, "Баланс изменён");
  },
};

document.addEventListener("change", function (e) {
  const el = e.target;
  if (!el || !el.dataset || !el.dataset.chore || !el.files || !el.files[0]) return;
  const id = el.dataset.chore;
  const file = el.files[0];
  const step = el.dataset.step;
  el.value = "";
  const t = findById(state.tasks, id);
  if (!t) return;
  run(async function () {
    const photo = await compressImage(file);
    if (step === "before") {
      await db.claimTask(id, state.user.id, photo);
      toast("Дело твоё! Теперь сделай и сфоткай «после»");
    } else {
      if (!confirm("Отправить фото «после» на проверку?")) return false;
      await db.finishTask(t, state.user.id, photo);
      toast("Отправлено на проверку ✅");
    }
    return false;
  });
});

document.addEventListener("submit", function (e) {
  const f = e.target && e.target.closest ? e.target.closest("[data-form]") : null;
  if (!f) return;
  e.preventDefault();
  const h = forms[f.dataset.form];
  if (h) h(f, new FormData(f), e);
});
