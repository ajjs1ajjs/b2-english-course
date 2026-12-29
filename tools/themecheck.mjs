import puppeteer from "puppeteer-core";
import { findChrome } from "./find-chrome.mjs";

const browser = await puppeteer.launch({
  executablePath: await findChrome(),
  headless: true,
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900 });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frameState = () =>
  page.evaluate(() => {
    const frame = document.querySelector("#courseFrame");
    const win = frame.contentWindow;
    return {
      hub: document.documentElement.dataset.theme,
      frame: win.document.documentElement.dataset.theme,
      stored: JSON.parse(win.localStorage.getItem("b2.theme") || "null"),
      src: frame.getAttribute("src"),
    };
  });

await page.goto("http://127.0.0.1:8765/", { waitUntil: "networkidle0" });
await page.waitForSelector("#boot.hide");
await page.click('.nav-item[data-view="course"]');
await sleep(1400);
console.log("initial:", await frameState());

await page.click('.nav-item[data-view="settings"]');
await sleep(500);
await page.click('.theme-card[data-theme-set="light"]');
await sleep(700);
console.log("after light:", await frameState());

await page.click('.nav-item[data-view="course"]');
await sleep(400);
await page.click('[data-act="reload-course"]');
await sleep(1500);
const lightReloaded = await frameState();
const serverLight = await page.evaluate(() => fetch("/api/state").then((r) => r.json()).then((s) => s.settings.theme));
console.log("light after reload:", lightReloaded, "server:", serverLight);

await page.click('.nav-item[data-view="settings"]');
await sleep(500);
await page.click('.theme-card[data-theme-set="dark"]');
await sleep(700);
await page.click('.nav-item[data-view="course"]');
await sleep(400);
await page.click('[data-act="reload-course"]');
await sleep(1500);
const darkReloaded = await frameState();
const serverDark = await page.evaluate(() => fetch("/api/state").then((r) => r.json()).then((s) => s.settings.theme));
console.log("dark after reload:", darkReloaded, "server:", serverDark);

// Return to light for a clean first-run look.
await page.click('.nav-item[data-view="settings"]');
await sleep(500);
await page.click('.theme-card[data-theme-set="light"]');
await sleep(600);
console.log("final:", await frameState());
console.log("errors:", errors.length ? errors : "none");
await browser.close();
