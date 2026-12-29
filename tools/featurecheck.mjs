import puppeteer from "puppeteer-core";
import { findChrome } from "./find-chrome.mjs";

const BASE = "http://127.0.0.1:8765";
const errors = [];
let failed = false;
const browser = await puppeteer.launch({
  executablePath: await findChrome(),
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const page = await browser.newPage();
page.on("pageerror", (e) => errors.push("PAGEERROR: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push("CONSOLE: " + m.text()); });

async function open(hash) {
  await page.goto(BASE + "/course" + hash, { waitUntil: "networkidle0" });
  await new Promise((r) => setTimeout(r, 350));
}
const check = (name, ok, extra = "") => {
  if (!ok) failed = true;
  console.log(`${ok ? "ok" : "FAIL"} ${name}${extra ? " — " + extra : ""}`);
};

// Easy start
await open("#/easy");
check("easy start renders", await page.$eval("#view", (el) => el.innerText.includes("Легкий старт")));
console.log("easy words:", (await page.$$("[data-easy-word]")).length);

// Wrong attempt -> easy auto-hint + persisted journal
await open("#/m/1/grammar");
await page.type('[data-key="1.grammar.gap.1"] [data-input]', "wronganswer");
await page.keyboard.press("Enter");
await new Promise((r) => setTimeout(r, 300));
const hintShown = await page.$eval("[data-key='1.grammar.gap.1'] [data-reveal]", (el) => el.style.display !== "none" && el.innerText.includes("Підказка"));
check("auto hint after 1 wrong (easy)", hintShown);
const attempts = await page.evaluate(() => JSON.parse(localStorage.getItem("b2.attempts") || "{}"));
check("attempt persisted", attempts["1.grammar.gap.1"]?.wrong >= 1, JSON.stringify(attempts["1.grammar.gap.1"]));

// Errors page lists it
await open("#/errors");
check("errors page lists entry", await page.$eval("#view", (el) => el.innerText.includes("помилок") || el.innerText.includes("Робота над помилками")));

// Writing draft autosaves + vocab chips + collapsed model
await open("#/m/1/writing");
await page.type("#writingText", "Dear Sir or Madam, I am writing about an outgoing person who made a good impression. ".repeat(3));
await new Promise((r) => setTimeout(r, 400));
const drafts = await page.evaluate(() => JSON.parse(localStorage.getItem("b2.drafts") || "{}"));
check("writing draft saved", (drafts["1.writing"]?.text || "").includes("Dear Sir"));
check("writing model collapsed by default", await page.$eval("details.model-details", (el) => !el.open));
check("writing vocab chips shown", (await page.$$(".vocab-chip")).length >= 2);
console.log("writing counter:", await page.$eval("[data-writing-words]", (el) => el.textContent));

// Contraction equivalence + restored written input on reload
await open("#/m/4/grammar");
await page.type('[data-key="4.grammar.kw.1"] [data-input]', "do not have to come");
await new Promise((r) => setTimeout(r, 300));
check("contraction equivalence accepted", await page.$eval('[data-key="4.grammar.kw.1"] [data-input]', (el) => el.classList.contains("ok")));
await open("#/m/4/reading");
await open("#/m/4/grammar");
check("completed written input restored", await page.$eval('[data-key="4.grammar.kw.1"] [data-input]', (el) => el.value.length > 0 && el.classList.contains("ok")));

// Diagnostic shows explanations on submit
await open("#/diagnostic");
await page.click('input[name="diagnostic-q0"][value="0"]');
await page.click('[data-act="test-submit"][data-kind="diagnostic"]');
await new Promise((r) => setTimeout(r, 200));
check("diagnostic shows why explanations", await page.$eval('[data-test-why="0"]', (el) => el.classList.contains("show")));

// SRS module filter + UA->EN direction
await open("#/review");
await page.select("#srsModSel", "1");
await page.select("#srsDirSel", "ua-en");
await page.click('[data-act="srs-start"][data-mode="flash"]');
await new Promise((r) => setTimeout(r, 200));
check("SRS UA->EN active", await page.$eval(".review-meta", (el) => el.textContent.includes("UA → EN")));

// Listening controls + rate switch preserves dictation
await open("#/m/1/listening");
check("listen rate buttons", (await page.$$("[data-act='listen-rate']")).length === 3);
check("dictation inputs", (await page.$$("[data-dict-input]")).length > 0);
await page.type('[data-dict-input="0"]', "draft dictation");
await page.click('[data-act="listen-rate"][data-rate="0.75"]');
await new Promise((r) => setTimeout(r, 150));
check("dictation preserved on rate change", await page.$eval('[data-dict-input="0"]', (el) => el.value === "draft dictation"));

// Speaking recorder UI
await open("#/m/1/speaking");
check("recorder start button", Boolean(await page.$("[data-act='rec-start']")));
check("transcript area", Boolean(await page.$("#speechTranscript")));

// Revision + mock (result visible & exact score) + cheatsheet
await open("#/revision/3");
check("revision renders", await page.$eval("#view", (el) => el.innerText.includes("Контрольне повторення")));
await open("#/mock");
check("mock clock", Boolean(await page.$("[data-mock-clock]")));
console.log("mock total:", await page.$eval("[data-mock-total]", (el) => el.dataset.mockTotal));
await page.click('[data-act="mock-finish"]');
await new Promise((r) => setTimeout(r, 200));
check("mock result visible after finish", await page.$eval("[data-mock-result]", (el) => el.classList.contains("show") && el.innerText.includes("0 / 33")));
await page.click('[data-act="mock-finish"]');
await new Promise((r) => setTimeout(r, 200));
check("mock score not inflated by mock.total", await page.$eval("[data-mock-result]", (el) => el.innerText.includes("0 / 33")));
await open("#/cheatsheet/6");
check("cheatsheet renders", await page.$eval("#view", (el) => el.innerText.includes("Шпаргалка")));

// Standalone search modal
await open("#/");
await page.click('[data-act="open-search"]');
await new Promise((r) => setTimeout(r, 150));
await page.type("#courseSearchInput", "present perfect");
await new Promise((r) => setTimeout(r, 150));
check("standalone search finds hits", (await page.$$("#courseSearchResults .search-hit")).length > 0);
await page.keyboard.press("Escape");

// Hub: search + settings + errors single active nav
await page.goto(BASE + "/", { waitUntil: "networkidle0" });
await page.click('.nav-item[data-hash="#/errors"]');
await new Promise((r) => setTimeout(r, 350));
check("hub errors single active nav", (await page.$$(".nav-item.active")).length === 1);
await page.keyboard.down("Control");
await page.keyboard.press("k");
await page.keyboard.up("Control");
await new Promise((r) => setTimeout(r, 300));
check("search overlay opens", await page.$eval("#searchOverlay", (el) => !el.hidden));
await page.type("#searchInput", "present perfect");
await new Promise((r) => setTimeout(r, 800));
const results = (await page.$$("#searchResults .search-item")).length;
check("search results", results > 0, `count=${results}`);
await page.keyboard.press("Escape");
await page.evaluate(() => document.querySelector('[data-view="settings"]').click());
await new Promise((r) => setTimeout(r, 400));
check("settings has backup import", Boolean(await page.$("#backupFile")));
check("settings has easy toggle", Boolean(await page.$("#setEasy")));
check("focus timer button", Boolean(await page.$("#focusBtn")));

console.log("errors:", errors.length ? errors : "none");
await browser.close();
if (failed || errors.length) process.exit(1);
