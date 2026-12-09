import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import puppeteer from "puppeteer-core";

const root = process.cwd();
const html = pathToFileURL(path.join(root, "dist", "b2-course.html")).href;
const candidates = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
].filter(Boolean);
let chrome = null;
for (const candidate of candidates) {
  try { await fs.access(candidate); chrome = candidate; break; } catch (e) {}
}
if (!chrome) throw new Error("Chrome/Edge not found. Set CHROME_PATH.");

const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push("PAGEERROR: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push("CONSOLE: " + m.text()); });
await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });

async function shot(name) {
  await page.screenshot({ path: path.join(root, "tmp", name + ".png"), fullPage: false });
  console.log("shot", name);
}

async function go(hash) {
  await page.goto(html + hash, { waitUntil: "load" });
  await new Promise((r) => setTimeout(r, 300));
}

await go("#/");
await shot("screen-home");

await go("#/m/1");
await shot("screen-module");

await go("#/m/1/grammar");
await shot("screen-grammar");

const input = await page.$("[data-input]");
if (input) {
  await input.type("have known");
  await page.keyboard.press("Enter");
  await new Promise((r) => setTimeout(r, 200));
  const cls = await page.evaluate(() => document.querySelector("[data-input]").className);
  console.log("gapfill class:", cls);
}
const btns = await page.$$("[data-mcq] .opt");
if (btns[1]) {
  await btns[1].click();
  await new Promise((r) => setTimeout(r, 200));
  const ok = await page.evaluate(() => !!document.querySelector("[data-mcq] .opt.ok"));
  console.log("mcq ok:", ok);
}

await go("#/m/11");
await shot("screen-module-11");

await go("#/m/11/vocab");
await shot("screen-vocab-11");
const speakBtn = await page.$("[data-act='speak']");
console.log("speak buttons:", (await page.$$("[data-act='speak']")).length, "first:", !!speakBtn);

await go("#/m/11/writing");
await shot("screen-writing-11");

await go("#/vocab");
await shot("screen-vocab-all");

await go("#/review");
await shot("screen-review");

await go("#/final");
await shot("screen-final");

await go("#/diagnostic");
await shot("screen-diagnostic");

const progress = await page.evaluate(() => localStorage.getItem("b2.progress"));
console.log("progress:", progress);
console.log("errors:", errors.length ? errors : "none");
await browser.close();
