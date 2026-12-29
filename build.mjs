import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { execFile, execFileSync } from "node:child_process";
import puppeteer from "puppeteer-core";
import { course as baseCourse } from "./content/course.mjs";
import { translations } from "./content/translations.mjs";
import { findChrome, findPython } from "./tools/find-chrome.mjs";

const root = process.cwd();
const versionRaw = (await fs.readFile(path.join(root, "VERSION"), "utf8").catch(() => "")).trim();
const course = { ...baseCourse, version: versionRaw || baseCourse.version };
const contentDir = path.join(root, "content");
const distDir = path.join(root, "dist");
const ankiDir = path.join(distDir, "anki");
const pythonBin = findPython();

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/* ---------- load content ---------- */
const files = (await fs.readdir(contentDir))
  .filter((f) => /^module-\d+\.mjs$/.test(f))
  .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));

const modules = [];
for (const file of files) {
  const mod = await import(pathToFileURL(path.join(contentDir, file)).href);
  modules.push(mod.default);
}
const final = (await import(pathToFileURL(path.join(contentDir, "final.mjs")).href)).default;
const diagnostic = (await import(pathToFileURL(path.join(contentDir, "diagnostic.mjs")).href)).default;

/* ---------- validate ---------- */
function fail(msg) { throw new Error("Content error: " + msg); }
modules.forEach((m, idx) => {
  if (m.id !== idx + 1) fail(`module ${m.id} has id ${m.id}, expected ${idx + 1}`);
  ["title", "titleUa", "intro", "grammar", "reading", "listening", "use", "writing", "speaking", "test"].forEach((k) => {
    if (!m[k]) fail(`module ${m.id} missing "${k}"`);
  });
  m.grammar.gapfill.forEach((q, i) => { if (!Array.isArray(q.answer) || !q.answer.length) fail(`module ${m.id} gapfill ${i + 1} answer must be non-empty array`); });
  m.grammar.transform.forEach((q, i) => { if (!Array.isArray(q.answer) || !q.answer.length) fail(`module ${m.id} transform ${i + 1} answer must be non-empty array`); });
  m.use.wordFormation.forEach((q, i) => { if (!Array.isArray(q.answer) || !q.answer.length) fail(`module ${m.id} word formation ${i + 1} answer must be non-empty array`); });
  m.use.keyWord.forEach((q, i) => { if (!Array.isArray(q.answer) || !q.answer.length) fail(`module ${m.id} key word ${i + 1} answer must be non-empty array`); });
  ["vocab", "collocations", "phrasal"].forEach((k) => m[k].forEach((v, i) => { if (!v.en || !v.ua || !v.ex) fail(`module ${m.id} ${k}[${i}] incomplete`); }));
});

/* ---------- build html ---------- */
const [css, appJs] = await Promise.all([
  fs.readFile(path.join(root, "src", "styles.css"), "utf8"),
  fs.readFile(path.join(root, "src", "app.js"), "utf8"),
]);

const navModules = modules.map((m) => `<a href="#/m/${m.id}" data-nav="m:${m.id}"><span class="n">${m.id}</span><span>${esc(m.title)}</span></a>`).join("\n");

const courseMeta = {
  course: {
    title: course.title,
    titleUa: course.titleUa,
    level: course.level,
    weeks: course.weeks,
    hoursPerWeek: course.hoursPerWeek,
    version: course.version,
  },
  modules: modules.map((m) => {
    const counts = {
      grammar: m.grammar.gapfill.length + m.grammar.choice.length + m.grammar.transform.length,
      reading: m.reading.questions.length,
      listening: m.listening.questions.length,
      use: m.use.cloze.length + m.use.wordFormation.length + m.use.keyWord.length,
      writing: 1,
      speaking: 1,
      test: m.test.length,
    };
    return {
      id: m.id,
      title: m.title,
      titleUa: m.titleUa,
      grammar: m.grammar.title,
      intro: m.intro,
      vocabTotal: m.vocab.length + m.collocations.length + m.phrasal.length,
      vocab: { vocab: m.vocab.length, coll: m.collocations.length, phrasal: m.phrasal.length },
      counts,
      total: Object.values(counts).reduce((a, b) => a + b, 0),
    };
  }),
  diagnostic: { questions: diagnostic.questions.length },
  final: { questions: final.questions.length },
  vocabTotal: modules.reduce((sum, m) => sum + m.vocab.length + m.collocations.length + m.phrasal.length, 0),
};

