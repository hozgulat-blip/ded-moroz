// Картинки нарисованы прямо в коде, поэтому работают без интернета
function svg(body) {
  return '<svg class="art" viewBox="0 0 120 120" aria-hidden="true">' + body + "</svg>";
}
export const art = {
  santa: svg('<circle cx="60" cy="60" r="56" fill="#7c3aed"/><path d="M28 52Q40 8 88 30l10 26z" fill="#ff2e7e"/><circle cx="98" cy="56" r="9" fill="#fff"/><rect x="26" y="46" width="68" height="13" rx="6" fill="#fff"/><circle cx="60" cy="68" r="22" fill="#ffd2b0"/><path d="M34 70q6 46 26 42 20 4 26-42-12 14-26 6-14 8-26-6z" fill="#fff"/><circle cx="51" cy="65" r="3.5" fill="#22103f"/><circle cx="69" cy="65" r="3.5" fill="#22103f"/><circle cx="60" cy="74" r="6" fill="#ff8a8a"/>'),
  gift: svg('<rect x="20" y="52" width="80" height="58" rx="10" fill="#ff2e7e"/><rect x="14" y="38" width="92" height="22" rx="8" fill="#ff5c9a"/><rect x="51" y="38" width="18" height="72" fill="#ffd60a"/><path d="M60 38C30 40 24 10 44 12s16 26 16 26zM60 38c30 2 36-28 16-26S60 38 60 38z" fill="#ffd60a"/>'),
};
