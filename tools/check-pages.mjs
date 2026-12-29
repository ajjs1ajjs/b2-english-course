import puppeteer from "puppeteer-core";
import { findChrome } from "./find-chrome.mjs";

const url = process.argv[2] || "http://127.0.0.1:8000/b2-english-course/";
const chrome = await findChrome();
const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
const errors = [];
let failed = false;

const check = (name, ok, extra = "") => {
  if (!ok) failed = true;
  console.log(`${ok ? "ok" : "FAIL"} ${name}${extra ? " — " + extra : ""}`);
};

try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => errors.push("PAGEERROR: " + e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push("CONSOLE: " + m.text()); });

  await page.setViewport({ width: 375, height: 812, isMobile: true });
  await page.goto(url, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller), { timeout: 15000 });
  check("service worker controlling page", true);

  const session = await page.createCDPSession();
  const install = await session.send("Page.getInstallabilityErrors");
  check("PWA installability", (install.installabilityErrors || []).length === 0, JSON.stringify(install.installabilityErrors));

  // Verify mobile menu opens and closes automatically upon navigation
  await page.click("button.menu-btn[data-act='menu']");
  await new Promise((r) => setTimeout(r, 320));
  const opened = await page.$eval(".sidebar", (el) => el.classList.contains("open"));
  check("mobile menu opens", opened);
  await page.click('.nav a[href="#/m/1"]');
  await new Promise((r) => setTimeout(r, 250));
  const closedAfterNav = await page.$eval(".sidebar", (el) => !el.classList.contains("open"));
  check("mobile menu closes on navigation", closedAfterNav);

  // Offline mode check
  await page.setOfflineMode(true);
  await page.reload({ waitUntil: "load" });
  for (const hash of ["#/", "#/m/1/grammar", "#/diagnostic", "#/review", "#/mock"]) {
    await page.evaluate((h) => { location.hash = h; }, hash);
    await new Promise((r) => setTimeout(r, 200));
    const info = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      text: (document.querySelector("#view")?.innerText || "").slice(0, 60),
    }));
    check(`offline route ${hash}`, info.text.length > 10 && !info.overflow, info.overflow ? "horizontal overflow!" : "");
  }

  const sizes = await page.evaluate(async () =>
    Promise.all(["b2-course.pdf", "anki/b2-vocabulary.apkg"].map(async (f) => (await (await fetch(f)).blob()).size))
  );
  check("offline PDF + APKG cached", sizes.every((s) => s > 10000), sizes.join(" / "));
  check("no console/page errors", errors.length === 0, errors.join("; "));
} finally {
  await browser.close();
}

if (failed || errors.length) process.exit(1);