function buildHtml(tocPages = {}) {
  const data = { course, modules, final, diagnostic, tocPages, translations, searchIndex: searchEntries };
  const json = JSON.stringify(data).replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
  return `<!doctype html>
<html lang="uk" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(course.title)} · B2 English</title>
<style>${css}</style>
</head>
<body>
<div class="app">
  <aside class="sidebar">
    <div class="brand">
      <a class="logo" href="#/"><span class="mark">B2</span> English Course</a>
      <div class="sub">Від Upper-Intermediate до впевненого B2 · 12 тижнів</div>
    </div>
    <nav class="nav">
      <a href="#/" data-nav="home"><span class="n">◎</span><span>Огляд курсу</span></a>
      <a href="#/diagnostic" data-nav="diagnostic"><span class="n">?</span><span>Діагностичний тест</span></a>
      <div class="nav-label">Модулі</div>
      ${navModules}
      <div class="nav-label">Практика</div>
      <a href="#/vocab" data-nav="vocab"><span class="n">A</span><span>Словник курсу</span></a>
      <a href="#/review" data-nav="review"><span class="n">↻</span><span>Повторення лексики</span></a>
      <a href="#/easy" data-nav="easy"><span class="n">▶</span><span>Легкий старт</span></a>
      <a href="#/errors" data-nav="errors"><span class="n">✎</span><span>Робота над помилками</span></a>
      <a href="#/mock" data-nav="mock"><span class="n">⏱</span><span>Mock-екзамен</span></a>
      <a href="#/final" data-nav="final"><span class="n">★</span><span>Фінальний тест</span></a>
    </nav>
    <div class="side-foot">
      <div class="row">
        <button class="mini" data-act="theme">◐ Тема</button>
        <button class="mini" data-act="font-toggle">Aa Шрифт</button>
      </div>
      <div class="row">
        <button class="mini" data-act="export-backup">↓ Бекап</button>
        <button class="mini" data-act="import-backup">↑ Імпорт</button>
      </div>
      <div class="row">
        <a class="mini" href="b2-course.pdf" target="_blank" rel="noopener">PDF-зошит</a>
        <button class="mini" data-act="reset-progress">Скинути</button>
      </div>
    </div>
  </aside>
  <div class="overlay" data-act="menu"></div>
  <div class="main">
    <header class="topbar">
      <button class="menu-btn" data-act="menu" aria-label="Меню" aria-expanded="false">☰</button>
      <div class="crumb"><b>B2 English Course</b> · 12 тижнів</div>
      <div class="spacer"></div>
      <button class="mini top-search-btn" data-act="open-search" title="Пошук по курсу (Ctrl+K)" aria-label="Пошук по курсу">⌕ Пошук</button>
      <div class="progress-mini"><span>Прогрес</span><div class="progress-track"><i id="overall-bar" style="width:0%"></i></div><span id="overall-label">0%</span></div>
    </header>
    <main id="view" class="content"></main>
  </div>
</div>
<div class="search-modal" id="courseSearchModal" hidden>
  <div class="search-dialog" role="dialog" aria-label="Пошук по курсу">
    <input type="search" id="courseSearchInput" placeholder="Шукайте тему, правило чи слово… (Esc — закрити)" autocomplete="off">
    <div id="courseSearchResults"></div>
  </div>
</div>
<input type="file" id="standaloneBackupInput" accept="application/json,.json" hidden>
<div class="print-view" id="print-view"></div>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
<script type="application/json" id="course-data">${json}</script>
<script>${appJs}</script>
</body>
</html>`;
}

