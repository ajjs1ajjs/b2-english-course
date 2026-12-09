import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const files = (await fs.readdir(path.join(root, "content")))
  .filter((f) => /^module-\d+\.mjs$/.test(f))
  .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));

const problems = [];
const seen = new Map();
for (const file of files) {
  const m = (await import(pathToFileURL(path.join(root, "content", file)).href)).default;
  const expect = { vocab: 14, collocations: 5, phrasal: 3, gapfill: 10, choice: 6, transform: 3, readingQ: 5, listeningQ: 4, cloze: 6, wordFormation: 6, keyWord: 3, test: 8 };
  const actual = {
    vocab: m.vocab.length, collocations: m.collocations.length, phrasal: m.phrasal.length,
    gapfill: m.grammar.gapfill.length, choice: m.grammar.choice.length, transform: m.grammar.transform.length,
    readingQ: m.reading.questions.length, listeningQ: m.listening.questions.length,
    cloze: m.use.cloze.length, wordFormation: m.use.wordFormation.length, keyWord: m.use.keyWord.length,
    test: m.test.length,
  };
  for (const [k, v] of Object.entries(expect)) if (actual[k] !== v) problems.push(`M${m.id} ${k}: ${actual[k]} (expected ${v})`);

  const checkMCQ = (label, q, i) => {
    if (!Array.isArray(q.options) || q.options.length < 3) problems.push(`M${m.id} ${label} ${i + 1}: <3 options`);
    if (typeof q.answer !== "number" || q.answer < 0 || q.answer >= q.options.length) problems.push(`M${m.id} ${label} ${i + 1}: bad answer ${q.answer}`);
    if (new Set(q.options).size !== q.options.length) problems.push(`M${m.id} ${label} ${i + 1}: duplicate options`);
    if (!q.why) problems.push(`M${m.id} ${label} ${i + 1}: missing why`);
  };
  m.grammar.choice.forEach((q, i) => checkMCQ("choice", q, i));
  m.reading.questions.forEach((q, i) => checkMCQ("reading", q, i));
  m.listening.questions.forEach((q, i) => checkMCQ("listening", q, i));
  m.use.cloze.forEach((q, i) => checkMCQ("cloze", q, i));
  m.test.forEach((q, i) => checkMCQ("test", q, i));

  [...m.vocab, ...m.collocations, ...m.phrasal].forEach((v) => {
    const key = v.en.toLowerCase();
    if (seen.has(key)) problems.push(`duplicate vocab "${v.en}" M${seen.get(key)} and M${m.id}`);
    else seen.set(key, m.id);
  });
}

console.log(problems.length ? problems.join("\n") : "content audit: OK");
