import fs from "node:fs/promises";
import puppeteer from "puppeteer-core";
import { findChrome } from "./find-chrome.mjs";

const browser = await puppeteer.launch({
  executablePath: await findChrome(),
  headless: true,
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900 });
const errors = [];
page.on("pageerror", (e) => errors.push("PAGEERROR: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push("CONSOLE: " + m.text()); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function hubState() {
  return page.evaluate(() => ({
    crumb: document.querySelector("#crumbTitle")?.textContent,
    active: document.querySelector(".nav-item.active span")?.textContent,
    frameSrc: document.querySelector("#courseFrame")?.getAttribute("src"),
  }));
}

async function frameState() {
  return page.evaluate(() => {
    const frame = document.querySelector("#courseFrame");
    const win = frame.contentWindow;
    return {
      hash: win.location.hash,
      scrollY: Math.round(win.scrollY),
      heading: win.document.querySelector(".content h1")?.textContent || null,
      scrollMemory: JSON.parse(win.localStorage.getItem("b2.scroll") || "{}"),
      lastHash: JSON.parse(win.localStorage.getItem("b2.lastHash") || "null"),
    };
  });
}

async function boot() {
  await page.goto("http://127.0.0.1:8765/", { waitUntil: "networkidle0" });
  await page.waitForSelector("#boot.hide", { timeout: 15000 });
  await sleep(400);
}

await boot();
await page.click('.nav-item[data-view="course"]');
await sleep(1300);

// Go to the long Reading tab and scroll down like a reader would.
await page.evaluate(() => {
  document.querySelector("#courseFrame").contentWindow.location.hash = "#/m/1/reading";
});
await sleep(700);
await page.evaluate(() => {
  document.querySelector("#courseFrame").contentWindow.scrollTo(0, 900);
});
await sleep(900);

const afterScroll = await frameState();
const settingsAfterScroll = await page.evaluate(() => fetch("/api/settings".replace("/api/settings", "/api/state")).then((r) => r.json()).then((s) => s.settings));
console.log("after scroll:", { hash: afterScroll.hash, scrollY: afterScroll.scrollY, saved: afterScroll.scrollMemory[afterScroll.hash], lastHash: afterScroll.lastHash, serverLastHash: settingsAfterScroll.last_hash, serverLastView: settingsAfterScroll.last_view });
await fs.mkdir("tmp", { recursive: true });
await page.screenshot({ path: "tmp/resume-before.png" });

// Simulate closing and reopening the app.
await boot();
await sleep(1500);
const resumed = await frameState();
console.log("after restart:", { hub: await hubState(), hash: resumed.hash, scrollY: resumed.scrollY, heading: resumed.heading });
await page.screenshot({ path: "tmp/resume-after.png" });

// Navigating inside the course must keep the hub in sync.
await page.evaluate(() => {
  document.querySelector("#courseFrame").contentWindow.location.hash = "#/m/3/grammar";
});
await sleep(800);
const moved = await frameState();
const settingsMoved = await page.evaluate(() => fetch("/api/state").then((r) => r.json()).then((s) => s.settings));
console.log("moved:", { hash: moved.hash, serverLastHash: settingsMoved.last_hash, hub: await hubState() });

// The review shortcut must still work.
await page.click('.nav-item[data-view="course"][data-hash="#/review"]');
await sleep(1300);
const review = await frameState();
console.log("review:", { hash: review.hash, heading: review.heading, hub: await hubState() });

console.log("errors:", errors.length ? errors : "none");
await browser.close();
