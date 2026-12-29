import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";

const output = "build/b2-english-course";
await mkdir(output + "/anki", { recursive: true });

const html = await readFile("dist/b2-course.html", "utf8");
const index = html.replace("</head>", `<link rel="manifest" href="manifest.webmanifest">
<link rel="apple-touch-icon" href="icon-180.png">
<link rel="icon" href="icon-192.png">
<meta name="theme-color" content="#0f766e">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="B2 English">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<script>
  if ("serviceWorker" in navigator) {
    window.__b2PWA = true;
    navigator.serviceWorker.register("./sw.js").then(function (reg) {
      reg.addEventListener("updatefound", function () {
        var next = reg.installing;
        if (!next) return;
        next.addEventListener("statechange", function () {
          if (next.state === "installed" && navigator.serviceWorker.controller) {
            var toast = document.getElementById("toast");
            if (toast) {
              toast.textContent = "Доступна нова версія курсу — оновіть сторінку.";
              toast.classList.add("show");
            }
          }
        });
      });
    }).catch(console.error);
  }
</script>
</head>`);

const assets = new Map([["index.html", index]]);
for (const file of ["manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png"]) {
  assets.set(file, await readFile("web/" + file));
}
for (const file of ["b2-course.pdf", "anki/b2-vocabulary.apkg", "anki/b2-vocabulary.tsv"]) {
  assets.set(file, await readFile("dist/" + file));
}

const worker = await readFile("web/sw.js", "utf8");
const hash = createHash("sha256").update(worker);
for (const [file, content] of assets) {
  hash.update(file).update(content);
  await writeFile(output + "/" + file, content);
}
await writeFile(output + "/sw.js", worker
  .replace("__VERSION__", hash.digest("hex"))
  .replace("__FILES__", JSON.stringify([...assets.keys()])));
