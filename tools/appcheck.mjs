import fs from "node:fs/promises";
import path from "node:path";
import puppeteer from "puppeteer-core";
import { findChrome } from "./find-chrome.mjs";

const root = process.cwd();
const base = "http://127.0.0.1:8765";
const chrome = await findChrome();
const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 940, deviceScaleFactor: 1 });

const errors = [];
page.on("pageerror", (e) => errors.push("PAGEERROR: " + e.message));
page.on("console", (m) => {
  if (m.type() === "error") errors.push("CONSOLE: " + m.text());
});
page.on("requestfailed", (r) => errors.push("REQFAIL: " + r.url() + " " + (r.failure()?.errorText || "")));

async function shot(name) {
  await fs.mkdir(path.join(root, "tmp"), { recursive: true });
  await page.screenshot({ path: path.join(root, "tmp", "app-" + name + ".png"), fullPage: false });
  console.log("shot", name);
}

async function nav(view) {
  await page.click(`.nav-item[data-view="${view}"]`);
  await new Promise((r) => setTimeout(r, 500));
}

async function boot() {
  await page.goto(base + "/", { waitUntil: "networkidle0" });
  await page.waitForSelector("#boot.hide", { timeout: 15000 });
  await new Promise((r) => setTimeout(r, 450));
}

await boot();
const initial = await page.evaluate(() => ({
  title: document.title,
  modules: document.querySelectorAll(".module-card").length,
  progress: document.querySelector(".ring-inner b")?.textContent,
  due: document.querySelector("#dueBadge")?.textContent,
  view: document.body.dataset.view,
}));
console.log("initial:", initial);
await shot("dashboard-empty");

await nav("course");
await new Promise((r) => setTimeout(r, 1500));
const frameInfo = await page.evaluate(() => {
  const frame = document.querySelector("#courseFrame");
  try {
    return {
      src: frame.getAttribute("src"),
      embed: frame.contentWindow.document.body.classList.contains("embed"),
      title: frame.contentWindow.document.querySelector(".content h1")?.textContent || null,
      navHidden: getComputedStyle(frame.contentWindow.document.querySelector(".sidebar")).display,
    };
  } catch (e) {
    return { src: frame.getAttribute("src"), error: e.message };
  }
});
console.log("course frame:", frameInfo);
await shot("course");

// Seed realistic progress + one study session through the API.
const seed = {
  progress: {
    "1": {
      "1.grammar.gap.1": 1, "1.grammar.gap.2": 1, "1.grammar.gap.3": 1,
      "1.grammar.choice.1": 1, "1.grammar.choice.2": 1,
      "1.reading.1": 1, "1.reading.2": 1, "1.reading.3": 1,
      "1.listening.1": 1, "1.listening.2": 1,
      "1.use.cloze.1": 1, "1.use.wf.1": 1, "1.writing.done": 1,
      "1.test.1": 1, "1.test.2": 1, "1.test.3": 1,
    },
    "2": { "2.grammar.gap.1": 1, "2.grammar.gap.2": 1, "2.reading.1": 1 },
    "3": { "3.grammar.choice.1": 1 },
    diagnostic: { "diagnostic.score": 11, "diagnostic.total": 15 },
  },
  srs: {
    "1.vocab.0": { box: 2, due: Date.now() + 86400000, seen: 3, last: Date.now() },
    "1.vocab.1": { box: 4, due: Date.now() + 3 * 86400000, seen: 5, last: Date.now() },
    "1.coll.0": { box: 1, due: Date.now() - 1000, seen: 1, last: Date.now() },
    "2.vocab.0": { box: 5, due: Date.now() + 7 * 86400000, seen: 8, last: Date.now() },
  },
  theme: "light",
};
await page.evaluate(async (payload) => {
  await fetch("/api/course-state", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  await fetch("/api/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ seconds: 1800 }),
  });
  await fetch("/api/settings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Андрію", weekly_goal: 180, last_view: "dashboard" }),
  });
}, seed);

await boot();
const seeded = await page.evaluate(() => ({
  view: document.body.dataset.view,
  progress: document.querySelector(".ring-inner b")?.textContent,
  nextCards: document.querySelectorAll(".module-card.is-next").length,
  focus: document.querySelector(".focus-copy h2")?.textContent,
  due: document.querySelector("#dueBadge")?.textContent,
  stats: [...document.querySelectorAll(".stat-body b")].map((el) => el.textContent.replace(/\s+/g, " ").trim()),
  chart: document.querySelectorAll(".chart-bar").length,
  week: document.querySelector("#weekGoal")?.textContent,
  overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
}));
console.log("seeded:", seeded);
await shot("dashboard-seeded");
await shot("dashboard-seeded-full");

