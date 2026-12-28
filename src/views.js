// src/views.js - весь внешний вид приложения (только HTML-текст, без логики)
import { state } from "./state.js";
import { SISTERS } from "./config.js";
import { streakInfo, bonusFor, DEFAULT_BONUSES } from "./streak.js";
import { art } from "./art.js";
import { now, dayOf, addDays, KINDS, KIND_ORDER, blockWindow, phase, windowText, esc, HINT_COST, PENALTY, mskDay, choreStatus } from "./ui.js";

var TZ = "Asia/Yekaterinburg";
var TZ_MSK = "Europe/Moscow";

/* ---------- мелкие помощники ---------- */
function E(x) { return esc(x === null || x === undefined ? "" : String(x)); }
function pad(n) { return n < 10 ? "0" + n : "" + n; }
function num(x) {
  if (typeof x === "number") return x;
  if (x && typeof x.toMillis === "function") return x.toMillis();
  return 0;
}
function list(x) {
  if (!x) return [];
  if (Array.isArray(x)) return x;
  return Object.keys(x).map(function (k) { return Object.assign({ id: k }, x[k]); });
}
function byId(arr, id) {
  for (var i = 0; i < arr.length; i++) { if (arr[i].id === id) return arr[i]; }
  return null;
}
function userName(id) {
  var u = byId(list(state.users), id);
  if (u && u.name) return u.name;
  for (var i = 0; i < SISTERS.length; i++) { if (SISTERS[i].id === id) return SISTERS[i].name; }
  return id || "?";
}
function userBalance(id) {
  var u = byId(list(state.users), id);
  return u && typeof u.balance === "number" ? u.balance : 0;
}
function secretName(id) {
  var s = state.giftSecrets;
  if (!s) return null;
  if (Array.isArray(s)) { var o = byId(s, id); return o ? o.name : null; }
  var v = s[id];
  if (!v) return null;
  return typeof v === "string" ? v : v.name;
}
function countdown(target) {
  var s = Math.max(0, Math.floor((target - now()) / 1000));
  var d = Math.floor(s / 86400);
  s = s % 86400;
  var h = Math.floor(s / 3600);
  var m = Math.floor((s % 3600) / 60);
  var x = s % 60;
  var txt = (d > 0 ? d + " д " : "") + pad(h) + ":" + pad(m) + ":" + pad(x);
  return '<b data-countdown="' + target + '">' + txt + "</b>";
}
function clockText(ms) {
  try {
    return new Date(ms).toLocaleTimeString("ru-RU", { timeZone: TZ, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  } catch (e) { return ""; }
}
function dayLabel(day) {
  var d = new Date(day + "T12:00:00Z");
  if (isNaN(d.getTime())) return String(day);
  return d.toLocaleDateString("ru-RU", { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" });
}
function chelDT(ms) {
  try {
    return new Date(ms).toLocaleString("ru-RU", { timeZone: TZ, day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  } catch (e) { return ""; }
}
function mskDT(ms) {
  try {
    return new Date(ms).toLocaleString("ru-RU", { timeZone: TZ_MSK, day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  } catch (e) { return ""; }
}
/* окно по Москве (только для Деда Мороза): Москва на 2 часа раньше Челябинска */
function mskWindowText(kind) {
  var k = KINDS[kind];
  var a = k.from - 2;
  var b = k.to - 2;
  var end = kind === "quiz" ? pad(b - 1) + ":59" : pad(b) + ":00";
  return pad(a) + ":00–" + end;
}
function chelInput(ms) {
  return new Date(ms + 5 * 3600000).toISOString().slice(0, 16);
}
function byCreated(a, b) { return num(a.createdAt) - num(b.createdAt); }

function itemsOf(uid, day, kind) {
  return list(state.items).filter(function (it) {
    return it.userId === uid && it.day === day && it.kind === kind;
  }).sort(byCreated);
}
function itemsAt(day, kind) {
  return list(state.items).filter(function (it) {
    return it.day === day && it.kind === kind;
  }).sort(byCreated);
}
function isStarted(uid, day, kind, its) {
  if (byId(list(state.blocks), uid + "_" + day + "_" + kind)) return true;
  for (var i = 0; i < its.length; i++) { if (its[i].status && its[i].status !== "new") return true; }
  return false;
}
function pendingCount() {
  var n = 0;
  list(state.ideas).forEach(function (i) { if (i.status === "wait") n++; });
  list(state.items).forEach(function (i) { if (i.status === "wait") n++; });
  list(state.tasks).forEach(function (i) { if (i.status === "wait") n++; });
  return n;
}
function errBox() {
  if (!state.error) return "";
  return '<div class="errbar">' + E(state.error) + "</div>";
}

/* ---------- главный вход ---------- */
export function renderApp() {
  if (!state.ready) {
    return '<div class="center">' + art.gift + '<div class="muted">Загрузка…</div></div>';
  }
  if (!state.user) { return loginView(); }
  var santa = state.user.role === "santa";
  var tab = state.tab;
  var body = "";
  if (santa) {
    if (tab === "tasks") body = santaTasks();
    else if (tab === "gifts") body = santaGifts();
    else if (tab === "sisters") body = santaSisters();
    else body = santaCheck();
  } else {
    if (tab === "gifts") body = sisterGifts();
    else if (tab === "orders") body = sisterOrders();
    else if (tab === "ideas") body = ideasTab();
    else body = sisterToday();
  }
  return header() + errBox() + '<main class="main">' + body + "</main>" + tabbar();
}

function loginView() {
  var opts = "";
  SISTERS.forEach(function (s) { opts += '<option value="' + E(s.id) + '">' + E(s.name) + "</option>"; });
  opts += '<option value="santa">Дед Мороз</option>';
  return '<div class="center login">' +
    '' + art.santa + '' +
    "<h1>Дед Мороз</h1>" +
    '<p class="muted">Кто ты?</p>' +
    '<form data-form="login" class="card">' +
    '<select name="who" data-keep="login_who">' + opts + "</select>" +
    '<input type="password" name="password" placeholder="Пароль" autocomplete="current-password" data-keep="login_pw">' +
    '<button class="btn big" type="submit">Войти</button>' +
    "</form>" + errBox() + "</div>";
}

function header() {
  var u = state.user;
  var santa = u.role === "santa";
  var initial = String(u.name || "?").trim().charAt(0).toUpperCase();
  return '<header class="top">' +
    '<div class="ava' + (santa ? " santa" : "") + '">' + (santa ? "🎅" : E(initial)) + "</div>" +
    '<div class="who-box">' +
      '<div class="hello">' + (santa ? "Дед Мороз" : E(u.name)) + "</div>" +
      '<div class="hello-sub">' + (santa ? "режим Деда Мороза" : "снежинки и подарки") + "</div>" +
    "</div>" +
    (santa ? "" : '<div class="bal">❄ ' + userBalance(u.id) + "</div>") +
    '<button class="icon" data-action="logout">Выйти</button>' +
    "</header>";
}

function tabbar() {
  var santa = state.user.role === "santa";
  var tabs = santa
    ? [["check", "✅", "Проверка"], ["tasks", "📋", "Задания"], ["gifts", "🎁", "Подарки"], ["sisters", "👧", "Сёстры"]]
    : [["today", "❄️", "Сегодня"], ["gifts", "🎁", "Подарки"], ["orders", "📦", "Заказы"], ["ideas", "💌", "Идея Морозу"]];
  var cur = state.tab;
  if (!cur) cur = santa ? "check" : "today";
  var h = '<nav class="tabbar">';
  tabs.forEach(function (t) {
    var badge = "";
    if (santa && t[0] === "check") {
      var n = pendingCount() + (bonusCards().match(/card bonus/g) || []).length;
      if (n > 0) badge = '<i class="badge">' + n + "</i>";
    }
    h += '<button class="tab' + (cur === t[0] ? " on" : "") + '" data-action="tab" data-tab="' + t[0] + '">' +
      "<span>" + t[1] + "</span>" + t[2] + badge + "</button>";
  });
  return h + "</nav>";
}

/* ---------- СЕСТРА: Сегодня ---------- */
function sisterToday() {
  var uid = state.user.id;
  var t = now();
  var today = dayOf(t);
  var h = '<div class="clockbar">🕒 Время Челябинска: <b data-clock>' + clockText(t) + "</b>" +
    (state.clockOk ? "" : ' <span class="muted">(сверяем часы…)</span>') + "</div>";

  h += streakCard(uid);
  KIND_ORDER.forEach(function (kind) { h += blockHtml(uid, today, kind); });

  h += '<h3 class="sec">Постоянные дела · кто первый ⚡</h3>';
  var tasks = list(state.tasks);
  if (!tasks.length) h += '<div class="note">Пока дел нет.</div>';
  tasks.forEach(function (tk) { h += choreCard(tk, uid); });
  return h;
}
function choreCard(tk, uid) {
  var st = choreStatus(tk, now());
  var mine = tk.doneBy === uid;
  var h = '<div class="card"><div class="qtop"><b>' + E(tk.emoji || "✨") + " " + E(tk.title || tk.name) + '</b><span class="reward">+' + E(tk.reward) + " ❄</span></div>";
  var photo = function (step, text) {
    return '<label class="btn">📷 ' + text + '<input type="file" accept="image/*" capture="environment" hidden data-chore="' + E(tk.id) + '" data-step="' + step + '"></label>';
  };
  if (st === "new") h += photo("before", "Фото ДО и занять");
  else if (st === "doing" && mine) h += photo("after", "Фото ПОСЛЕ и сдать") + '<div class="note">Успей до 00:00 МСК.</div>';
  else if (st === "doing") h += '<span class="tag wait">🏃 Занято: ' + E(userName(tk.doneBy)) + "</span>";
  else if (st === "wait") h += '<span class="tag wait">⏳ ' + (mine ? "Ждёт проверки" : "Сделано: " + E(userName(tk.doneBy))) + "</span>";
  else h += '<span class="tag ok">✓ ' + E(userName(tk.doneBy)) + " · снова откроется в 00:00 МСК</span>";
  return h + "</div>";
}

function ideasTab() {
  var uid = state.user.id;
  var h = '<div class="card"><h3>💌 Предложить идею Деду Морозу</h3><form data-form="appIdea">' +
    '<textarea name="name" rows="5" required maxlength="1000" placeholder="Что добавить или изменить в приложении?" data-keep="app_idea"></textarea>' +
    '<button class="btn big" type="submit">Отправить</button></form></div>';
  list(state.ideas).filter(function (i) { return i.type === "app" && i.userId === uid; }).sort(byCreated).reverse().forEach(function (i) {
    h += '<div class="card" style="word-break:break-word">' + E(i.name) + "</div>";
  });
  return h;
}

function daysWord(n) {
  var a = n % 10, b = n % 100;
  if (a === 1 && b !== 11) return "день";
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return "дня";
  return "дней";
}
function streakCard(uid) {
  var info = streakInfo(list(state.items), uid, now());
  var u = byId(list(state.users), uid) || {};
  var got = u.bonuses || {};
  var next = info.count + 1;
  var h = '<div class="streak"><div class="flame">🔥</div><div class="grow"><div class="snum">' + info.count + " " + daysWord(info.count) + " подряд</div>" +
    '<div class="sline">Сделай всё на отлично: за ' + next + "-й день бонус +" + bonusFor(state.streakAmounts, next) + " ❄</div>";
  var dots = "";
  for (var i = 1; i <= 7; i++) dots += '<i class="' + (i <= info.count ? "lit" : "") + '">' + i + "</i>";
  h += '<div class="dots">' + dots + "</div>";
  var last = Object.keys(got).sort().pop();
  if (last) h += '<div class="sline">Последний бонус: +' + E(got[last]) + " ❄ (" + E(dayLabel(last)) + ")</div>";
  return h + "</div></div>";
}
function bonusCards() {
  var h = "";
  SISTERS.forEach(function (s) {
    var u = byId(list(state.users), s.id);
    if (!u) return;
    var got = u.bonuses || {};
    streakInfo(list(state.items), s.id, now()).perfect.forEach(function (p) {
      var def = bonusFor(state.streakAmounts, p.n);
      if (got[p.day] !== undefined || def <= 0) return;
      var key = "bonus_" + s.id + "_" + p.day;
      h += '<div class="card bonus"><div class="note">🔥 Серия: ' + E(s.name) + "</div><b>" + p.n + "-й идеальный день подряд · " + E(dayLabel(p.day)) + "</b>" +
        '<div class="row"><input type="number" min="0" step="1" value="' + def + '" data-keep="' + E(key) + '">' +
        '<button class="btn small" data-action="giveBonus" data-uid="' + E(s.id) + '" data-day="' + E(p.day) + '" data-def="' + def + '">Выдать бонус</button></div></div>';
    });
  });
  return h;
}

function blockHtml(uid, day, kind) {
  var k = KINDS[kind];
  var its = itemsOf(uid, day, kind);
  var t = now();
  var ph = phase(day, kind, t);
  var w = blockWindow(day, kind);
  var h = '<section class="block bl-' + kind + '"><div class="block-head"><span class="bk"><span class="em">' + k.emoji + "</span>" + E(k.name) +
    '</span><span class="bt">' + E(windowText(kind)) + "</span></div>";

  if (!its.length) {
    h += '<div class="note">На сегодня здесь ничего нет.</div>';
    return h + "</section>";
  }

  var started = isStarted(uid, day, kind, its);
  if (ph === "before") {
    h += '<div class="timerline"><span class="tlabel">Откроется через</span>' + countdown(w.opensAt) + "</div>";
    h += '<div class="note">' + E(k.unit) + ": " + its.length + "</div>";
  } else if (ph === "open" && !started) {
    h += '<div class="ctarow"><div class="timerline"><span class="tlabel">Закроется через</span>' + countdown(w.closesAt) +
      '</div><button class="btn" data-action="startBlock" data-day="' + E(day) + '" data-kind="' + E(kind) + '">Начать →</button></div>';
    h += '<div class="note">' + E(k.unit) + ": " + its.length + "</div>";
  } else if (ph === "open" && started) {
    h += '<div class="timerline small"><span class="tlabel">Осталось</span>' + countdown(w.closesAt) + "</div>";
    its.forEach(function (it) { h += itemCard(it, true); });
  } else if (started) {
    its.forEach(function (it) { h += itemCard(it, false); });
  } else {
    var pen = byId(list(state.penalties), uid + "_" + day + "_" + kind);
    h += '<div class="note bad">Не начато.' + (pen && pen.amount ? " Штраф −" + E(pen.amount) + " ❄" : "") + "</div>";
  }
  return h + "</section>";
}

function itemCard(it, open) {
  if (it.kind === "test") return testCard(it, open);
  if (it.kind === "task") return taskCard(it, open);
  return quizCard(it, open);
}

function cardTop(it) {
  var h = '<div class="qcard"><div class="qtop"><b>' + E(it.title) + '</b><span class="reward">+' + E(it.reward) + " ❄</span></div>";
  if (it.description) h += '<div class="desc">' + E(it.description) + "</div>";
  return h;
}

function testCard(it, open) {
  var st = it.status || "new";
  var id = E(it.id);
  var h = cardTop(it);
  if (it.hintBought) {
    var ht = state.hints ? state.hints[it.id] : null;
    h += '<div class="hint">💡 ' + (ht ? E(ht) : "Подсказка загружается…") + "</div>";
  }
  if (st === "new") {
    if (open) {
      h += '<textarea class="answer" rows="3" placeholder="Твой ответ" data-keep="ans_' + id + '"></textarea>';
      h += '<div class="row">';
      if (it.hasHint && !it.hintBought) {
        h += '<button class="btn ghost" data-action="buyHint" data-id="' + id + '">💡 Подсказка (−' + HINT_COST + " ❄)</button>";
      }
      h += '<button class="btn" data-action="answerTest" data-id="' + id + '">Отправить ответ</button></div>';
      h += '<div class="note">После отправки ответ изменить нельзя.</div>';
    } else {
      h += '<div class="note bad">Время вышло, ответа нет.</div>';
    }
  } else {
    h += '<div class="given">Твой ответ: ' + E(it.answer) + "</div>";
    if (st === "wait") h += '<div class="tag wait">⏳ Ждёт проверки</div>';
    else if (st === "ok") h += '<div class="tag ok">✓ Верно! +' + E(it.reward) + " ❄</div>";
    else h += '<div class="tag no">✗ Неверно</div>';
  }
  return h + "</div>";
}

function taskCard(it, open) {
  var st = it.status || "new";
  var id = E(it.id);
  var h = cardTop(it);
  if (st === "new") {
    if (open) {
      var ph = state.drafts && state.drafts[it.id] ? state.drafts[it.id] : [];
      if (ph.length) {
        h += '<div class="thumbs">';
        ph.forEach(function (p, n) {
          h += '<div class="thumb"><img src="' + E(p) + '" alt="">' +
            '<button class="x" data-action="removePhoto" data-id="' + id + '" data-n="' + n + '">✕</button></div>';
        });
        h += "</div>";
      }
      h += '<div class="row">';
      if (ph.length < 6) {
        h += '<label class="btn ghost">📷 Добавить фото<input type="file" accept="image/*" multiple hidden data-photo="' + id + '"></label>';
      }
      h += '<button class="btn" data-action="submitTask" data-id="' + id + '"' + (ph.length ? "" : " disabled") + ">Готово</button></div>";
      h += '<div class="note">Фото: ' + ph.length + " из 6. Нужно хотя бы одно.</div>";
    } else {
      h += '<div class="note bad">Время вышло, задание не сдано.</div>';
    }
  } else {
    h += '<div class="note">Фото отправлено: ' + E(it.photoCount || 0) + "</div>";
    if (st === "wait") h += '<div class="tag wait">⏳ Ждёт проверки</div>';
    else if (st === "ok") h += '<div class="tag ok">✓ Принято +' + E(it.reward) + " ❄</div>";
    else h += '<div class="tag no">✗ Не принято</div>';
  }
  return h + "</div>";
}

function quizCard(it, open) {
  var st = it.status || "new";
  var id = E(it.id);
  var answered = st !== "new";
  var opts = it.options || [];
  var h = cardTop(it);
  h += '<div class="opts">';
  opts.forEach(function (o, i) {
    var cls = "opt";
    if (answered && it.chosen !== undefined && it.chosen !== null && Number(it.chosen) === i) {
      cls += it.ok === true || st === "ok" ? " ok" : " no";
    }
    var can = open && !answered;
    h += '<button class="' + cls + '"' + (can ? ' data-action="pickQuiz" data-id="' + id + '" data-i="' + i + '"' : " disabled") + ">" + E(o) + "</button>";
  });
  h += "</div>";
  if (answered) {
    if (it.ok === true || st === "ok") h += '<div class="tag ok">✓ Верно! +' + E(it.reward) + " ❄</div>";
    else h += '<div class="tag no">✗ Неверно</div>';
  } else if (!open) {
    h += '<div class="note bad">Время вышло.</div>';
  }
  return h + "</div>";
}

/* ---------- СЕСТРА: Подарки ---------- */
function sisterGifts() {
  var uid = state.user.id;
  var sh = state.shop || {};
  var bal = userBalance(uid);
  var h = '<div class="hero">' + art.gift + "<h2>Магазин подарков</h2></div>";
  if (state.shopOpen) {
    h += '<div class="card"><div class="tag ok">🟢 Магазин открыт</div></div>';
  } else {
    h += '<div class="card"><div class="tag wait">🔒 Магазин закрыт</div>';
    if (sh.opensAt && sh.opensAt > now()) {
      h += '<div class="note">Откроется: ' + E(chelDT(sh.opensAt)) + " (время Челябинска)</div>";
      h += '<div class="note">Осталось: ' + countdown(sh.opensAt) + "</div>";
    } else {
      h += '<div class="note">Дед Мороз ещё не назначил время открытия.</div>';
    }
    h += "</div>";
  }

  var gifts = list(state.gifts);
  if (!gifts.length) h += '<div class="note">Подарков пока нет.</div>';
  gifts.forEach(function (g) {
    if (state.shopOpen) {
      var nm = secretName(g.id) || "Подарок";
      var can = bal >= (g.price || 0);
      h += '<div class="card giftrow"><div class="grow" style="word-break:break-word"><b>' + E(g.emoji || "🎁") + " " + E(nm) + "</b>" +
        '<div class="note">' + E(g.price) + " ❄" + (can ? "" : " · не хватает " + ((g.price || 0) - bal) + " ❄") + "</div></div>" +
        '<button class="btn small" data-action="orderGift" data-id="' + E(g.id) + '"' + (can ? "" : " disabled") + ">Заказать</button></div>";
    } else {
      h += '<div class="card giftrow"><div class="grow"><b>🎁 ???</b><div class="note">Цена: ' + E(g.price) + " ❄</div></div></div>";
    }
  });

  h += '<h3 class="sec">Мои идеи</h3>';
  h += '<button class="btn" data-action="newIdea">💡 Предложить идею</button>';
  var ideas = list(state.ideas).filter(function (i) { return i.userId === uid && i.type !== "app"; }).sort(byCreated).reverse();
  if (!ideas.length) h += '<div class="note">Идей пока нет. Видишь только ты и Дед Мороз.</div>';
  ideas.forEach(function (i) {
    var s = i.status === "ok" ? '<span class="tag ok">✓ Принята, подарок в магазине</span>'
      : i.status === "no" ? '<span class="tag no">✗ Отклонена</span>'
      : '<span class="tag wait">⏳ Ждёт Деда Мороза</span>';
    h += '<div class="card giftrow"><div class="grow" style="word-break:break-word"><b>' + E(i.name) + "</b></div>" + s + "</div>";
  });
  return h;
}

/* ---------- СЕСТРА: Заказы ---------- */
function sisterOrders() {
  var uid = state.user.id;
  var orders = list(state.orders).filter(function (o) { return o.userId === uid; }).sort(byCreated).reverse();
  if (!orders.length) return '<div class="note">Заказов пока нет.</div>';
  var h = "";
  orders.forEach(function (o) {
    var s = o.status === "done" ? '<span class="tag ok">🎁 Выдано</span>'
      : o.status === "refunded" ? '<span class="tag no">↩ Возвращено ❄</span>'
      : '<span class="tag wait">⏳ Ждёт Деда Мороза</span>';
    h += '<div class="card giftrow"><div class="grow" style="word-break:break-word"><b>' + E(o.name) + '</b><div class="note">' + E(o.price) + " ❄ · " +
      E(chelDT(num(o.createdAt))) + "</div></div>" + s + "</div>";
  });
  return h;
}

/* ---------- ДЕД МОРОЗ: Проверка ---------- */
function santaCheck() {
  var h = bonusCards();
  var count = h ? 1 : 0;

  list(state.ideas).filter(function (i) { return i.status === "wait" && i.type !== "app"; }).sort(byCreated).forEach(function (i) {
    count++;
    h += '<div class="card"><div class="note">💡 Идея от ' + E(userName(i.userId)) + "</div>" +
      '<div class="desc" style="word-break:break-word"><b>' + E(i.name) + "</b></div>" +
      '<form data-form="approveIdea" data-id="' + E(i.id) + '" class="row">' +
      '<input type="number" name="price" min="1" step="1" placeholder="Цена, ❄" required>' +
      '<button class="btn small" type="submit">Одобрить</button>' +
      '<button class="btn small ghost" type="button" data-action="rejectIdea" data-id="' + E(i.id) + '">Отклонить</button>' +
      "</form></div>";
  });

  list(state.items).filter(function (it) { return it.status === "wait" && it.kind === "test"; }).sort(byCreated).forEach(function (it) {
    count++;
    h += '<div class="card"><div class="note">📝 Тест · ' + E(userName(it.userId)) + " · " + E(it.day) + "</div>" +
      "<b>" + E(it.title) + "</b>" +
      (it.description ? '<div class="desc">' + E(it.description) + "</div>" : "") +
      '<div class="given">Ответ: ' + E(it.answer) + "</div>" +
      (it.hintBought ? '<div class="note">Подсказка куплена</div>' : "") +
      '<div class="note">Награда: ' + E(it.reward) + " ❄</div>" +
      '<div class="row"><button class="btn small" data-action="reviewTest" data-id="' + E(it.id) + '" data-ok="1">✓ Верно</button>' +
      '<button class="btn small bad" data-action="reviewTest" data-id="' + E(it.id) + '" data-ok="0">✗ Неверно</button></div></div>';
  });

  list(state.items).filter(function (it) { return it.status === "wait" && it.kind === "task"; }).sort(byCreated).forEach(function (it) {
    count++;
    h += '<div class="card"><div class="note">📸 Задание · ' + E(userName(it.userId)) + " · " + E(it.day) + "</div>" +
      "<b>" + E(it.title) + "</b>" +
      '<div class="note">Фото: ' + E(it.photoCount || 0) + " · награда " + E(it.reward) + " ❄</div>" +
      '<div class="row"><button class="btn small" data-action="openTaskReview" data-id="' + E(it.id) + '">Посмотреть фото</button>' +
      '<button class="btn small ghost" data-action="rejectTask" data-id="' + E(it.id) + '">Отклонить</button></div></div>';
  });

  list(state.tasks).filter(function (tk) { return tk.status === "wait"; }).forEach(function (tk) {
    count++;
    h += '<div class="card"><div class="note">✨ Постоянное дело · ' + E(userName(tk.doneBy)) + "</div>" +
      "<b>" + E(tk.emoji || "✨") + " " + E(tk.title || tk.name) + "</b>" +
      '<div class="note">Награда: ' + E(tk.reward) + " ❄</div>" +
      '<div class="row"><button class="btn small ghost" data-action="openChoreReview" data-id="' + E(tk.id) + '">Фото до/после</button>' +
      '<button class="btn small" data-action="approveOld" data-id="' + E(tk.id) + '">Принять</button>' +
      '<button class="btn small ghost" data-action="rejectOld" data-id="' + E(tk.id) + '">Отклонить</button></div></div>';
  });

  list(state.ideas).filter(function (i) { return i.type === "app"; }).sort(byCreated).forEach(function (i) {
    count++;
    h += '<div class="card"><div class="note">💌 Предложение по приложению · ' + E(userName(i.userId)) + "</div>" +
      '<div class="desc" style="word-break:break-word">' + E(i.name) + "</div>" +
      '<button class="btn small" data-action="readAppIdea" data-id="' + E(i.id) + '">Убрать</button></div>';
  });
  h += '<button class="btn ghost" data-action="openHistory">🖼 История фото за неделю</button>';

  if (!count) h += '<div class="note">Проверять пока нечего ✨</div>';
  return h;
}

/* ---------- ДЕД МОРОЗ: Задания ---------- */
function statusText(it) {
  if (it.status === "wait") return "⏳ ждёт проверки";
  if (it.status === "ok") return "✓ выполнено";
  if (it.status === "no") return "✗ не принято";
  return "не сдано";
}

function santaItemRow(it) {
  var h = '<div class="irow"><div class="grow"><b>' + E(it.title) + '</b> <span class="who">' + E(userName(it.userId)) + "</span>" +
    '<div class="note">+' + E(it.reward) + " ❄ · " + statusText(it) + "</div>";
  if (it.kind === "quiz" && it.options) {
    h += '<div class="optline">';
    it.options.forEach(function (o, i) {
      h += '<span class="' + (i === Number(it.correct) ? "okopt" : "") + '">' + (i === Number(it.correct) ? "✓ " : "") + E(o) + "</span> ";
    });
    h += "</div>";
  }
  if (it.kind === "test" && it.hasHint) h += '<div class="note">Есть подсказка' + (it.hintBought ? " (куплена)" : "") + "</div>";
  h += '</div><button class="icon" data-action="deleteItem" data-id="' + E(it.id) + '">🗑</button></div>';
  return h;
}

function santaTasks() {
  var today = dayOf(now());
  var set = {};
  set[today] = 1;
  set[addDays(today, 1)] = 1;
  // прошедшие дни остаются в панели ещё 2 суток
  var from = addDays(today, -2);
  list(state.items).forEach(function (it) { if (it.day && it.day >= from) set[it.day] = 1; });
  // порядок: сегодня (всегда сверху), потом будущие, потом прошедшие
  var all = Object.keys(set).sort();
  var days = [today]
    .concat(all.filter(function (d) { return d > today; }))
    .concat(all.filter(function (d) { return d < today; }).reverse());

  var h = '<div class="row"><button class="btn" data-action="newItem" data-day="' + E(today) + '" data-kind="test">＋ Добавить на любую дату</button></div>';
  h += '<div class="note">Окна показаны по Челябинску (ЧЛБ) и по Москве (МСК).</div>';
  days.forEach(function (d) {
    h += '<div class="card"><div class="dayhead">' + E(dayLabel(d)) + (d === today ? " · сегодня" : "") + "</div>";
    KIND_ORDER.forEach(function (kind) {
      var k = KINDS[kind];
      var its = itemsAt(d, kind);
      h += '<div class="block bl-' + kind + '"><div class="block-head"><span class="bk"><span class="em">' + k.emoji + "</span>" + E(k.name) + '</span><span class="bt">ЧЛБ ' + E(windowText(kind)) + "</span>" +
        '<button class="icon" data-action="newItem" data-day="' + E(d) + '" data-kind="' + E(kind) + '">＋</button></div>' +
        '<div class="note">МСК ' + E(mskWindowText(kind)) + "</div>";
      if (!its.length) h += '<div class="note">Пусто</div>';
      its.forEach(function (it) { h += santaItemRow(it); });
      h += "</div>";
    });
    h += "</div>";
  });

  h += '<h3 class="sec">Постоянные дела</h3>';
  var tasks = list(state.tasks);
  if (!tasks.length) h += '<div class="note">Пока дел нет.</div>';
  tasks.forEach(function (tk) {
    h += '<div class="card taskrow"><div class="grow"><b>' + E(tk.emoji || "✨") + " " + E(tk.title || tk.name) + "</b>" +
      '<div class="note">+' + E(tk.reward) + " ❄" + (choreStatus(tk, now()) === "new" ? "" : " · " + E(userName(tk.doneBy))) + "</div></div>" +
      (choreStatus(tk, now()) === "doing" ? '<button class="btn small ghost" data-action="freeChore" data-id="' + E(tk.id) + '">Освободить</button>' : "") +
      '<button class="icon" data-action="deleteTask" data-id="' + E(tk.id) + '">🗑</button></div>';
  });
  h += '<button class="btn" data-action="newPTask">＋ Постоянное дело</button>';
  return h;
}

/* ---------- ДЕД МОРОЗ: Подарки ---------- */
function santaGifts() {
  var sh = state.shop || {};
  var h = '<div class="card"><h3>Магазин</h3>';
  if (state.shopOpen) {
    h += '<div class="tag ok">🟢 Магазин открыт</div>' +
      '<button class="btn bad" data-action="closeShop">Закрыть магазин</button>';
  } else {
    h += '<div class="tag wait">🔒 Магазин закрыт</div>';
    if (sh.opensAt && sh.opensAt > now()) {
      h += '<div class="note">Откроется: ' + E(chelDT(sh.opensAt)) + " (ЧЛБ) · " + E(mskDT(sh.opensAt)) + " (МСК)</div>" +
        '<div class="note">Осталось: ' + countdown(sh.opensAt) + "</div>";
    }
    h += '<button class="btn" data-action="openShopNow">Открыть магазин сейчас</button>';
  }
  h += '<form data-form="setTimer" class="row">' +
    '<input type="datetime-local" name="at" required value="' + (sh.opensAt ? E(chelInput(sh.opensAt)) : "") + '" data-keep="timer_at">' +
    '<button class="btn small" type="submit">Поставить таймер</button></form>' +
    '<div class="note">Время вводится по Челябинску (Москва на 2 часа раньше).</div></div>';

  h += '<h3 class="sec">Подарки</h3>';
  var gifts = list(state.gifts);
  if (!gifts.length) h += '<div class="note">Подарков пока нет.</div>';
  gifts.forEach(function (g) {
    h += '<div class="card giftrow"><div class="grow" style="word-break:break-word"><b>' + E(g.emoji || "🎁") + " " + E(secretName(g.id) || "Подарок") + "</b>" +
      '<div class="note">' + E(g.price) + " ❄</div></div>" +
      '<button class="icon" data-action="openGift" data-id="' + E(g.id) + '">✏️</button>' +
      '<button class="icon" data-action="deleteGift" data-id="' + E(g.id) + '">🗑</button></div>';
  });
  h += '<button class="btn" data-action="openGift">＋ Подарок</button>';

  h += '<h3 class="sec">Заказы</h3>';
  var orders = list(state.orders).sort(byCreated).reverse();
  var fresh = orders.filter(function (o) { return o.status === "new"; });
  var old = orders.filter(function (o) { return o.status !== "new"; }).slice(0, 10);
  if (!fresh.length) h += '<div class="note">Новых заказов нет.</div>';
  fresh.forEach(function (o) {
    h += '<div class="card"><div style="word-break:break-word"><b>' + E(o.name) + "</b></div>" +
      '<div class="note">' + E(userName(o.userId)) + " · " + E(o.price) + " ❄ · " + E(chelDT(num(o.createdAt))) + " (ЧЛБ)</div>" +
      '<div class="row"><button class="btn small" data-action="doneOrder" data-id="' + E(o.id) + '">Выдано</button>' +
      '<button class="btn small ghost" data-action="refundOrder" data-id="' + E(o.id) + '">Вернуть ❄</button></div></div>';
  });
  if (old.length) {
    h += '<div class="note">Недавние:</div>';
    old.forEach(function (o) {
      h += '<div class="card giftrow"><div class="grow" style="word-break:break-word"><b>' + E(o.name) + '</b><div class="note">' + E(userName(o.userId)) + "</div></div>" +
        (o.status === "done" ? '<span class="tag ok">Выдано</span>' : '<span class="tag no">Возвращено</span>') + "</div>";
    });
  }
  return h;
}

/* ---------- ДЕД МОРОЗ: Сёстры ---------- */
function santaSisters() {
  var h = "";
  SISTERS.forEach(function (s) {
    h += '<div class="card giftrow"><div class="grow"><b>' + E(s.name) + '</b><div class="note">Баланс: ❄ ' + userBalance(s.id) + "</div></div>" +
      '<button class="btn small" data-action="openBalance" data-id="' + E(s.id) + '">Изменить</button></div>';
  });
  var amounts = state.streakAmounts || DEFAULT_BONUSES;
  h += '<h3 class="sec">Бонусы за серию</h3><div class="card"><div class="note">Сколько ❄ давать за 1-й, 2-й, 3-й… идеальный день подряд. Через запятую. Последнее число действует и дальше.</div>' +
    '<form data-form="streak"><input type="text" name="amounts" inputmode="decimal" required value="' + E(amounts.join(", ")) + '" data-keep="streak_amounts">' +
    '<button class="btn small" type="submit">Сохранить</button></form></div>';
  h += '<h3 class="sec">Последние штрафы</h3>';
  var pens = list(state.penalties).sort(byCreated).reverse().slice(0, 10);
  if (!pens.length) h += '<div class="note">Штрафов нет.</div>';
  pens.forEach(function (p) {
    var k = KINDS[p.kind];
    h += '<div class="card giftrow"><div class="grow"><b>' + E(userName(p.userId)) + "</b>" +
      '<div class="note">' + (k ? k.emoji + " " + E(k.name) : E(p.kind)) + " · " + E(p.day) + "</div></div>" +
      '<span class="tag no">−' + E(p.amount) + " ❄</span></div>";
  });
  return h;
}

/* ---------- ОКНА (модальные) ---------- */
function wrap(inner, sticky) {
  return '<div class="backdrop"' + (sticky ? "" : ' data-action="closeModal" data-backdrop="1"') + '><div class="modal">' + inner + "</div></div>";
}
function closeBtn(text) {
  return '<button class="btn ghost" type="button" data-action="closeModal">' + (text || "Отмена") + "</button>";
}

export function renderModal() {
  var m = state.modal;
  if (!m || !state.user) return "";
  if (m.type === "history" || m.type === "choreReview") return photosModal(m);
  if (m.type === "warn") return warnModal();
  if (m.type === "penalty") return penaltyModal();
  if (m.type === "idea") return ideaModal();
  if (m.type === "taskReview") return reviewModal(m);
  if (m.type === "newItem") return newItemModal(m);
  if (m.type === "ptask") return ptaskModal();
  if (m.type === "gift") return giftModal(m);
  if (m.type === "balance") return balanceModal(m);
  return "";
}

function photosModal(m) {
  var h = "<h2>" + (m.type === "history" ? "🖼 Фото за неделю" : E(m.title)) + "</h2>";
  if (!m.photos.length) h += '<div class="note">Фото нет.</div>';
  m.photos.forEach(function (p) {
    var it = p.itemId ? byId(list(state.items), p.itemId) : null;
    h += '<div class="note">' + E(userName(p.userId)) + " · " + E(p.title || (it && it.title) || "Задание") +
      (p.phase ? (p.phase === "before" ? " · ДО" : " · ПОСЛЕ") : "") + " · " + E(chelDT(p.createdAt)) + " (ЧЛБ)</div>" +
      '<img class="bigphoto" loading="lazy" src="' + E(p.data) + '" alt="">';
  });
  return wrap(h + closeBtn("Закрыть"));
}

function warnModal() {
  var h = "<h2>⚠️ ВНИМАНИЕ!!!</h2>";
  h += "<p>Каждый день у тебя три окна (время Челябинска):</p><ul class=\"wlist\">";
  KIND_ORDER.forEach(function (kind) {
    var k = KINDS[kind];
    h += "<li>" + k.emoji + " <b>" + E(k.name) + "</b>: " + E(windowText(kind)) + "</li>";
  });
  h += "</ul>";
  h += "<p>Если в окне есть задание, а ты не нажала «Начать», то штраф <b>−" + PENALTY + " ❄</b> за каждое такое окно.</p>";
  h += '<button class="btn big" data-action="ackWarn">Понятно</button>';
  return wrap(h, true);
}

function penaltyModal() {
  var uid = state.user.id;
  var pens = list(state.penalties).filter(function (p) { return p.userId === uid && !p.seen; });
  var h = "<h2>😔 Штраф</h2>";
  if (!pens.length) h += "<p>Новых штрафов нет.</p>";
  pens.forEach(function (p) {
    var k = KINDS[p.kind];
    h += "<p>−" + E(p.amount) + " ❄: " + (k ? k.emoji + " " + E(k.name) : E(p.kind)) + ", " + E(dayLabel(p.day)) + " (не начато вовремя)</p>";
  });
  h += '<button class="btn big" data-action="dismissPenalty">Понятно</button>';
  return wrap(h, true);
}

function ideaModal() {
  return wrap("<h2>💡 Идея подарка</h2>" +
    '<form data-form="idea">' +
    '<textarea name="name" rows="5" required maxlength="500" placeholder="Что хочешь получить? Вставь сюда ссылку на товар. Если это одежда или обувь, напиши ещё и размер."></textarea>' +
    '<div class="note">Увидит только Дед Мороз. Он назначит цену.</div>' +
    '<div class="row"><button class="btn" type="submit">Отправить</button>' + closeBtn() + "</div></form>");
}

function reviewModal(m) {
  var it = byId(list(state.items), m.itemId);
  var h = "<h2>📸 Проверка задания</h2>";
  if (!it) return wrap(h + "<p>Задание не найдено.</p>" + closeBtn("Закрыть"));
  h += "<p><b>" + E(it.title) + "</b> · " + E(userName(it.userId)) + "</p>";
  var ph = m.photos || [];
  if (!ph.length) h += '<div class="note">Фото загружаются…</div>';
  ph.forEach(function (p) { h += '<img class="bigphoto" src="' + E(p) + '" alt="">'; });
  h += '<form data-form="acceptTask" data-id="' + E(it.id) + '">' +
    '<label class="lbl">Награда, ❄</label>' +
    '<input type="number" name="reward" min="0" step="1" value="' + E(it.reward) + '" required>' +
    '<div class="row"><button class="btn" type="submit">Принять</button>' +
    '<button class="btn bad" type="button" data-action="rejectTask" data-id="' + E(it.id) + '">Отклонить</button></div></form>' +
    closeBtn("Закрыть");
  return wrap(h);
}

function newItemModal(m) {
  var kind = m.kind || "test";
  var sel = "";
  KIND_ORDER.forEach(function (k) {
    sel += '<option value="' + k + '"' + (k === kind ? " selected" : "") + ">" + KINDS[k].emoji + " " + E(KINDS[k].name) + "</option>";
  });
  var who = '<option value="all">Обеим</option>';
  SISTERS.forEach(function (s) { who += '<option value="' + E(s.id) + '">' + E(s.name) + "</option>"; });
  var cor = "";
  for (var i = 1; i <= 4; i++) cor += '<option value="' + i + '">' + i + "</option>";

  var h = "<h2>Новое задание</h2>" +
    '<form data-form="newItem" data-kind="' + E(kind) + '">' +
    '<label class="lbl">Что это</label><select name="kind" data-kindswitch>' + sel + "</select>" +
    '<label class="lbl">Дата</label><input type="date" name="day" required value="' + E(m.day) + '">' +
    '<label class="lbl">Кому</label><select name="who">' + who + "</select>" +
    '<label class="lbl">Название / вопрос</label><input type="text" name="title" required maxlength="200">' +
    '<label class="lbl">Описание (можно пусто)</label><textarea name="desc" rows="2"></textarea>' +
    '<label class="lbl">Награда, ❄</label><input type="number" name="reward" min="0" step="1" value="5" required>' +
    '<div class="k-test"><label class="lbl">Платная подсказка (можно пусто)</label><textarea name="hint" rows="2"></textarea></div>' +
    '<div class="k-quiz"><label class="lbl">Варианты ответа (минимум два)</label>' +
    '<input type="text" name="o1" placeholder="Вариант 1">' +
    '<input type="text" name="o2" placeholder="Вариант 2">' +
    '<input type="text" name="o3" placeholder="Вариант 3 (можно пусто)">' +
    '<input type="text" name="o4" placeholder="Вариант 4 (можно пусто)">' +
    '<label class="lbl">Номер правильного варианта</label><select name="correct">' + cor + "</select></div>" +
    '<div class="row"><button class="btn" type="submit" name="more" value="0">Добавить</button>' +
    '<button class="btn ghost" type="submit" name="more" value="1">Добавить и ещё</button></div>' +
    closeBtn("Закрыть") + "</form>";
  return wrap(h);
}

function ptaskModal() {
  return wrap("<h2>Постоянное дело</h2>" +
    '<form data-form="ptask">' +
    '<input type="text" name="title" placeholder="Например: помыть посуду" required maxlength="80">' +
    '<label class="lbl">Награда, ❄</label><input type="number" name="reward" min="0" step="1" value="3" required>' +
    '<div class="row"><button class="btn" type="submit">Добавить</button>' + closeBtn() + "</div></form>");
}

function giftModal(m) {
  var g = m.id ? byId(list(state.gifts), m.id) : null;
  var nm = g ? secretName(g.id) || "" : "";
  return wrap("<h2>" + (g ? "Изменить подарок" : "Новый подарок") + "</h2>" +
    '<form data-form="gift"' + (g ? ' data-id="' + E(g.id) + '"' : "") + ">" +
    '<input type="text" name="name" placeholder="Название" required maxlength="500" value="' + E(nm) + '">' +
    '<input type="text" name="emoji" placeholder="Смайлик" maxlength="4" value="' + E(g ? g.emoji || "🎁" : "🎁") + '">' +
    '<label class="lbl">Цена, ❄</label><input type="number" name="price" min="1" step="1" required value="' + E(g ? g.price : "") + '">' +
    '<div class="row"><button class="btn" type="submit">Сохранить</button>' + closeBtn() + "</div></form>");
}

function balanceModal(m) {
  return wrap("<h2>Баланс: " + E(userName(m.id)) + "</h2>" +
    "<p>Сейчас: ❄ " + userBalance(m.id) + "</p>" +
    '<form data-form="balance" data-id="' + E(m.id) + '">' +
    '<label class="lbl">Изменить на (например 5 или -3)</label>' +
    '<input type="number" name="delta" step="1" required>' +
    '<div class="note">Ниже нуля баланс не опускается.</div>' +
    '<div class="row"><button class="btn" type="submit">Применить</button>' + closeBtn() + "</div></form>");
}
