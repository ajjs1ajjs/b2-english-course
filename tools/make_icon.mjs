import fs from "node:fs/promises";
import path from "node:path";
import puppeteer from "puppeteer-core";

const chrome = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const root = process.cwd();
const svg = await fs.readFile(path.join(root, "app", "icon.svg"), "utf8");
const size = Number(process.argv[2]) || 512;

const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
const page = await browser.newPage();
await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 });
await page.setContent(
  `<!doctype html><html><body style="margin:0;background:transparent">
     <div style="width:${size}px;height:${size}px">${svg}</div>
     <style>svg{display:block;width:${size}px;height:${size}px}</style>
   </body></html>`,
  { waitUntil: "networkidle0" }
);
await fs.mkdir(path.join(root, "tmp"), { recursive: true });
await page.screenshot({ path: path.join(root, "tmp", `icon-${size}.png`), omitBackground: true });
await browser.close();
console.log(`rendered tmp/icon-${size}.png`);