await fs.mkdir(distDir, { recursive: true });
await fs.mkdir(ankiDir, { recursive: true });
await fs.writeFile(path.join(distDir, "course-meta.json"), JSON.stringify(courseMeta, null, 2), "utf8");

/* ---------- search index for the hub (Ctrl+K) ---------- */
const searchEntries = [];
const pushSearch = (title, label, text, hash) => {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (clean) searchEntries.push({ title, label, text: clean.slice(0, 500), hash });
};
modules.forEach((m) => {
  pushSearch(m.title, `Модуль ${m.id} · огляд`, `${m.titleUa} ${m.intro} ${m.grammar.title} ${m.goals.join(" ")}`, `#/m/${m.id}`);
  m.grammar.sections.forEach((s) => pushSearch(s.h, `Модуль ${m.id} · граматика`, `${s.body.join(" ")} ${(s.ex || []).map((e) => `${e.en} ${e.ua}`).join(" ")}`, `#/m/${m.id}/grammar`));
  m.grammar.mistakes.forEach((x) => pushSearch("Типова помилка", `Модуль ${m.id} · ${m.grammar.title}`, `${x.wrong} ${x.right} ${x.note}`, `#/m/${m.id}/grammar`));
  [...m.vocab, ...m.collocations, ...m.phrasal].forEach((v) => pushSearch(v.en, `Модуль ${m.id} · лексика`, `${v.ua} ${v.ex}`, `#/m/${m.id}/vocab`));
  pushSearch(m.reading.title, `Модуль ${m.id} · читання`, `${m.reading.lead} ${m.reading.paragraphs.join(" ")}`, `#/m/${m.id}/reading`);
  pushSearch(m.listening.title, `Модуль ${m.id} · аудіювання`, `${m.listening.context || ""} ${m.listening.script.join(" ")}`, `#/m/${m.id}/listening`);
  pushSearch(m.writing.title, `Модуль ${m.id} · письмо`, `${m.writing.task} ${(m.writing.bullets || []).join(" ")} ${m.writing.useful.join(" ")}`, `#/m/${m.id}/writing`);
  pushSearch("Говоріння", `Модуль ${m.id} · говоріння`, `${m.speaking.part1.join(" ")} ${m.speaking.part2.prompt} ${m.speaking.part2.points.join(" ")} ${m.speaking.phrases.join(" ")}`, `#/m/${m.id}/speaking`);
});
pushSearch(diagnostic.title, "Діагностика", diagnostic.intro || "", "#/diagnostic");
pushSearch(final.title, "Фінальний тест", final.intro || "", "#/final");
await fs.writeFile(path.join(distDir, "search-index.json"), JSON.stringify(searchEntries), "utf8");
const htmlPath = path.join(distDir, "b2-course.html");
let html = buildHtml();
await fs.writeFile(htmlPath, html, "utf8");

/* ---------- pdf ---------- */
const executablePath = await findChrome();

