import fs from "node:fs/promises";
import path from "node:path";
import puppeteer from "puppeteer-core";
import { findChrome } from "./find-chrome.mjs";

const root = process.cwd();
const browser = await puppeteer.launch({
  executablePath: await findChrome(),
  headless: true,
});
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));

for (const [width, height] of [[1180, 800], [1024, 768], [820, 700], [640, 900]]) {
  await page.setViewport({ width, height });
  await page.goto("http://127.0.0.1:8765/", { waitUntil: "networkidle0" });
  await page.waitForSelector("#boot.hide");
  await page.click('.nav-item[data-view="dashboard"]');
  await new Promise((r) => setTimeout(r, 450));
  const info = await page.evaluate(() => ({
    overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    overflowY: document.documentElement.scrollHeight > document.documentElement.clientHeight,
    columns: getComputedStyle(document.querySelector(".module-grid")).gridTemplateColumns,
    sidebar: getComputedStyle(document.querySelector(".sidebar")).width,
    main: getComputedStyle(document.querySelector(".main")).marginLeft,
    topbar: document.querySelector(".topbar").getBoundingClientRect().height,
  }));
  console.log(width + "x" + height, info);
  await fs.mkdir(path.join(root, "tmp"), { recursive: true });
  await page.screenshot({ path: path.join(root, `tmp/app-${width}.png`), fullPage: false });
}

console.log("errors:", errors.length ? errors : "none");
await browser.close();
