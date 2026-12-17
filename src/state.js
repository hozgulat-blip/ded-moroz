export const state = {
  config: [], users: [], tasks: [], gifts: [], orders: [],
  loaded: {},          // какие коллекции уже пришли
  session: null,       // { role: "sister", userId } | { role: "santa" }
  tab: null,
  demo: false,
  slow: false,         // долго нет данных
  fatal: null,         // текст критической ошибки
};

export const isSetUp = () => state.config.some((c) => c.id === "app");
export const allLoaded = () =>
  ["config", "users", "tasks", "gifts", "orders"].every((c) => state.loaded[c]);
export const userById = (id) => state.users.find((u) => u.id === id);
