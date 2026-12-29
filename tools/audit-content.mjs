import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { translations } from "../content/translations.mjs";

const root = process.cwd();
const files = (await fs.readdir(path.join(root, "content")))
  .filter((f) => /^module-\d+\.mjs$/.test(f))
  .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));

const problems = [];
const seenVocab = new Map();
const seenWritten = new Map();
const sectionCounts = { choice: [], reading: [], listening: [], cloze: [], test: [] };

function checkLiteralEscapes(obj, where) {
  if (typeof obj === "string") {
    if (obj.includes("\\n")) problems.push(`${where}: contains literal \\n escape`);
  } else if (Array.isArray(obj)) {
    obj.forEach((v, i) => checkLiteralEscapes(v, `${where}[${i}]`));
  } else if (obj && typeof obj === "object") {
    for (const [k, v] of Object.entries(obj)) checkLiteralEscapes(v, `${where}.${k}`);
  }
}

for (const file of files) {
  const m = (await import(pathToFileURL(path.join(root, "content", file)).href)).default;
  checkLiteralEscapes(m, `M${m.id}`);

  const expect = {
    vocab: 14, collocations: 5, phrasal: 3, gapfill: 10, choice: 6, transform: 3,
    readingQ: 5, listeningQ: 4, cloze: 6, wordFormation: 6, keyWord: 3, test: 8,
  };
  const actual = {
    vocab: m.vocab.length, collocations: m.collocations.length, phrasal: m.phrasal.length,
    gapfill: m.grammar.gapfill.length, choice: m.grammar.choice.length, transform: m.grammar.transform.length,
    readingQ: m.reading.questions.length, listeningQ: m.listening.questions.length,
    cloze: m.use.cloze.length, wordFormation: m.use.wordFormation.length, keyWord: m.use.keyWord.length,
    test: m.test.length,
  };
  for (const [k, v] of Object.entries(expect)) {
    if (actual[k] !== v) problems.push(`M${m.id} ${k}: ${actual[k]} (expected ${v})`);
  }

  const seenModuleMcq = new Map();
  const checkGroup = (label, arr) => {
    const answers = [];
    arr.forEach((q, i) => {
      if (!Array.isArray(q.options) || q.options.length < 3) problems.push(`M${m.id} ${label} ${i + 1}: <3 options`);
      if (typeof q.answer !== "number" || q.answer < 0 || q.answer >= q.options.length) problems.push(`M${m.id} ${label} ${i + 1}: bad answer ${q.answer}`);
      if (new Set(q.options).size !== q.options.length) problems.push(`M${m.id} ${label} ${i + 1}: duplicate options`);
      if (!q.why) problems.push(`M${m.id} ${label} ${i + 1}: missing why`);
      answers.push(q.answer);
      const qKey = String(q.text || q.q || "").toLowerCase().trim();
      if (label !== "reading" && seenModuleMcq.has(qKey)) {
        problems.push(`M${m.id} duplicate MCQ "${qKey}" in ${seenModuleMcq.get(qKey)} and ${label}#${i + 1}`);
      } else if (qKey) {
        seenModuleMcq.set(qKey, `${label}#${i + 1}`);
      }
    });
    if (answers.length >= 4 && new Set(answers).size === 1) {
      problems.push(`M${m.id} ${label}: all ${answers.length} answers have identical index ${answers[0]}`);
    }
    sectionCounts[label].push(...answers);
  };

  checkGroup("choice", m.grammar.choice);
  checkGroup("reading", m.reading.questions);
  checkGroup("listening", m.listening.questions);
  checkGroup("cloze", m.use.cloze);
  checkGroup("test", m.test);

  const checkWritten = (label, arr, field, requireBlank) => {
    arr.forEach((q, i) => {
      const prompt = String(q[field] || "").trim();
      if (!prompt) problems.push(`M${m.id} ${label}#${i + 1}: empty prompt`);
      if (requireBlank && (prompt.match(/_{2,}/g) || []).length !== 1) {
        problems.push(`M${m.id} ${label}#${i + 1}: expected exactly 1 blank`);
      }
      if (!translations[prompt]) problems.push(`M${m.id} ${label}#${i + 1}: missing translation for "${prompt}"`);
      if (seenWritten.has(prompt)) {
        problems.push(`duplicate written exercise "${prompt}" in ${seenWritten.get(prompt)} and M${m.id}.${label}#${i + 1}`);
      } else {
        seenWritten.set(prompt, `M${m.id}.${label}#${i + 1}`);
      }
    });
  };

  checkWritten("gap", m.grammar.gapfill, "text", true);
  checkWritten("g.kw", m.grammar.transform, "original", false);
  checkWritten("wf", m.use.wordFormation, "text", true);
  checkWritten("u.kw", m.use.keyWord, "original", false);

  [...m.vocab, ...m.collocations, ...m.phrasal].forEach((v) => {
    const key = v.en.toLowerCase();
    if (seenVocab.has(key)) problems.push(`duplicate vocab "${v.en}" M${seenVocab.get(key)} and M${m.id}`);
    else seenVocab.set(key, m.id);
  });
}

// Check answer position bias across entire sections
for (const [label, answers] of Object.entries(sectionCounts)) {
  const freq = {};
  answers.forEach((a) => { freq[a] = (freq[a] || 0) + 1; });
  const maxShare = Math.max(...Object.values(freq)) / Math.max(1, answers.length);
  if (maxShare > 0.55) {
    problems.push(`MCQ position bias in "${label}": ${JSON.stringify(freq)} (max ${(maxShare * 100).toFixed(0)}%)`);
  }
}

// Check diagnostic vs final tests
const diag = (await import(pathToFileURL(path.join(root, "content", "diagnostic.mjs")).href)).default;
const fin = (await import(pathToFileURL(path.join(root, "content", "final.mjs")).href)).default;
checkLiteralEscapes(diag, "diagnostic");
checkLiteralEscapes(fin, "final");
const diagSet = new Set(diag.questions.map((q) => q.text.toLowerCase().trim()));
fin.questions.forEach((q, i) => {
  if (diagSet.has(q.text.toLowerCase().trim())) {
    problems.push(`final Q${i + 1} duplicates diagnostic: "${q.text}"`);
  }
});
if (new Set(fin.questions.map((q) => q.text.toLowerCase().trim())).size !== fin.questions.length) {
  problems.push("final test has duplicate questions");
}

if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log("content audit: OK");
