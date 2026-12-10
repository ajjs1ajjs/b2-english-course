import puppeteer from "puppeteer-core";

const BASE = "http://127.0.0.1:8765";
const errors = [];
const browser = await puppeteer.launch({
  executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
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
const check = (name, ok, extra = "") => console.log(`${ok ? "ok" : "FAIL"} ${name}${extra ? " — " + extra : ""}`);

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

// Writing draft autosaves
await open("#/m/1/writing");
await page.type("#writingText", "Dear Sir or Madam, I am writing about an outgoing person. " .repeat(3));
await new Promise((r) => setTimeout(r, 400));
const drafts = await page.evaluate(() => JSON.parse(localStorage.getItem("b2.drafts") || "{}"));
check("writing draft saved", (drafts["1.writing"]?.text || "").includes("Dear Sir"));
console.log("writing counter:", await page.$eval("[data-writing-words]", (el) => el.textContent));

// Listening controls
await open("#/m/1/listening");
check("listen rate buttons", (await page.$$("[data-act='listen-rate']")).length === 3);
check("dictation inputs", (await page.$$("[data-dict-input]")).length > 0);

// Speaking recorder UI
await open("#/m/1/speaking");
check("recorder start button", Boolean(await page.$("[data-act='rec-start']")));
check("transcript area", Boolean(await page.$("#speechTranscript")));

// Revision + mock + cheatsheet
await open("#/revision/3");
check("revision renders", await page.$eval("#view", (el) => el.innerText.includes("Контрольне повторення")));
await open("#/mock");
check("mock clock", Boolean(await page.$("[data-mock-clock]")));
console.log("mock total:", await page.$eval("[data-mock-total]", (el) => el.dataset.mockTotal));
await open("#/cheatsheet/6");
check("cheatsheet renders", await page.$eval("#view", (el) => el.innerText.includes("Шпаргалка")));

// Hub: search + settings
await page.goto(BASE + "/", { waitUntil: "networkidle0" });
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
if (errors.length) process.exit(1);
