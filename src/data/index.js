import { firebaseConfig } from "../config.js";

export const isDemo = !firebaseConfig.apiKey;

let impl;
export async function getBackend() {
  if (impl) return impl;
  impl = isDemo
    ? (await import("./local.js")).backend
    : (await import("./firebase.js")).backend;
  await impl.init();
  return impl;
}
