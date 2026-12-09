import puppeteer from "puppeteer-core";

const browser = await puppeteer.launch({
  executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  headless: true,
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900 });
const errors = [];
page.on("pageerror", (e) => errors.push("PAGEERROR: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push("CONSOLE: " + m.text()); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto("http://127.0.0.1:8765/course#/m/1/grammar", { waitUntil: "networkidle0" });
await page.waitForSelector('[data-key="1.grammar.kw.1"] [data-input]');

const key = "1.grammar.kw.1";
const inputSel = `[data-key="${key}"] [data-input]`;
const fbSel = `[data-key="${key}"] [data-fb]`;

async function clearAndType(sel, text) {
  await page.$eval(sel, (el) => {
    el.scrollIntoView({ block: "center" });
    el.value = "";
    el.focus();
  });
  await page.type(sel, text, { delay: 15 });
}

await clearAndType(inputSel, "saw her in");
await page.keyboard.press("Enter");
await sleep(200);
console.log("wrong attempt:", await page.$eval(fbSel, (el) => `${el.textContent} [${el.className}]`));

await clearAndType(inputSel, "seen her since 2020");
await sleep(300);
console.log("corrected (no Enter):", await page.$eval(fbSel, (el) => `${el.textContent} [${el.className}]`));
console.log("recorded:", await page.evaluate((k) => {
  const progress = JSON.parse(localStorage.getItem("b2.progress") || "{}");
  return progress["1"] && progress["1"][k];
}, key));

await clearAndType(inputSel, "seen her since 2019");
await sleep(200);
console.log("edited to wrong:", await page.$eval(fbSel, (el) => `${el.textContent} [${el.className}]`));
await clearAndType(inputSel, "seen her since 2020");
await sleep(200);
console.log("back to right:", await page.$eval(fbSel, (el) => `${el.textContent} [${el.className}]`));

// Three-step hints on another question.
const hKey = "1.grammar.kw.2";
const hBtn = `[data-key="${hKey}"] [data-act="hint"]`;
const hBox = `[data-key="${hKey}"] [data-reveal]`;
for (let i = 1; i <= 3; i += 1) {
  await page.$eval(hBtn, (el) => el.scrollIntoView({ block: "center" }));
  await page.click(hBtn);
  await sleep(120);
  console.log(`hint ${i}:`, await page.$eval(hBox, (el) => el.innerText.replace(/\n+/g, " | ").slice(0, 200)));
}

// Automatic hint after two failed attempts.
const aKey = "1.grammar.kw.3";
const aInput = `[data-key="${aKey}"] [data-input]`;
const aBox = `[data-key="${aKey}"] [data-reveal]`;
await clearAndType(aInput, "wrong one");
await page.keyboard.press("Enter");
await sleep(150);
await page.keyboard.press("Enter");
await sleep(200);
console.log("auto hint after 2 tries:", await page.$eval(aBox, (el) => el.innerText.replace(/\n+/g, " | ").slice(0, 140)));

await page.screenshot({ path: "tmp/hint-check.png" });
console.log("errors:", errors.length ? errors : "none");
await browser.close();
