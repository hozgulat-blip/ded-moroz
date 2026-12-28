// Фоновая проверка новостей и уведомления. Работает без экрана приложения,
// Android запускает её примерно раз в 15 минут (иногда реже).
var HOUR = 3600000;
var KINDS = {
  test: { name: "Тест", from: 8, to: 15 },
  task: { name: "Задание", from: 15, to: 20 },
  quiz: { name: "Викторина", from: 20, to: 24 },
};
var SISTER_NAMES = { dasha: "Даша", veronika: "Вероника" };

function load(key, def) {
  try {
    var r = CapacitorKV.get(key);
    var v = r && typeof r === "object" ? r.value : r;
    return v ? JSON.parse(v) : def;
  } catch (e) {
    return def;
  }
}
function save(key, value) {
  CapacitorKV.set(key, JSON.stringify(value));
}

// день по Челябинску (UTC+5)
function dayOf(ms) {
  return new Date(ms + 5 * HOUR).toISOString().slice(0, 10);
}
function windowOf(day, kind) {
  var start = Date.parse(day + "T00:00:00+05:00");
  return { opensAt: start + KINDS[kind].from * HOUR, closesAt: start + KINDS[kind].to * HOUR };
}

var nextId = 0;
function notify(title, body) {
  nextId += 1;
  CapacitorNotifications.schedule([
    { id: (Math.floor(Date.now() / 1000) % 1000000) * 100 + (nextId % 100), title: title, body: body, autoCancel: true },
  ]);
}

async function post(url, body, token) {
  var headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  var res = await fetch(url, { method: "POST", headers: headers, body: JSON.stringify(body) });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}

function plain(v) {
  if (!v) return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue;
  return null;
}

async function query(s, token, col, field, value) {
  var q = { from: [{ collectionId: col }] };
  if (field) {
    q.where = { fieldFilter: { field: { fieldPath: field }, op: "EQUAL", value: { stringValue: value } } };
  }
  var rows = await post(
    "https://firestore.googleapis.com/v1/projects/" + s.projectId + "/databases/(default)/documents:runQuery",
    { structuredQuery: q },
    token
  );
  return rows
    .filter(function (r) { return r.document; })
    .map(function (r) {
      var o = { id: r.document.name.split("/").pop() };
      var f = r.document.fields || {};
      Object.keys(f).forEach(function (k) { o[k] = plain(f[k]); });
      return o;
    });
}

// silent = приложение открыто: всё видимое считаем уже прочитанным
async function checkSister(s, token, seen, silent) {
  var t = Date.now();
  var items = await query(s, token, "items", "userId", s.userId);
  var chores = await query(s, token, "tasks");

  var published = 0;
  items.forEach(function (it) {
    var key = "item:" + it.id;
    if (seen[key]) return;
    seen[key] = t;
    // уже открытые задания попадут в уведомление «готово» ниже
    if ((it.status || "new") === "new" && it.opensAt > t) published += 1;
  });
  chores.forEach(function (c) {
    var key = "chore:" + c.id;
    if (seen[key]) return;
    seen[key] = t;
    published += 1;
  });
  if (published && !silent) notify("🎅 Новое задание!", "Дед Мороз опубликовал задание. Загляни в приложение.");

  items.forEach(function (it) {
    if (!KINDS[it.kind] || (it.status || "new") !== "new") return;
    if (!(t >= it.opensAt && t < it.closesAt)) return;
    var key = "ready:" + it.day + ":" + it.kind;
    if (seen[key]) return;
    seen[key] = t;
    notify("❄️ Задание готово", KINDS[it.kind].name + " уже можно выполнять!");
  });
}

async function checkSanta(s, token, seen, silent) {
  var t = Date.now();
  var today = dayOf(t);
  var todayItems = await query(s, token, "items", "day", today);
  var oldItems = await query(s, token, "items", "day", dayOf(t - 24 * HOUR));
  var waiting = await query(s, token, "items", "status", "wait");
  var chores = await query(s, token, "tasks", "status", "wait");

  todayItems.concat(oldItems, waiting).forEach(function (it) {
    if ((it.status || "new") === "new") return;
    var key = "done:" + it.id;
    if (seen[key]) return;
    seen[key] = t;
    if (!silent) notify("✅ " + (SISTER_NAMES[it.userId] || "Сестра") + ": выполнено", it.title || "Задание");
  });
  chores.forEach(function (c) {
    var key = "chore:" + c.id + ":" + c.startedAt;
    if (seen[key]) return;
    seen[key] = t;
    if (!silent) notify("✅ " + (SISTER_NAMES[c.doneBy] || "Сестра") + ": дело сделано", c.title || "Постоянное дело");
  });

  // напомнить заранее (тест: с 00:00 МСК, остальное: за час), если кому-то ничего не добавлено
  Object.keys(KINDS).forEach(function (kind) {
    var opensAt = windowOf(today, kind).opensAt;
    // тест открывается в 06:00 МСК, поэтому напоминаем на 6 часов раньше, в полночь
    var lead = kind === "test" ? 6 * HOUR : HOUR;
    if (!(t >= opensAt - lead && t < opensAt)) return;
    var key = "remind:" + today + ":" + kind;
    if (seen[key]) return;
    var missing = Object.keys(SISTER_NAMES).filter(function (id) {
      return !todayItems.some(function (it) { return it.kind === kind && it.userId === id; });
    });
    if (!missing.length) return;
    seen[key] = t;
    notify(
      "⏰ Добавь задание",
      KINDS[kind].name + (kind === "test" ? " откроется в 06:00 МСК" : " откроется меньше чем через час") + ". Пусто у: " +
        missing.map(function (id) { return SISTER_NAMES[id]; }).join(", ")
    );
  });
}

async function check(silent) {
  var s = load("session", null);
  if (!s) return;
  var auth = await post("https://securetoken.googleapis.com/v1/token?key=" + s.apiKey, {
    grant_type: "refresh_token",
    refresh_token: s.refreshToken,
  });
  s.refreshToken = auth.refresh_token || s.refreshToken;
  save("session", s);
  var seen = load("seen", {});
  var fn = s.role === "santa" ? checkSanta : checkSister;
  await fn(s, auth.id_token, seen, silent);
  // забываем отметки, которые не нужны уже 60 дней
  Object.keys(seen).forEach(function (k) {
    if (k.indexOf("item:") !== 0 && k.indexOf("chore:") !== 0 && Date.now() - seen[k] > 60 * 24 * HOUR) delete seen[k];
  });
  save("seen", seen);
}

addEventListener("check", function (resolve, reject) {
  check(false).then(resolve).catch(function (e) {
    console.error(String(e));
    reject(e);
  });
});

addEventListener("session", function (resolve, reject, args) {
  var old = load("session", null);
  if (!old || old.userId !== args.userId) save("seen", {});
  save("session", {
    role: args.role,
    userId: args.userId,
    refreshToken: args.refreshToken,
    apiKey: args.apiKey,
    projectId: args.projectId,
  });
  check(true).then(resolve).catch(function (e) {
    console.error(String(e));
    reject(e);
  });
});

addEventListener("logout", function (resolve) {
  CapacitorKV.remove("session");
  CapacitorKV.remove("seen");
  resolve();
});
