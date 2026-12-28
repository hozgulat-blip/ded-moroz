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

// Сборщик Android не разрешает библиотеке упаковывать локальный .aar внутрь себя,
// поэтому движок фоновых задач подключаем в самом приложении.
const lib = "node_modules/@capacitor/background-runner/android/build.gradle";
const app = "android/app/build.gradle";
const aar = "src/main/libs/android-js-engine-release.aar";
if (fs.existsSync(lib) && fs.existsSync(app)) {
  const l = fs.readFileSync(lib, "utf8");
  fs.writeFileSync(lib, l.replace(`implementation files('${aar}')`, `compileOnly files('${aar}')`));
  const a = fs.readFileSync(app, "utf8");
  if (!a.includes("android-js-engine-release")) {
    fs.writeFileSync(app, a + `\ndependencies {\n    implementation files('../../node_modules/@capacitor/background-runner/android/${aar}')\n}\n`);
  }
}

// Иконка приложения
const res = "android/app/src/main/res";
if (fs.existsSync(res)) fs.cpSync("resources/android", res, { recursive: true });
