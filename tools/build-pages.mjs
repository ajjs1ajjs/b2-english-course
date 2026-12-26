import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";

const output = "build/b2-english-course";
await mkdir(output + "/anki", { recursive: true });

const html = await readFile("dist/b2-course.html", "utf8");
const index = html.replace("</head>", `<link rel="manifest" href="manifest.webmanifest">
<link rel="apple-touch-icon" href="icon-180.png">
<link rel="icon" href="icon-192.png">
<meta name="theme-color" content="#0f766e">
<script>
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(console.error);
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
