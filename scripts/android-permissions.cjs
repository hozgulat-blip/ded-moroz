// Модуль фоновых задач просит доступ к геолокации, он нам не нужен: убираем из APK.
const fs = require("fs");
const file = "android/app/src/main/AndroidManifest.xml";
if (fs.existsSync(file)) {
  let xml = fs.readFileSync(file, "utf8");
  if (!xml.includes("ACCESS_FINE_LOCATION")) {
    if (!xml.includes("xmlns:tools=")) {
      xml = xml.replace("<manifest ", '<manifest xmlns:tools="http://schemas.android.com/tools" ');
    }
    const lines = ["ACCESS_COARSE_LOCATION", "ACCESS_FINE_LOCATION", "ACCESS_BACKGROUND_LOCATION"]
      .map((p) => `    <uses-permission android:name="android.permission.${p}" tools:node="remove" />\n`)
      .join("");
    fs.writeFileSync(file, xml.replace("</manifest>", lines + "</manifest>"));
  }
}
