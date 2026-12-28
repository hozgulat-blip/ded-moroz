// Связь приложения с фоновой проверкой уведомлений (public/runners/notify.js).
// В браузере ничего не делает.
import { Capacitor, registerPlugin } from "@capacitor/core";
import { firebaseConfig } from "./config.js";

const Runner = registerPlugin("BackgroundRunner");
const LABEL = "com.family.dedmoroz.notify";

function send(event, details) {
  return Runner.dispatchEvent({ label: LABEL, event: event, details: details || {} });
}

export async function startNotifications(user, refreshToken) {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await Runner.requestPermissions({ apis: ["notifications"] });
    await send("session", {
      role: user.role,
      userId: user.id,
      refreshToken: refreshToken,
      apiKey: firebaseConfig.apiKey,
      projectId: firebaseConfig.projectId,
    });
  } catch (e) {
    console.warn("notify", e);
  }
}

export function stopNotifications() {
  if (!Capacitor.isNativePlatform()) return;
  send("logout").catch(function (e) {
    console.warn("notify", e);
  });
}