const browser = await puppeteer.launch({
  executablePath,
  headless: true,
  args: ["--allow-file-access-from-files", "--font-render-hinting=none", "--disable-lcd-text"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 1000 });
const printUrl = pathToFileURL(htmlPath).href + "?print=1";
await page.goto(printUrl, { waitUntil: "load", timeout: 60000 });
await page.waitForFunction("window.__printReady === true", { timeout: 30000 });
await page.emulateMediaType("print");

const headerTemplate = `<div style="width:100%;padding:0 16mm;font-family:Segoe UI,Arial,sans-serif;font-size:7.5pt;color:#9ca3af;display:flex;justify-content:space-between;align-items:flex-end;">
  <span>B2 English Course</span><span>Upper-Intermediate · 12 weeks</span>
</div>`;
const footerTemplate = `<div style="width:100%;padding:0 16mm;font-family:Segoe UI,Arial,sans-serif;font-size:7.5pt;color:#9ca3af;display:flex;justify-content:space-between;align-items:center;">
  <span>Self-study workbook + interactive + Anki</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span>
</div>`;

const pdfPath = path.join(distDir, "b2-course.pdf");
const pass1Path = path.join(distDir, ".b2-course-pass1.pdf");
const navPath = path.join(root, "tmp", "pdf-nav.json");
const pdfOptions = {
  format: "A4",
  printBackground: true,
  displayHeaderFooter: true,
  headerTemplate,
  footerTemplate,
  margin: { top: "18mm", bottom: "16mm", left: "16mm", right: "16mm" },
  tagged: true,
  outline: false,
};

await fs.mkdir(path.join(root, "tmp"), { recursive: true });
await page.pdf({ ...pdfOptions, path: pass1Path });
execFileSync(pythonBin, [path.join(root, "tools", "pdf_nav.py"), "find", pass1Path, navPath], { stdio: "inherit" });
const nav = JSON.parse(await fs.readFile(navPath, "utf8"));
html = buildHtml({
  diagnostic: nav.diagnostic,
  final: nav.final,
  answer: nav.answer,
  scripts: nav.scripts,
  modules: nav.modules,
});
await fs.writeFile(htmlPath, html, "utf8");
await page.goto(printUrl + "&v=" + Date.now(), { waitUntil: "load", timeout: 60000 });
await page.waitForFunction("window.__printReady === true", { timeout: 30000 });
await page.emulateMediaType("print");
await page.pdf({ ...pdfOptions, path: pdfPath });
execFileSync(pythonBin, [path.join(root, "tools", "pdf_nav.py"), "outline", pdfPath, navPath], { stdio: "inherit" });
await fs.unlink(pass1Path);

const pdfBytes = await fs.readFile(pdfPath);
const pageCount = (pdfBytes.toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length;
courseMeta.pdfPages = pageCount;
await fs.writeFile(path.join(distDir, "course-meta.json"), JSON.stringify(courseMeta, null, 2), "utf8");
await browser.close();

/* ---------- anki data ---------- */
const rows = [];
modules.forEach((m) => {
  const groups = [
    ["vocab", "Vocabulary", m.vocab],
    ["collocation", "Collocation", m.collocations],
    ["phrasal", "Phrasal verb", m.phrasal],
  ];
  groups.forEach(([type, label, list]) => {
    list.forEach((v) => {
      rows.push({
        front: v.en,
        back: v.ua,
        example: v.ex,
        module: m.id,
        moduleTitle: m.title,
        type: label,
        tags: ["B2", "Module" + String(m.id).padStart(2, "0"), type],
      });
    });
  });
});

const tsv = [
  "#separator:tab",
  "#html:true",
  "#deck:B2 English::Vocabulary",
  "#tags:tab",
  ...rows.map((r) => [r.front, `${r.back}<br><br><i>${r.example}</i>`, r.tags.join(" ")].join("\t")),
].join("\n");
await fs.writeFile(path.join(ankiDir, "b2-vocabulary.tsv"), tsv, "utf8");
await fs.writeFile(path.join(ankiDir, "deck.json"), JSON.stringify({ deckName: "B2 English · Vocabulary", cards: rows }, null, 2), "utf8");

/* ---------- apkg via genanki ---------- */
try {
  await new Promise((resolve, reject) => {
    execFile(pythonBin, [path.join(root, "tools", "make_apkg.py"), path.join(ankiDir, "deck.json"), path.join(ankiDir, "b2-vocabulary.apkg")], { cwd: root }, (err, stdout, stderr) => {
      if (err) { console.error(stderr || err.message); reject(err); } else { console.log(stdout.trim()); resolve(); }
    });
  });
} catch (e) {
  console.warn("⚠ Anki .apkg не створено (перевірте Python/genanki). TSV і deck.json готові.");
}

/* ---------- summary ---------- */
console.log(`✓ modules: ${modules.length}`);
console.log(`✓ html: dist/b2-course.html (${(html.length / 1024).toFixed(0)} KB)`);
console.log(`✓ pdf:  dist/b2-course.pdf (${pageCount} pages, ${(pdfBytes.length / 1024 / 1024).toFixed(1)} MB)`);
console.log(`✓ anki: ${rows.length} cards → dist/anki/`);
console.log(`✓ search index: ${searchEntries.length} entries → dist/search-index.json`);