await page.screenshot({ path: path.join(root, "tmp", "app-dashboard-seeded-full.png"), fullPage: true });

// Module card -> embedded course deep link.
await page.click(".module-card.is-next");
await new Promise((r) => setTimeout(r, 1400));
const deep = await page.evaluate(() => {
  const frame = document.querySelector("#courseFrame");
  const progress = JSON.parse(frame.contentWindow.localStorage.getItem("b2.progress") || "{}");
  const srs = JSON.parse(frame.contentWindow.localStorage.getItem("b2.srs") || "{}");
  return {
    hash: frame.contentWindow.location.hash,
    heading: frame.contentWindow.document.querySelector(".content h1")?.textContent || null,
    active: document.querySelector(".nav-item.active span")?.textContent,
    progressKeys: Object.keys(progress["1"] || {}).length,
    srsKeys: Object.keys(srs).length,
    theme: frame.contentWindow.document.documentElement.dataset.theme,
  };
});
console.log("deep link:", deep);
await shot("course-module");

// Word review via the hub: run one card and check round-trip sync.
await page.click('.nav-item[data-view="course"][data-hash="#/review"]');
await new Promise((r) => setTimeout(r, 1200));
const review = await page.evaluate(() => {
  const frame = document.querySelector("#courseFrame");
  const doc = frame.contentWindow.document;
  return {
    hash: frame.contentWindow.location.hash,
    heading: doc.querySelector(".content h1")?.textContent || null,
    badge: document.querySelector("#dueBadge")?.textContent,
    active: doc.querySelector(".nav-item.active span")?.textContent,
    start: Boolean(doc.querySelector('[data-act="srs-start"]')),
    flashcard: Boolean(doc.querySelector(".flashcard")),
  };
});
console.log("review:", review);
await shot("review");

await page.evaluate(() => {
  const doc = document.querySelector("#courseFrame").contentWindow.document;
  doc.querySelector('[data-act="srs-start"]')?.click();
});
await new Promise((r) => setTimeout(r, 400));
await page.evaluate(() => {
  const doc = document.querySelector("#courseFrame").contentWindow.document;
  doc.querySelector('[data-act="srs-reveal"]')?.click();
});
await new Promise((r) => setTimeout(r, 300));
const ratedKey = await page.evaluate(() => {
  const doc = document.querySelector("#courseFrame").contentWindow.document;
  const rate = doc.querySelector('[data-act="srs-rate"][data-rate="good"]');
  const before = JSON.parse(document.querySelector("#courseFrame").contentWindow.localStorage.getItem("b2.srs") || "{}");
  rate?.click();
  const after = JSON.parse(document.querySelector("#courseFrame").contentWindow.localStorage.getItem("b2.srs") || "{}");
  const changed = Object.keys(after).find((key) => JSON.stringify(after[key]) !== JSON.stringify(before[key]));
  return { changed, keys: Object.keys(after).length, front: doc.querySelector(".fc-front")?.textContent };
});
console.log("srs rated:", ratedKey);
await new Promise((r) => setTimeout(r, 900));
const synced = await page.evaluate(async (key) => {
  const state = await fetch("/api/course-state").then((r) => r.json());
  return { card: state.srs[key], total: Object.keys(state.srs).length, updatedAt: state.updatedAt, badge: document.querySelector("#dueBadge")?.textContent };
}, ratedKey.changed);
console.log("srs synced to sqlite:", synced);
await shot("review-card");

// Notes: create, search, edit.
await nav("notes");
await page.type("#noteText", "I'd rather you didn't... — після rather you йде минулий час.\n\nПлутаю make і do — повторити колокації.");
await page.select("#noteModule", "8");
await page.click("#noteForm button[type=submit]");
await new Promise((r) => setTimeout(r, 600));
const noteAfterSave = await page.evaluate(() => ({
  count: document.querySelectorAll(".note-item").length,
  text: document.querySelector(".note-item .note-text")?.textContent,
  toast: document.querySelector("#toast")?.textContent,
}));
console.log("note saved:", noteAfterSave);
await shot("notes");

await page.type("#noteSearch", "rather");
await new Promise((r) => setTimeout(r, 300));
console.log("notes visible after search:", await page.evaluate(() => [...document.querySelectorAll(".note-item")].filter((el) => el.style.display !== "none").length));

await page.click("[data-note-edit]");
await new Promise((r) => setTimeout(r, 300));
const editState = await page.evaluate(() => ({
  value: document.querySelector("#noteText")?.value.slice(0, 30),
  title: document.querySelector("#noteFormTitle")?.textContent,
  cancelHidden: document.querySelector("#noteCancel")?.hidden,
}));
console.log("note edit:", editState);
await page.click("#noteCancel");

page.once("dialog", (dialog) => dialog.accept());
await page.click("[data-note-delete]");
await new Promise((r) => setTimeout(r, 550));
const notesAfterDelete = await page.evaluate(async () => {
  const state = await fetch("/api/state").then((r) => r.json());
  return { rendered: document.querySelectorAll(".note-item").length, stored: state.notes.length };
});
console.log("note deleted:", notesAfterDelete);

// Settings: theme switch.
await nav("settings");
await shot("settings-light");
await page.click('.theme-card[data-theme-set="dark"]');
await new Promise((r) => setTimeout(r, 550));
console.log("theme after toggle:", await page.evaluate(() => document.documentElement.dataset.theme));
await shot("settings-dark");

await nav("anki");
await shot("anki-dark");

await nav("dashboard");
await new Promise((r) => setTimeout(r, 450));
await shot("dashboard-dark");

// Final test: answer everything correctly and check score persistence.
await nav("course");
await page.evaluate(() => {
  document.querySelector("#courseFrame").contentWindow.location.hash = "#/final";
});
await new Promise((r) => setTimeout(r, 900));
const finalInfo = await page.evaluate(() => {
  const doc = document.querySelector("#courseFrame").contentWindow.document;
  const qs = [...doc.querySelectorAll("[data-test-q]")];
  qs.forEach((q) => {
    const answer = Number(q.dataset.answer);
    q.querySelectorAll('input[type="radio"]')[answer]?.click();
  });
  doc.querySelector('[data-act="test-submit"][data-kind="final"]')?.click();
  return {
    questions: qs.length,
    result: doc.querySelector('[data-test-result="final"]')?.textContent,
    hash: document.querySelector("#courseFrame").contentWindow.location.hash,
  };
});
console.log("final test:", finalInfo);
await new Promise((r) => setTimeout(r, 900));
const finalStored = await page.evaluate(async () => {
  const state = await fetch("/api/course-state").then((r) => r.json());
  return state.progress.final;
});
console.log("final stored:", finalStored);
await shot("final-test");

// Reset progress through the UI (hub settings).
await nav("settings");
page.once("dialog", (dialog) => dialog.accept());
await page.click("#resetProgress");
await new Promise((r) => setTimeout(r, 900));
const afterReset = await page.evaluate(async () => {
  const [course, state] = await Promise.all([
    fetch("/api/course-state").then((r) => r.json()),
    fetch("/api/state").then((r) => r.json()),
  ]);
  return { progress: Object.keys(course.progress).length, srs: Object.keys(course.srs).length, notes: state.notes.length, theme: course.theme };
});
console.log("reset via UI:", afterReset);

// Force overwrite (same path used by the course reset button).
const forced = await page.evaluate(async () => {
  await fetch("/api/course-state", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ progress: {}, srs: {}, theme: "light", force: true }),
  });
  const state = await fetch("/api/course-state").then((r) => r.json());
  return { progress: Object.keys(state.progress).length, srs: Object.keys(state.srs).length, theme: state.theme };
});
console.log("force overwrite:", forced);

// PDF range request sanity.
const pdf = await page.evaluate(async () => {
  const res = await fetch("/pdf", { headers: { Range: "bytes=0-1023" } });
  return { status: res.status, length: res.headers.get("content-length"), type: res.headers.get("content-type"), range: res.headers.get("content-range") };
});
console.log("pdf range:", pdf);

const api = await page.evaluate(async () => {
  const [health, meta, state] = await Promise.all([
    fetch("/api/health").then((r) => r.json()),
    fetch("/api/meta").then((r) => r.json()),
    fetch("/api/state").then((r) => r.json()),
  ]);
  return {
    health, modules: meta.modules.length, vocabTotal: meta.vocabTotal,
    notes: state.notes.length, study: state.study, theme: state.settings.theme, name: state.settings.name,
    lastView: state.settings.last_view,
  };
});
console.log("api:", JSON.stringify(api));
console.log("errors:", errors.length ? errors : "none");
await browser.close();
