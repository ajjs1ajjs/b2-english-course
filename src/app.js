/* B2 English Course — interactive app (data embedded as JSON) */
(function () {
  "use strict";

  const DATA = JSON.parse(document.getElementById("course-data").textContent);
  const COURSE = DATA.course;
  const MODULES = DATA.modules;
  const FINAL = DATA.final;
  const DIAG = DATA.diagnostic;
  const TOC_PAGES = DATA.tocPages || {};
  const TRANSLATIONS = DATA.translations || {};
  const byId = new Map(MODULES.map((m) => [m.id, m]));

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  /* ---------------- storage ---------------- */
  const store = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch (e) {
        return fallback;
      }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode */ }
    },
    del(key) {
      try { localStorage.removeItem(key); } catch (e) {}
    },
  };

  let PROGRESS = store.get("b2.progress", {});
  let SRS = store.get("b2.srs", {});
  const THEME = store.get("b2.theme", "light");

  function syncSave(force) {
    try { if (window.__b2Sync) window.__b2Sync(Boolean(force)); } catch (e) { /* standalone mode */ }
  }
  function saveProgress() { store.set("b2.progress", PROGRESS); syncSave(); }
  function saveSrs() { store.set("b2.srs", SRS); syncSave(); }

  /* ---------------- helpers ---------------- */
  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function attr(value) { return esc(value); }
  function norm(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/[\u2018\u2019\u0060\u00b4]/g, "'")
      .replace(/[.,!?;:]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }
  function letter(i) { return "abcdefgh"[i]; }
  function pct(done, total) { return total ? Math.round((done / total) * 100) : 0; }
  function moduleDone(id) {
    const p = PROGRESS[id] || {};
    return Object.keys(p).filter((k) => p[k]).length;
  }

  let toastTimer = null;
  function toast(message) {
    const el = $("#toast");
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2200);
  }

  /* ---------------- totals ---------------- */
  function totals(m) {
    return {
      grammar: m.grammar.gapfill.length + m.grammar.choice.length + m.grammar.transform.length,
      reading: m.reading.questions.length,
      listening: m.listening.questions.length,
      use: m.use.cloze.length + m.use.wordFormation.length + m.use.keyWord.length,
      writing: 1,
      speaking: 1,
      test: m.test.length,
    };
  }
  function moduleTotal(m) {
    const t = totals(m);
    return Object.values(t).reduce((a, b) => a + b, 0);
  }
  function sectionDone(m, section) {
    const p = PROGRESS[m.id] || {};
    return Object.keys(p).filter((k) => p[k] && k.includes("." + section + ".")).length;
  }
  function vocabStats(m) {
    const groups = [["vocab", m.vocab.length], ["coll", m.collocations.length], ["phrasal", m.phrasal.length]];
    let total = 0, seen = 0;
    groups.forEach(([type, n]) => {
      total += n;
      for (let i = 0; i < n; i++) if (SRS[`${m.id}.${type}.${i}`]) seen += 1;
    });
    return { done: seen, total };
  }
  function sectionStat(m, section) {
    if (section === "vocab") return vocabStats(m);
    return { done: sectionDone(m, section), total: totals(m)[section] || 0 };
  }

  /* ---------------- speech ---------------- */
  let voices = [];
  function refreshVoices() { voices = window.speechSynthesis ? speechSynthesis.getVoices() : []; }
  if (window.speechSynthesis) {
    refreshVoices();
    speechSynthesis.onvoiceschanged = refreshVoices;
  }
  function speak(text, rate) {
    if (!("speechSynthesis" in window)) { toast("Озвучення недоступне в цьому браузері."); return; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-GB";
    u.rate = rate || 0.92;
    const preferred = voices.find((v) => /en-GB/i.test(v.lang)) || voices.find((v) => /^en/i.test(v.lang));
    if (preferred) u.voice = preferred;
    speechSynthesis.speak(u);
  }
  function stopSpeech() { if (window.speechSynthesis) speechSynthesis.cancel(); }

  /* ---------------- routing ---------------- */
  function parseHash() {
    const raw = location.hash.replace(/^#\/?/, "");
    const parts = raw.split("/").filter(Boolean);
    if (!parts.length) return { view: "home" };
    if (parts[0] === "review") return { view: "review" };
    if (parts[0] === "vocab") return { view: "vocab" };
    if (parts[0] === "final") return { view: "test", kind: "final" };
    if (parts[0] === "diagnostic") return { view: "test", kind: "diagnostic" };
    if (parts[0] === "m" && parts[1]) {
      const id = Number(parts[1]);
      return { view: "module", id, tab: parts[2] || "overview" };
    }
    return { view: "home" };
  }

  function go(hash) { location.hash = hash; }

  /* ---------------- resume: remember where the reader stopped ---------------- */
  const SCROLL_KEY = "b2.scroll";
  const LAST_HASH_KEY = "b2.lastHash";
  const scrollMemory = store.get(SCROLL_KEY, {}) || {};
  let scrollSaveTimer = null;
  let lastRenderedHash = location.hash || "#/";

  function currentHash() { return location.hash || "#/"; }

  function saveScroll() {
    const top = Math.round(window.scrollY || document.documentElement.scrollTop || 0);
    if (scrollMemory[lastRenderedHash] === top) return;
    scrollMemory[lastRenderedHash] = top;
    const keys = Object.keys(scrollMemory);
    if (keys.length > 150) delete scrollMemory[keys[0]];
    store.set(SCROLL_KEY, scrollMemory);
  }

  function notifyLocation() {
    const hash = currentHash();
    store.set(LAST_HASH_KEY, hash);
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: "b2:location", hash }, "*");
      }
    } catch (e) { /* ignore */ }
  }

  window.addEventListener("scroll", () => {
    if (scrollSaveTimer) clearTimeout(scrollSaveTimer);
    scrollSaveTimer = setTimeout(saveScroll, 200);
  }, { passive: true });
  window.addEventListener("pagehide", saveScroll);

  function render() {
    stopSpeech();
    const r = parseHash();
    updateSidebar(r);
    const view = $("#view");
    if (r.view === "home") view.innerHTML = renderHome();
    else if (r.view === "module" && byId.has(r.id)) view.innerHTML = renderModule(byId.get(r.id), r.tab);
    else if (r.view === "review") view.innerHTML = renderReview();
    else if (r.view === "vocab") view.innerHTML = renderVocabPage();
    else if (r.view === "test") view.innerHTML = r.kind === "final" ? renderTestPage(FINAL, "final") : renderTestPage(DIAG, "diagnostic");
    else view.innerHTML = renderHome();
    wireScreen();
    lastRenderedHash = currentHash();
    const top = scrollMemory[lastRenderedHash] || 0;
    window.scrollTo({ top, behavior: "instant" in window ? "instant" : "auto" });
  }

  function updateSidebar(r) {
    $$(".nav a[data-nav]").forEach((a) => {
      const nav = a.dataset.nav;
      let active = false;
      if (nav === "home") active = r.view === "home";
      else if (nav === "review") active = r.view === "review";
      else if (nav === "vocab") active = r.view === "vocab";
      else if (nav === "final") active = r.view === "test" && r.kind === "final";
      else if (nav === "diagnostic") active = r.view === "test" && r.kind === "diagnostic";
      else if (nav.startsWith("m:")) active = r.view === "module" && r.id === Number(nav.slice(2));
      a.classList.toggle("active", active);
    });
    $$(".nav a[data-nav^='m:']").forEach((a) => {
      const m = byId.get(Number(a.dataset.nav.slice(2)));
      if (!m) return;
      const done = moduleDone(m.id);
      const total = moduleTotal(m);
      let dot = a.querySelector(".done-dot");
      if (done >= total && !dot) {
        dot = document.createElement("span");
        dot.className = "done-dot";
        a.appendChild(dot);
      } else if (done < total && dot) {
        dot.remove();
      }
    });
    const all = MODULES.reduce((s, m) => s + moduleTotal(m), 0);
    const done = MODULES.reduce((s, m) => s + moduleDone(m.id), 0);
    const p = pct(done, all);
    const bar = $("#overall-bar");
    if (bar) bar.style.width = p + "%";
    const label = $("#overall-label");
    if (label) label.textContent = p + "%";
  }

  /* ---------------- home ---------------- */
  function renderHome() {
    const all = MODULES.reduce((s, m) => s + moduleTotal(m), 0);
    const done = MODULES.reduce((s, m) => s + moduleDone(m.id), 0);
    const words = MODULES.reduce((s, m) => s + m.vocab.length + m.collocations.length + m.phrasal.length, 0);
    const next = MODULES.find((m) => moduleDone(m.id) < moduleTotal(m)) || null;
    const cards = MODULES.map((m) => {
      const d = moduleDone(m.id);
      const t = moduleTotal(m);
      const p = pct(d, t);
      return `
        <a class="week-row" href="#/m/${m.id}">
          <div class="wk">Тиждень ${m.id}</div>
          <div><div class="t">${esc(m.title)}</div><div class="g">${esc(m.grammar.title)}</div></div>
          <div class="pct">${p}%</div>
          <div class="bar"><i style="width:${p}%"></i></div>
        </a>`;
    }).join("");

    return `
      <section class="hero">
        <div class="big-num">B2</div>
        <span class="tag">CEFR · Upper-Intermediate</span>
        <h1>Англійська до рівня B2 за 12 тижнів</h1>
        <p class="lead">11 тематичних модулів, граматика, читання, аудіювання, письмо й говоріння. Одна система — три формати: PDF-зошит, інтерактив і Anki.</p>
        <div class="actions">
          ${next ? `<a class="btn btn-primary" href="#/m/${next.id}">Продовжити: модуль ${next.id} →</a>` : `<a class="btn btn-primary" href="#/final">Фінальний тест →</a>`}
          <a class="btn" href="b2-course.pdf" download>Завантажити PDF</a>
          <a class="btn" href="#/review">Повторення лексики</a>
        </div>
      </section>

      <div class="stat-grid">
        <div class="stat"><b>${MODULES.length}</b><span>тематичних модулів</span></div>
        <div class="stat"><b>${words}</b><span>лексичних одиниць</span></div>
        <div class="stat"><b>${all}</b><span>вправ із самоперевіркою</span></div>
        <div class="stat"><b>${pct(done, all)}%</b><span>курсу пройдено</span></div>
      </div>

      <div class="two-col">
        <div>
          <h2 style="font-size:20px;margin-bottom:12px">Програма</h2>
          <div class="week-strip">${cards}</div>
        </div>
        <aside style="display:grid;gap:14px;align-content:start">
          <div class="panel">
            <h3>Як працювати з курсом</h3>
            <ul>
              <li><b>3–4 години на тиждень.</b> Один модуль = один тиждень.</li>
              <li>Спочатку лексика й читання, потім граматика, аудіювання та письмо.</li>
              <li>Кожну помилку розбирайте: інтерактив показує пояснення.</li>
              <li>Лексику повторюйте через «Повторення» — інтервали 1–3–7–14–30 днів.</li>
              <li>Наприкінці тижня пройдіть міні-тест і перевірте can-do чекліст.</li>
            </ul>
          </div>
          <div class="panel">
            <h3>Швидкий старт</h3>
            <ul>
              <li><a href="#/diagnostic">Діагностичний тест</a> — визначте стартову точку.</li>
              <li><a href="#/m/1">Модуль 1: Identity</a> — перший тиждень.</li>
              <li><a href="#/vocab">Словник курсу</a> — усі слова з озвученням.</li>
              <li><a href="#/final">Фінальний тест</a> — після 11 модулів.</li>
            </ul>
          </div>
          <div class="panel">
            <h3>Anki-колода</h3>
            <p class="small muted" style="margin-bottom:8px">У папці <code>dist/anki</code> — файл <code>b2-vocabulary.apkg</code> для Anki та TSV для імпорту.</p>
            <a class="btn btn-sm" href="anki/b2-vocabulary.apkg" download>Завантажити .apkg</a>
          </div>
        </aside>
      </div>
    `;
  }

  /* ---------------- module shell ---------------- */
  const TABS = [
    ["vocab", "Лексика"], ["grammar", "Граматика"], ["reading", "Читання"],
    ["listening", "Аудіювання"], ["use", "Use of English"], ["writing", "Письмо"],
    ["speaking", "Говоріння"], ["test", "Міні-тест"],
  ];

  function renderModule(m, tab) {
    if (tab === "overview") return renderModuleOverview(m);
    const meta = TABS.find((t) => t[0] === tab);
    if (!meta) return renderModuleOverview(m);
    const body = {
      vocab: renderVocabTab, grammar: renderGrammarTab, reading: renderReadingTab,
      listening: renderListeningTab, use: renderUseTab, writing: renderWritingTab,
      speaking: renderSpeakingTab, test: renderTestTab,
    }[tab](m);
    return `
      <div class="module-head">
        <div class="module-num">${m.id}</div>
        <div><h1>${esc(m.title)}</h1><div class="ua">${esc(m.titleUa)}</div></div>
      </div>
      ${renderTabs(m, tab)}
      ${body}
      <div class="footer-note"><span>Модуль ${m.id} · ${esc(m.title)}</span><span>Тиждень ${m.id} із 12</span></div>
    `;
  }

  function renderTabs(m, active) {
    return `<nav class="tabs">${TABS.map(([key, label]) => {
      const st = sectionStat(m, key);
      const tick = st.done >= st.total && st.total > 0 ? '<span class="tick">✓</span>' : "";
      return `<a class="tab ${key === active ? "active" : ""}" href="#/m/${m.id}/${key}">${label}${tick}</a>`;
    }).join("")}</nav>`;
  }

  function renderModuleOverview(m) {
    const t = totals(m);
    const total = moduleTotal(m);
    const done = moduleDone(m.id);
    const sections = [
      ["vocab", "Лексика", `${m.vocab.length + m.collocations.length + m.phrasal.length} одиниць`, "Слова, колокації та фразові дієслова з прикладами."],
      ["grammar", "Граматика", `${t.grammar} вправ`, m.grammar.title],
      ["reading", "Читання", `${t.reading} запитань`, m.reading.title],
      ["listening", "Аудіювання", `${t.listening} запитань`, m.listening.title],
      ["use", "Use of English", `${t.use} завдань`, "Множинний вибір, словотворення, трансформації."],
      ["writing", "Письмо", "1 завдання", m.writing.title],
      ["speaking", "Говоріння", "1 сесія", "Монолог, діалог і корисні фрази."],
      ["test", "Міні-тест", `${t.test} питань`, "Перевірка модуля."],
    ];
    return `
      <div class="module-head">
        <div class="module-num">${m.id}</div>
        <div><h1>${esc(m.title)}</h1><div class="ua">${esc(m.titleUa)}</div></div>
      </div>
      <p class="lead">${esc(m.intro)}</p>
      <div class="two-col" style="margin-top:20px">
        <div class="panel">
          <h3>Після модуля ви зможете</h3>
          <ul class="goals">${m.goals.map((g) => `<li>${esc(g)}</li>`).join("")}</ul>
        </div>
        <div class="panel">
          <h3>План тижня</h3>
          <div class="plan">${m.weekPlan.map((d) => `<div class="d"><b>${esc(d.day)}</b><span>${esc(d.focus)}</span><br><span>${d.minutes} хв</span></div>`).join("")}</div>
        </div>
      </div>
      <div style="margin:22px 0 8px;display:flex;align-items:center;gap:12px;flex-wrap:wrap">
        <div class="progress-track" style="flex:1;max-width:260px"><i style="width:${pct(done, total)}%"></i></div>
        <span class="small muted">${done} / ${total} виконано</span>
        <a class="btn btn-primary btn-sm" href="#/m/${m.id}/vocab">Почати модуль →</a>
      </div>
      <div class="week-strip" style="margin-top:10px">
        ${sections.map(([key, label, count, desc]) => {
          const st = sectionStat(m, key);
          return `<a class="week-row" href="#/m/${m.id}/${key}" style="grid-template-columns:1fr auto">
            <div><div class="t">${label} <span class="tag grey">${esc(count)}</span></div><div class="g">${esc(desc)}</div></div>
            <div class="pct">${st.done}/${st.total}</div>
          </a>`;
        }).join("")}
      </div>
    `;
  }

  /* ---------------- vocabulary ---------------- */
  function vocabRows(items, mid, type) {
    return items.map((v, i) => `
      <tr data-search="${attr((v.en + " " + v.ua + " " + v.ex).toLowerCase())}">
        <td class="en">${esc(v.en)}
          <button class="speak-btn" data-act="speak" data-text="${attr(v.en)}" title="Озвучити">▶</button>
        </td>
        <td class="ua">${esc(v.ua)}</td>
        <td class="ex">${esc(v.ex)}</td>
        <td class="small muted" style="white-space:nowrap">${srsLabel(mid, type, i)}</td>
      </tr>`).join("");
  }
  function srsLabel(mid, type, i) {
    const s = SRS[`${mid}.${type}.${i}`];
    if (!s) return "new";
    if (s.box >= 4) return "known";
    return "learning";
  }

  function renderVocabTab(m) {
    return `
      <h2 class="section-title"><span class="no">01</span> Vocabulary</h2>
      <p class="section-sub">${esc(m.vocabIntro || "Слова та вирази модуля. Натисніть ▶, щоб почути вимову.")}</p>
      <div class="vocab-tools"><input type="search" placeholder="Пошук: слово, переклад або приклад…" data-act="filter" data-target="vocab-table"></div>
      <div class="card pad" style="padding:8px 14px 14px">
        <table class="v-table" id="vocab-table"><thead><tr><th>English</th><th>Українською</th><th>Example</th><th></th></tr></thead>
        <tbody>${vocabRows(m.vocab, m.id, "vocab")}</tbody></table>
      </div>
      <h3 style="margin-top:24px">Collocations</h3>
      <div class="card pad" style="padding:8px 14px 14px">
        <table class="v-table"><thead><tr><th>English</th><th>Українською</th><th>Example</th><th></th></tr></thead>
        <tbody>${vocabRows(m.collocations, m.id, "coll")}</tbody></table>
      </div>
      <h3 style="margin-top:24px">Phrasal verbs & idioms</h3>
      <div class="card pad" style="padding:8px 14px 14px">
        <table class="v-table"><thead><tr><th>English</th><th>Українською</th><th>Example</th><th></th></tr></thead>
        <tbody>${vocabRows(m.phrasal, m.id, "phrasal")}</tbody></table>
      </div>
      <div class="check-row"><a class="btn btn-primary" href="#/m/${m.id}/grammar">Далі: граматика →</a></div>
    `;
  }

  /* ---------------- grammar ---------------- */
  function renderGrammarTab(m) {
    const g = m.grammar;
    const gap = g.gapfill.map((q, i) => {
      const key = `${m.id}.grammar.gap.${i + 1}`;
      ANSWERS.set(key, q.answer);
      return `<div class="q" data-key="${key}" data-mod="${m.id}" data-ua="${attr(q.text)}">
        <span class="qn">${i + 1}.</span> <span class="sentence">${esc(q.text).replace(/_{2,}/g, `<input class="blank" data-input="${key}" autocomplete="off" spellcheck="false" aria-label="Відповідь ${i + 1}">`)}</span>
        <span class="feedback" data-fb="${key}"></span>${hintBtn(key)}
        <div class="small muted" data-reveal="${key}" style="display:none"></div>
      </div>`;
    }).join("");
    const choice = g.choice.map((q, i) => mcqHTML(q, `${m.id}.grammar.choice.${i + 1}`, i + 1, m.id)).join("");
    const transform = g.transform.map((q, i) => {
      const key = `${m.id}.grammar.kw.${i + 1}`;
      ANSWERS.set(key, q.answer);
      return `<div class="q transform" data-key="${key}" data-mod="${m.id}" data-ua="${attr(q.original)}">
        <span class="qn">${i + 1}.</span> <span class="orig">${esc(q.original)}</span>
        <div><span class="kw">${esc(q.keyword)}</span></div>
        <div class="line"><span>${esc(q.start)}</span><input data-input="${key}" autocomplete="off" spellcheck="false" aria-label="Відповідь ${i + 1}"><span class="feedback" data-fb="${key}"></span>${hintBtn(key)}</div>
        <div class="small muted" data-reveal="${key}" style="display:none"></div>
      </div>`;
    }).join("");

    return `
      <h2 class="section-title"><span class="no">02</span> Grammar</h2>
      <h3 style="font-size:22px">${esc(g.title)}</h3>
      <p class="section-sub">${esc(g.uaTitle || "")}</p>
      <div class="theory">
        ${g.sections.map((s) => `
          <div class="part">
            <h3>${esc(s.h)}</h3>
            ${s.body.map((p) => `<p>${esc(p)}</p>`).join("")}
            ${s.ex && s.ex.length ? `<div class="ex-list">${s.ex.map((e) => `<div class="ex"><span class="e">${esc(e.en)}</span><span class="u">— ${esc(e.ua)}</span></div>`).join("")}</div>` : ""}
          </div>`).join("")}
        <div class="part">
          <h3>Типові помилки</h3>
          <div class="mistakes">${g.mistakes.map((x) => `<div class="mistake"><div class="wrong">${esc(x.wrong)}</div><div class="right">${esc(x.right)}</div><div class="note">${esc(x.note)}</div></div>`).join("")}</div>
        </div>
      </div>

      <div class="ex-block" id="grp-${m.id}-gap">
        <h3>Practice 1 · Заповніть пропуски</h3>
        <p class="hint">Поставте дієслово в дужках у правильну форму. Enter — перевірити.</p>
        <div class="q-list">${gap}</div>
        <div class="check-row"><button class="btn btn-sm" data-act="check-group" data-group="${m.id}-gap">Перевірити все</button><button class="btn btn-sm btn-ghost" data-act="reveal-group" data-group="${m.id}-gap">Показати відповіді</button></div>
      </div>

      <div class="ex-block">
        <h3>Practice 2 · Оберіть правильний варіант</h3>
        <div class="q-list">${choice}</div>
      </div>

      <div class="ex-block" id="grp-${m.id}-kw">
        <h3>Practice 3 · Key word transformation</h3>
        <p class="hint">Перепишіть речення, використавши виділене слово, так, щоб зміст не змінився.</p>
        <div class="q-list">${transform}</div>
        <div class="check-row"><button class="btn btn-sm" data-act="check-group" data-group="${m.id}-kw">Перевірити все</button><button class="btn btn-sm btn-ghost" data-act="reveal-group" data-group="${m.id}-kw">Показати відповіді</button></div>
      </div>
      <div class="check-row"><a class="btn btn-primary" href="#/m/${m.id}/reading">Далі: читання →</a></div>
    `;
  }

  /* ---------------- MCQ shared ---------------- */
  const ANSWERS = new Map();
  const MCQS = new Map();
  const HINTS = new Map();
  const ATTEMPTS = new Map();

  function hintBtn(key) {
    return `<button class="hint-btn" type="button" data-act="hint" data-hint-key="${key}">Підказка</button>`;
  }

  function mcqHTML(q, key, n, mid) {
    MCQS.set(key, q);
    return `<div class="q" data-mcq="${key}" data-mod="${mid}">
      <span class="qn">${n}.</span> <span class="sentence">${esc(q.text || q.q)}</span>
      <div class="options">${q.options.map((o, j) => `<button class="opt" data-act="mcq" data-key="${key}" data-i="${j}">${letter(j)}) ${esc(o)}</button>`).join("")}</div>
      <div class="why" data-why="${key}">${esc(q.why || "")}</div>
    </div>`;
  }

  /* ---------------- reading ---------------- */
  function renderReadingTab(m) {
    const r = m.reading;
    return `
      <h2 class="section-title"><span class="no">03</span> Reading</h2>
      <p class="section-sub">Прочитайте текст і дайте відповіді. Не користуйтеся словником під час першого читання.</p>
      <article class="reading">
        <h2>${esc(r.title)}</h2>
        <p class="lead">${esc(r.lead)}</p>
        ${r.paragraphs.map((p, i) => `<p class="${i === 0 ? "drop" : ""}">${esc(p)}</p>`).join("")}
      </article>
      <div class="ex-block">
        <h3>Comprehension</h3>
        <div class="q-list">${r.questions.map((q, i) => mcqHTML(q, `${m.id}.reading.${i + 1}`, i + 1, m.id)).join("")}</div>
      </div>
      <div class="check-row"><a class="btn btn-primary" href="#/m/${m.id}/listening">Далі: аудіювання →</a></div>
    `;
  }

  /* ---------------- listening ---------------- */
  function renderListeningTab(m) {
    const l = m.listening;
    const flat = l.script.join("\n\n");
    return `
      <h2 class="section-title"><span class="no">04</span> Listening</h2>
      <p class="section-sub">${esc(l.context || "Прослухайте аудіо двічі та дайте відповіді.")}</p>
      <div class="audio-bar">
        <button class="btn btn-primary btn-sm" data-act="tts-play" data-text="${attr(flat)}">▶ Прослухати</button>
        <button class="btn btn-sm" data-act="tts-stop">■ Стоп</button>
        <span class="status">Озвучення браузера (en-GB). Спочатку слухайте без тексту.</span>
      </div>
      <div class="ex-block">
        <h3>Questions</h3>
        <div class="q-list">${l.questions.map((q, i) => mcqHTML(q, `${m.id}.listening.${i + 1}`, i + 1, m.id)).join("")}</div>
      </div>
      <details class="ex-block">
        <summary style="cursor:pointer;font-weight:600">Показати скрипт (після відповідей)</summary>
        <div class="script" style="margin-top:12px">${l.script.map((p) => {
          const match = p.match(/^([A-Z][A-Za-z ]{1,20}):\s*(.*)$/);
          return match ? `<p><span class="who">${esc(match[1])}:</span> ${esc(match[2])}</p>` : `<p>${esc(p)}</p>`;
        }).join("")}</div>
      </details>
      <div class="check-row"><a class="btn btn-primary" href="#/m/${m.id}/use">Далі: Use of English →</a></div>
    `;
  }

  /* ---------------- use of English ---------------- */
  function renderUseTab(m) {
    const u = m.use;
    const cloze = u.cloze.map((q, i) => mcqHTML(q, `${m.id}.use.cloze.${i + 1}`, i + 1, m.id)).join("");
    const wf = u.wordFormation.map((q, i) => {
      const key = `${m.id}.use.wf.${i + 1}`;
      ANSWERS.set(key, q.answer);
      return `<div class="q" data-key="${key}" data-mod="${m.id}" data-ua="${attr(q.text)}">
        <span class="qn">${i + 1}.</span> <span class="sentence">${esc(q.text).replace(/_{2,}/g, `<input class="blank" data-input="${key}" autocomplete="off" spellcheck="false" aria-label="Відповідь ${i + 1}">`)}</span>
        ${q.hint ? `<span class="given">${esc(q.hint)}</span>` : ""}
        <span class="feedback" data-fb="${key}"></span>${hintBtn(key)}
        <div class="small muted" data-reveal="${key}" style="display:none"></div>
      </div>`;
    }).join("");
    const kw = u.keyWord.map((q, i) => {
      const key = `${m.id}.use.kw.${i + 1}`;
      ANSWERS.set(key, q.answer);
      return `<div class="q transform" data-key="${key}" data-mod="${m.id}" data-ua="${attr(q.original)}">
        <span class="qn">${i + 1}.</span> <span class="orig">${esc(q.original)}</span>
        <div><span class="kw">${esc(q.keyword)}</span></div>
        <div class="line"><span>${esc(q.start)}</span><input data-input="${key}" autocomplete="off" spellcheck="false" aria-label="Відповідь ${i + 1}"><span class="feedback" data-fb="${key}"></span>${hintBtn(key)}</div>
        <div class="small muted" data-reveal="${key}" style="display:none"></div>
      </div>`;
    }).join("");
    return `
      <h2 class="section-title"><span class="no">05</span> Use of English</h2>
      <p class="section-sub">Формат, близький до Cambridge B2 First: лексика, словотворення та трансформації.</p>
      <div class="ex-block">
        <h3>Part 1 · Multiple-choice cloze</h3>
        <div class="q-list">${cloze}</div>
      </div>
      <div class="ex-block" id="grp-${m.id}-wf">
        <h3>Part 2 · Word formation</h3>
        <p class="hint">Утворіть потрібну форму від слова в дужках.</p>
        <div class="q-list">${wf}</div>
        <div class="check-row"><button class="btn btn-sm" data-act="check-group" data-group="${m.id}-wf">Перевірити все</button><button class="btn btn-sm btn-ghost" data-act="reveal-group" data-group="${m.id}-wf">Показати відповіді</button></div>
      </div>
      <div class="ex-block" id="grp-${m.id}-usekw">
        <h3>Part 3 · Key word transformation</h3>
        <div class="q-list">${kw}</div>
        <div class="check-row"><button class="btn btn-sm" data-act="check-group" data-group="${m.id}-usekw">Перевірити все</button><button class="btn btn-sm btn-ghost" data-act="reveal-group" data-group="${m.id}-usekw">Показати відповіді</button></div>
      </div>
      <div class="check-row"><a class="btn btn-primary" href="#/m/${m.id}/writing">Далі: письмо →</a></div>
    `;
  }

  /* ---------------- writing ---------------- */
  function renderWritingTab(m) {
    const w = m.writing;
    const done = (PROGRESS[m.id] || {})[`${m.id}.writing.done`];
    return `
      <h2 class="section-title"><span class="no">06</span> Writing</h2>
      <h3 style="font-size:21px">${esc(w.title)}</h3>
      <div class="task-box">
        <span class="tag warm">Завдання</span>
        <p>${esc(w.task)}</p>
        ${w.bullets && w.bullets.length ? `<ul class="small" style="margin:0;padding-left:18px">${w.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : ""}
        <p class="small muted" style="margin-top:8px">${w.words ? esc(w.words) : "120–180 слів"}</p>
      </div>
      <div class="model">
        <div class="mh">Model answer</div>
        ${w.model.split("\n\n").map((p) => `<p>${esc(p)}</p>`).join("")}
      </div>
      <div class="two-col" style="margin-top:18px">
        <div class="panel">
          <h3>Чекліст перед здачею</h3>
          <ul class="checklist">${w.checklist.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>
        </div>
        <div class="panel">
          <h3>Корисні фрази</h3>
          <div class="phrasebox">${w.useful.map((p) => `<span>${esc(p)}</span>`).join("")}</div>
          <button class="btn ${done ? "" : "btn-primary"} btn-sm" style="margin-top:14px" data-act="toggle-done" data-mod="${m.id}" data-key="${m.id}.writing.done">
            ${done ? "✓ Виконано — скасувати" : "Позначити виконаним"}
          </button>
        </div>
      </div>
      <div class="check-row"><a class="btn btn-primary" href="#/m/${m.id}/speaking">Далі: говоріння →</a></div>
    `;
  }

  /* ---------------- speaking ---------------- */
  function renderSpeakingTab(m) {
    const s = m.speaking;
    const done = (PROGRESS[m.id] || {})[`${m.id}.speaking.done`];
    return `
      <h2 class="section-title"><span class="no">07</span> Speaking</h2>
      <p class="section-sub">Записуйте себе на телефон: 1–2 хвилини на завдання. Потім слухайте й позначайте, що покращити.</p>
      <div class="speak-grid">
        <div class="speak-card">
          <h3>Part 1 · Warm-up</h3>
          <ul>${s.part1.map((q) => `<li>${esc(q)}</li>`).join("")}</ul>
        </div>
        <div class="speak-card">
          <h3>Part 2 · Long turn</h3>
          <p class="small" style="margin:0 0 6px">${esc(s.part2.prompt)}</p>
          <ul>${s.part2.points.map((q) => `<li>${esc(q)}</li>`).join("")}</ul>
        </div>
      </div>
      <div class="panel" style="margin-top:16px">
        <h3>Фрази для впевненої відповіді</h3>
        <div class="phrasebox">${s.phrases.map((p) => `<span>${esc(p)}</span>`).join("")}</div>
      </div>
      <div class="panel" style="margin-top:14px">
        <h3>Self-check</h3>
        <ul class="checklist">
          <li>Я відповідав(ла) 90–120 секунд без довгих пауз.</li>
          <li>Використав(ла) щонайменше 5 нових слів модуля.</li>
          <li>Є приклад або історія, а не лише загальні фрази.</li>
          <li>Я виправив(ла) найчастішу помилку після прослуховування.</li>
        </ul>
        <button class="btn ${done ? "" : "btn-primary"} btn-sm" style="margin-top:14px" data-act="toggle-done" data-mod="${m.id}" data-key="${m.id}.speaking.done">
          ${done ? "✓ Виконано — скасувати" : "Позначити виконаним"}
        </button>
      </div>
      <div class="check-row"><a class="btn btn-primary" href="#/m/${m.id}/test">Далі: міні-тест →</a></div>
    `;
  }

  /* ---------------- module test ---------------- */
  function renderTestTab(m) {
    const total = m.test.length;
    const done = sectionDone(m, "test");
    return `
      <h2 class="section-title"><span class="no">08</span> Mini-test</h2>
      <p class="section-sub">${total} питань на лексику та граматику модуля. Мета — 7/8 або краще.</p>
      ${done >= total ? `<div class="test-score show">Модуль завершено: <b>${done}/${total}</b> правильних відповідей.</div>` : ""}
      <div class="ex-block">
        <div class="q-list">${m.test.map((q, i) => mcqHTML(q, `${m.id}.test.${i + 1}`, i + 1, m.id)).join("")}</div>
      </div>
      <div class="check-row"><a class="btn" href="#/m/${m.id}">← Огляд модуля</a><a class="btn btn-primary" href="#/review">Повторити лексику →</a></div>
    `;
  }

  /* ---------------- vocabulary page ---------------- */
  function renderVocabPage() {
    const all = [];
    MODULES.forEach((m) => {
      const groups = [["vocab", "Слово", m.vocab], ["coll", "Колокація", m.collocations], ["phrasal", "Фразове дієслово", m.phrasal]];
      groups.forEach(([type, label, items]) => items.forEach((v, i) => all.push({ ...v, mid: m.id, type, label, mtitle: m.title })));
    });
    return `
      <h1>Словник курсу</h1>
      <p class="lead">${all.length} лексичних одиниць з 11 модулів. Шукайте, слухайте вимову та додавайте в повторення.</p>
      <div class="vocab-tools"><input type="search" placeholder="Пошук англійською або українською…" data-act="filter" data-target="all-vocab"><a class="btn btn-sm" href="#/review">Повторення →</a></div>
      <div class="card pad" style="padding:8px 14px 14px">
        <table class="v-table" id="all-vocab"><thead><tr><th>English</th><th>Українською</th><th>Example</th><th>Модуль</th></tr></thead>
        <tbody>
          ${all.map((v) => `<tr data-search="${attr((v.en + " " + v.ua + " " + v.ex).toLowerCase())}">
            <td class="en">${esc(v.en)} <button class="speak-btn" data-act="speak" data-text="${attr(v.en)}">▶</button></td>
            <td class="ua">${esc(v.ua)}</td>
            <td class="ex">${esc(v.ex)}</td>
            <td class="small"><a href="#/m/${v.mid}/vocab">${v.mid}</a></td>
          </tr>`).join("")}
        </tbody></table>
      </div>
      <div class="empty" data-empty-for="all-vocab" style="display:none">Нічого не знайдено.</div>
    `;
  }

  /* ---------------- SRS review ---------------- */
  const BOX_DAYS = [0, 1, 3, 7, 14, 30];
  let session = null;

  function buildDeck() {
    const cards = [];
    MODULES.forEach((m) => {
      [["vocab", "vocab"], ["coll", "collocations"], ["phrasal", "phrasal"]].forEach(([type, field]) => {
        m[field].forEach((v, i) => {
          const key = `${m.id}.${type}.${i}`;
          cards.push({ key, front: v.en, back: v.ua, ex: v.ex, module: m.id, title: m.title });
        });
      });
    });
    return cards;
  }
  const DECK = buildDeck();

  function dueCards() {
    const now = Date.now();
    return DECK.filter((c) => {
      const s = SRS[c.key];
      return !s || !s.due || s.due <= now;
    });
  }

  function startSession(limit) {
    const due = dueCards().slice(0, limit || 20);
    session = { queue: due.map((c) => c.key), index: 0, revealed: false, reviewed: 0, again: 0 };
    render();
  }

  function renderReview() {
    const due = dueCards();
    if (!session) {
      const known = Object.values(SRS).filter((s) => s.box >= 4).length;
      return `
        <div class="review-wrap">
          <h1>Повторення лексики</h1>
          <p class="lead">Інтервальне повторення за системою Лейтнера: 1 → 3 → 7 → 14 → 30 днів.</p>
          <div class="stat-grid" style="grid-template-columns:repeat(3,1fr)">
            <div class="stat"><b>${DECK.length}</b><span>усього карток</span></div>
            <div class="stat"><b>${due.length}</b><span>на сьогодні</span></div>
            <div class="stat"><b>${known}</b><span>засвоєно</span></div>
          </div>
          <div class="panel" style="text-align:center;padding:36px">
            <p style="margin-bottom:16px">${due.length ? "Є картки, які час повторити." : "На сьогодні все повторено. Нові картки з’являться завтра."}</p>
            ${due.length ? `<button class="btn btn-primary" data-act="srs-start" data-limit="20">Почати сесію (20 карток) →</button>` : `<a class="btn" href="#/m/1">Повернутися до модулів</a>`}
          </div>
          <p class="small muted" style="margin-top:14px">«Ще раз» — картка повернеться завтра; «Добре» — через 1–3–7–14–30 днів; «Легко» — стрибок на два кроки.</p>
        </div>`;
    }

    const card = DECK.find((c) => c.key === session.queue[session.index]);
    if (!card) {
      const finished = session;
      session = null;
      return `
        <div class="review-wrap"><div class="done-card">
          <div class="big" style="font-size:44px">✓</div>
          <h1>Сесію завершено</h1>
          <p class="lead">Повторено карток: ${finished.reviewed}. З них «ще раз»: ${finished.again}.</p>
          <div class="check-row" style="justify-content:center"><a class="btn btn-primary" href="#/review">До повторень</a><a class="btn" href="#/">На головну</a></div>
        </div></div>`;
    }

    return `
      <div class="review-wrap">
        <div class="review-meta">Картка ${session.index + 1} із ${session.queue.length} · Модуль ${card.module}: ${esc(card.title)}</div>
        <div class="flashcard">
          <div class="fc-module">Module ${card.module}</div>
          <div class="fc-front">${esc(card.front)}</div>
          <button class="speak-btn" style="margin-top:12px" data-act="speak" data-text="${attr(card.front)}">▶</button>
          ${session.revealed ? `
            <div class="fc-back">${esc(card.back)}</div>
            <div class="fc-ex">${esc(card.ex)}</div>` : `<div class="fc-hint">Згадайте переклад, потім натисніть «Показати».</div>`}
        </div>
        <div class="review-actions">
          ${session.revealed ? `
            <button class="btn" data-act="srs-rate" data-rate="again">Ще раз</button>
            <button class="btn btn-primary" data-act="srs-rate" data-rate="good">Добре</button>
            <button class="btn" data-act="srs-rate" data-rate="easy">Легко</button>` : `
            <button class="btn btn-primary" data-act="srs-reveal">Показати відповідь</button>
            <button class="btn btn-ghost" data-act="srs-skip">Пропустити</button>`}
        </div>
      </div>`;
  }

  function rateCard(rate) {
    const key = session.queue[session.index];
    const prev = SRS[key] || { box: 0 };
    let box = prev.box || 0;
    if (rate === "again") box = 0;
    else if (rate === "good") box = Math.min(box + 1, 5);
    else box = Math.min(box + 2, 5);
    const days = BOX_DAYS[box] || 0;
    const due = Date.now() + Math.max(days, rate === "again" ? 1 : 0) * 86400000;
    SRS[key] = { box, due, seen: (prev.seen || 0) + 1, last: Date.now() };
    saveSrs();
    session.reviewed += 1;
    if (rate === "again") session.again += 1;
    session.index += 1;
    session.revealed = false;
    render();
  }

  /* ---------------- final / diagnostic test ---------------- */
  function renderTestPage(test, kind) {
    const isFinal = kind === "final";
    const lastScore = (PROGRESS[kind] || {})[`${kind}.score`];
    return `
      <div class="module-head">
        <div class="module-num">${isFinal ? "★" : "?"}</div>
        <div><h1>${esc(test.title)}</h1><div class="ua">${esc(test.titleUa || "")}</div></div>
      </div>
      <p class="lead">${esc(test.intro)}</p>
      ${lastScore != null ? `<p class="small muted">Кращий результат: <b>${esc(lastScore)}</b> / ${test.questions.length}</p>` : ""}
      ${isFinal && test.parts ? test.parts.map((p) => `
        <div class="panel" style="margin-top:14px"><h3>${esc(p.title)}</h3><p class="small" style="margin:0">${esc(p.desc)}</p></div>`).join("") : ""}
      <div class="card pad" style="margin-top:18px" data-test-wrap="${kind}">
        ${test.questions.map((q, i) => `
          <div class="final-q" data-test-q="${i}" data-answer="${q.answer}">
            <div class="q"><span class="qn">${i + 1}.</span> ${esc(q.text)}</div>
            <div class="opts">${q.options.map((o, j) => `<label><input type="radio" name="${kind}-q${i}" value="${j}"><span>${letter(j)}) ${esc(o)}</span></label>`).join("")}</div>
          </div>`).join("")}
        <div class="check-row"><button class="btn btn-primary" data-act="test-submit" data-kind="${kind}">Перевірити результат</button><button class="btn btn-ghost" data-act="test-reset" data-kind="${kind}">Очистити</button></div>
        <div class="test-score" data-test-result="${kind}"></div>
      </div>
      ${test.writing ? `<div class="panel" style="margin-top:18px"><h3>${esc(test.writing.title)}</h3><p>${esc(test.writing.task)}</p></div>` : ""}
      ${test.selfAssessment ? `<div class="panel" style="margin-top:14px"><h3>Can-do self-assessment</h3><ul class="checklist">${test.selfAssessment.map((s) => `<li>${esc(s)}</li>`).join("")}</ul></div>` : ""}
      <div class="check-row"><a class="btn" href="#/">На головну</a></div>
    `;
  }

  function submitTest(kind) {
    const wrap = $(`[data-test-wrap="${kind}"]`);
    if (!wrap) return;
    let correct = 0;
    const qs = $$("[data-test-q]", wrap);
    qs.forEach((q, i) => {
      const answer = Number(q.dataset.answer);
      const chosen = $(`input[name="${kind}-q${i}"]:checked`, q);
      $$("label", q).forEach((l, j) => {
        l.style.background = "";
        if (j === answer) l.style.background = "var(--ok-soft)";
        if (chosen && Number(chosen.value) === j && j !== answer) l.style.background = "var(--danger-soft)";
      });
      if (chosen && Number(chosen.value) === answer) correct += 1;
    });
    PROGRESS[kind] = PROGRESS[kind] || {};
    PROGRESS[kind][`${kind}.score`] = correct;
    PROGRESS[kind][`${kind}.total`] = qs.length;
    saveProgress();
    const band = (kind === "final" ? FINAL.bands : DIAG.bands || []).find((b) => correct >= b.min && correct <= b.max);
    const result = $(`[data-test-result="${kind}"]`);
    result.innerHTML = `Результат: <b>${correct} / ${qs.length}</b>${band ? ` — ${esc(band.label)}` : ""}`;
    result.classList.add("show");
    result.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  /* ---------------- event wiring ---------------- */
  function wireScreen() {
    // restore answered MCQ state after re-render
    $$("[data-mcq]").forEach((q) => {
      const key = q.dataset.mcq;
      const rec = (PROGRESS[q.dataset.mod] || {})[key];
      if (rec) {
        const meta = MCQS.get(key);
        if (!meta) return;
        q.dataset.answered = "1";
        $$(".opt", q).forEach((b, j) => {
          b.disabled = true;
          if (j === meta.answer) b.classList.add("ok");
        });
        const why = $(`[data-why="${key}"]`, q);
        if (why) why.classList.add("show");
      }
    });
  }

  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (!el) return;
    const act = el.dataset.act;

    if (act === "speak") { speak(el.dataset.text, 0.9); }
    else if (act === "tts-play") { speak(el.dataset.text, 0.9); }
    else if (act === "tts-stop") { stopSpeech(); }
    else if (act === "mcq") { answerMCQ(el); }
    else if (act === "check-group") { checkGroup(el.dataset.group); }
    else if (act === "reveal-group") { revealGroup(el.dataset.group); }
    else if (act === "hint") { showHint(el.closest("[data-key]"), el.dataset.hintKey, false); }
    else if (act === "toggle-done") {
      const mod = el.dataset.mod, key = el.dataset.key;
      PROGRESS[mod] = PROGRESS[mod] || {};
      PROGRESS[mod][key] = !PROGRESS[mod][key];
      saveProgress();
      render();
      updateOverall();
    }
    else if (act === "srs-start") { startSession(Number(el.dataset.limit) || 20); }
    else if (act === "srs-reveal") { session.revealed = true; render(); }
    else if (act === "srs-skip") { session.index += 1; session.revealed = false; render(); }
    else if (act === "srs-rate") { rateCard(el.dataset.rate); }
    else if (act === "test-submit") { submitTest(el.dataset.kind); }
    else if (act === "test-reset") {
      const wrap = $(`[data-test-wrap="${el.dataset.kind}"]`);
      $$("input", wrap).forEach((i) => { i.checked = false; });
      $$("label", wrap).forEach((l) => { l.style.background = ""; });
      $(`[data-test-result="${el.dataset.kind}"]`).classList.remove("show");
    }
    else if (act === "theme") {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      store.set("b2.theme", next);
      syncSave();
    }
    else if (act === "menu") {
      $(".sidebar").classList.toggle("open");
      $(".overlay").classList.toggle("show");
    }
    else if (act === "reset-progress") {
      if (confirm("Скинути весь прогрес і повторення? Це незворотно.")) {
        store.del("b2.progress"); store.del("b2.srs");
        PROGRESS = {}; SRS = {}; session = null;
        syncSave(true);
        render(); updateOverall(); toast("Прогрес скинуто");
      }
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches("[data-input]")) {
      e.preventDefault();
      checkInput(e.target.closest("[data-key]"));
    }
  });

  document.addEventListener("input", (e) => {
    if (e.target.matches("[data-input]")) {
      const wrapper = e.target.closest("[data-key]");
      if (!wrapper) return;
      const key = wrapper.dataset.key;
      const fb = $(`[data-fb="${key}"]`, wrapper);
      const accepted = (ANSWERS.get(key) || []).map(norm);
      if (accepted.includes(norm(e.target.value))) {
        // Record a corrected answer immediately, without waiting for Enter.
        checkInput(wrapper);
      } else {
        e.target.classList.remove("ok", "bad");
        if (fb && fb.textContent) { fb.textContent = ""; fb.className = "feedback"; }
      }
      return;
    }
    if (e.target.matches("[data-act='filter']")) {
      const q = norm(e.target.value);
      const table = document.getElementById(e.target.dataset.target);
      if (!table) return;
      let visible = 0;
      $$("tbody tr", table).forEach((tr) => {
        const match = !q || (tr.dataset.search || "").includes(q);
        tr.style.display = match ? "" : "none";
        if (match) visible += 1;
      });
      const empty = $(`[data-empty-for="${e.target.dataset.target}"]`);
      if (empty) empty.style.display = visible ? "none" : "block";
    }
  });

  window.addEventListener("hashchange", () => {
    saveScroll();
    notifyLocation();
    render();
  });

  function checkInput(wrapper) {
    if (!wrapper) return;
    const key = wrapper.dataset.key;
    const mod = wrapper.dataset.mod;
    const input = $("[data-input]", wrapper);
    if (!input) return;
    const accepted = (ANSWERS.get(key) || []).map(norm);
    const value = norm(input.value);
    const fb = $(`[data-fb="${key}"]`, wrapper);
    if (!value) return;
    if (accepted.includes(value)) {
      input.classList.remove("bad"); input.classList.add("ok");
      if (fb) { fb.textContent = "✓ Правильно"; fb.className = "feedback ok"; }
      HINTS.delete(key); ATTEMPTS.delete(key);
      const box = $(`[data-reveal="${key}"]`, wrapper);
      if (box) box.style.display = "none";
      markKey(mod, key);
    } else {
      const tries = (ATTEMPTS.get(key) || 0) + 1;
      ATTEMPTS.set(key, tries);
      input.classList.remove("ok"); input.classList.add("bad");
      if (fb) {
        fb.textContent = tries >= 3
          ? "✕ Ще не те. Скористайтеся «Підказка» або «Показати відповіді»."
          : "✕ Ще не те — спробуйте ще раз";
        fb.className = "feedback bad";
      }
      if (tries >= 2) showHint(wrapper, key, true);
    }
  }

  function maskAnswer(answer, revealedWords) {
    return answer.split(/\s+/).map((word, i) => {
      if (/^[\d.,!?;:—–-]+$/.test(word)) return word;
      if (i < revealedWords) return word;
      return word.charAt(0) + "_".repeat(Math.max(1, word.length - 1));
    }).join(" ");
  }

  function grammarNotes(answer, wrapper) {
    const answerText = ` ${answer.toLowerCase()} `;
    const sentenceRaw = wrapper.querySelector(".sentence")?.textContent || "";
    const sentence = sentenceRaw.toLowerCase();
    const prefix = (wrapper.querySelector(".line > span")?.textContent || "").toLowerCase();
    const combined = ` ${prefix} ${answerText} `;
    const context = ` ${sentence} ${answerText} `;
    const notes = [];
    const base = (sentenceRaw.match(/\(([^)]+)\)/) || [])[1];
    if (base) {
      const words = answer.split(/\s+/);
      const last = words[words.length - 1].toLowerCase();
      if (last.startsWith(base.toLowerCase()) && last !== base.toLowerCase()) {
        notes.push(`Базова форма: ${base} → ${last}.`);
      }
    }
    if (/\b(have|has) been\b/.test(combined) && /ing\b/.test(combined)) notes.push("Present Perfect Continuous: have/has been + V-ing.");
    else if (/\bhad been\b/.test(combined) && /ing\b/.test(combined)) notes.push("Past Perfect Continuous: had been + V-ing.");
    else if (/\bwill have\b/.test(combined)) notes.push("Future Perfect: will have + V3.");
    else if (/\bwould have\b/.test(combined)) notes.push("would have + V3 (третя умовна).");
    else if (/\bhad\b/.test(combined)) notes.push("Past Perfect: had + V3.");
    else if (/\b(have|has)\b/.test(combined)) notes.push("Present Perfect: have/has + V3 (третя форма дієслова).");
    if (/\bsince\b/.test(context)) notes.push("since + момент початку (since 2020, since school) → Present Perfect.");
    if (/\bfor\b/.test(context) && /\b(have|has|had)\b/.test(combined)) notes.push("for + тривалість (for two years) разом із Perfect.");
    if (/\bdespite\b/.test(answerText)) notes.push("despite + іменник або -ing.");
    if (/\balthough\b/.test(answerText)) notes.push("although + повне речення.");
    if (/\bwish\b/.test(answerText)) notes.push("wish + Past Simple (тепер) / Past Perfect (минуле).");
    if (/\bwould rather\b/.test(answerText)) notes.push("would rather + інфінітив без to.");
    if (/\bused to\b/.test(answerText)) notes.push("used to + інфінітив (минула звичка).");
    if (/\bneedn't\b/.test(answerText)) notes.push("needn't + інфінітив.");
    if (/\benough\b/.test(answerText)) notes.push("enough після прикметника, перед іменником.");
    if (/\btoo\b/.test(answerText)) notes.push("too + прикметник (занадто).");
    if (/\bsuch\b/.test(answerText)) notes.push("such + (a/an) + прикметник + іменник.");
    else if (/\bso\b/.test(answerText) && !/\bso that\b/.test(answerText)) notes.push("so + прикметник/прислівник.");
    return notes.slice(0, 3);
  }

  function showHint(wrapper, key, automatic) {
    if (!wrapper) return;
    const level = Math.min((HINTS.get(key) || 0) + 1, 3);
    HINTS.set(key, level);
    const answer = (ANSWERS.get(key) || [""])[0];
    const notes = grammarNotes(answer, wrapper);
    const notesHtml = notes.map((note) => `<br><span class="uk">${esc(note)}</span>`).join("");
    const original = (wrapper.dataset.ua || wrapper.querySelector(".orig")?.textContent || "").trim();
    const translation = TRANSLATIONS[original] || "";
    const translationHtml = translation ? `<br><span class="uk">Переклад: ${esc(translation)}</span>` : "";
    const transform = wrapper.classList.contains("transform");
    const tip = transform
      ? "Ключове слово мусить бути у відповіді. Визначте час і структуру, які воно підказує, і змініть лише потрібну частину."
      : "Зверніть увагу на час речення й на те, яка частина мови потрібна в пропуску.";
    let html = "";
    if (level === 1) {
      html = `<b>Підказка 1 з 3${automatic ? " (автоматично)" : ""}.</b> Слів у відповіді: ${answer.split(/\s+/).length}.`
        + `<br>Структура: <code>${esc(maskAnswer(answer, 0))}</code>`
        + translationHtml
        + `<br><span class="uk">${esc(tip)}</span>`;
    } else if (level === 2) {
      html = `<b>Підказка 2 з 3.</b> Почніть так: <code>${esc(maskAnswer(answer, 1))}</code>`
        + translationHtml
        + notesHtml
        + `<br><span class="uk">Перевірте час, прийменник, порядок слів і форму дієслова.</span>`;
    } else {
      html = `<b>Відповідь:</b> <code>${esc(answer)}</code>`
        + translationHtml
        + notesHtml
        + `<br><span class="uk">Введіть її самостійно, щоб зафіксувати результат, і розберіть, чому саме така форма.</span>`;
    }
    const box = $(`[data-reveal="${key}"]`, wrapper);
    if (box) {
      box.style.display = "block";
      box.className = "hint-box";
      box.innerHTML = html;
    }
  }

  function checkGroup(group) {
    const root = document.getElementById(`grp-${group}`);
    if (!root) return;
    $$("[data-key]", root).forEach((w) => {
      const input = $("[data-input]", w);
      if (input && input.value.trim() && !input.disabled) checkInput(w);
    });
  }

  function revealGroup(group) {
    const root = document.getElementById(`grp-${group}`);
    if (!root) return;
    $$("[data-key]", root).forEach((w) => {
      const key = w.dataset.key;
      const input = $("[data-input]", w);
      if (!input) return;
      input.value = (ANSWERS.get(key) || [""])[0];
      input.classList.remove("bad"); input.classList.add("ok");
      const fb = $(`[data-fb="${key}"]`, w);
      if (fb) { fb.textContent = "→ правильна відповідь"; fb.className = "feedback ok"; }
      const rev = $(`[data-reveal="${key}"]`, w);
      if (rev) rev.style.display = "none";
    });
  }

  function answerMCQ(btn) {
    const key = btn.dataset.key;
    const chosen = Number(btn.dataset.i);
    const meta = MCQS.get(key);
    const wrapper = btn.closest("[data-mcq]");
    if (!meta || !wrapper || wrapper.dataset.answered) return;
    wrapper.dataset.answered = "1";
    const mod = wrapper.dataset.mod;
    $$(".opt", wrapper).forEach((b, j) => {
      b.disabled = true;
      if (j === meta.answer) b.classList.add("ok");
    });
    if (chosen !== meta.answer) btn.classList.add("bad");
    const why = $(`[data-why="${key}"]`, wrapper);
    if (why) why.classList.add("show");
    if (chosen === meta.answer) markKey(mod, key);
  }

  function markKey(mod, key) {
    if (!mod) return;
    PROGRESS[mod] = PROGRESS[mod] || {};
    PROGRESS[mod][key] = 1;
    saveProgress();
    updateOverall();
    updateTicks(mod);
  }

  function updateOverall() {
    const all = MODULES.reduce((s, m) => s + moduleTotal(m), 0);
    const done = MODULES.reduce((s, m) => s + moduleDone(m.id), 0);
    const p = pct(done, all);
    const bar = $("#overall-bar");
    if (bar) bar.style.width = p + "%";
    const label = $("#overall-label");
    if (label) label.textContent = p + "%";
    $$(".nav a[data-nav^='m:']").forEach((a) => {
      const m = byId.get(Number(a.dataset.nav.slice(2)));
      if (!m) return;
      let dot = a.querySelector(".done-dot");
      const complete = moduleDone(m.id) >= moduleTotal(m);
      if (complete && !dot) { dot = document.createElement("span"); dot.className = "done-dot"; a.appendChild(dot); }
      else if (!complete && dot) dot.remove();
    });
  }

  function updateTicks(mid) {
    const m = byId.get(mid);
    if (!m) return;
    $$(".tabs .tab").forEach((tab) => {});
  }

  /* ---------------- print view ---------------- */
  function renderPrint() {
    const html = `
      ${printCover()}
      ${printHowTo()}
      ${printTOC()}
      ${printDiagnostic(DIAG)}
      ${MODULES.map(printModule).join("")}
      ${printFinal(FINAL)}
      ${printAnswerKey()}
      ${printScripts()}
      <div class="footer-line"><span>B2 English Course · ${esc(COURSE.titleUa)}</span><span>v${esc(COURSE.version)}</span></div>
    `;
    const mount = $("#print-view");
    if (mount) mount.innerHTML = html;
    window.__printReady = true;
  }

  function printCover() {
    return `<section class="p-cover">
      <div class="kicker">Self-study course · CEFR B2</div>
      <h1>English for <br>Upper-Intermediate</h1>
      <div class="sub">Англійська до рівня B2 за 12 тижнів</div>
      <div class="rule"></div>
      <div class="meta">11 тематичних модулів · лексика · граматика · читання · аудіювання<br>Use of English · письмо · говоріння · фінальний тест</div>
      <div class="lvl">B2 · UPPER-INTERMEDIATE</div>
      <div class="meta" style="margin-top:14mm">Версія ${esc(COURSE.version)} · ${esc(COURSE.date)}</div>
    </section>`;
  }

  function printHowTo() {
    return `<section class="p-section">
      <h2>Як користуватися курсом</h2>
      <div class="sub">Проста система, яка працює, якщо триматися ритму</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8mm">
        <div>
          <h3>Тижневий ритм</h3>
          <p><b>День 1 (60 хв).</b> Лексика + читання. Спочатку прогляньте слова, потім прочитайте текст без словника й дайте відповіді.</p>
          <p><b>День 2 (60 хв).</b> Граматика: розберіть теорію, зробіть вправи, випишіть свої помилки.</p>
          <p><b>День 3 (60 хв).</b> Аудіювання + Use of English. Слухайте двічі: спочатку на загальне розуміння, потім на деталі.</p>
          <p><b>День 4 (45–60 хв).</b> Письмо, говоріння, міні-тест. Запишіть себе на телефон і порівняйте з чеклістом.</p>
        </div>
        <div>
          <h3>Три формати</h3>
          <p><b>PDF (цей зошит).</b> Для друку або планшета: письмові вправи, нотатки, повторення без екрана.</p>
          <p><b>Інтерактивна версія.</b> Автоперевірка, пояснення до відповідей, озвучення текстів, збереження прогресу.</p>
          <p><b>Anki.</b> ${DECK.length} карток з лексики курсу. Повторюйте 10–15 хвилин на день.</p>
          <h3 style="margin-top:6mm">Якщо щось незрозуміло</h3>
          <p>Позначте рядок олівцем і поверніться наступного дня. Правило: спершу зрозуміти, потім запам’ятати, лише потім — швидкість.</p>
        </div>
      </div>
      <h3>Цілі курсу</h3>
      <p>Після 12 тижнів ви зможете підтримувати розгорнуту розмову на знайомі й частково незнайомі теми, розуміти автентичні тексти та аудіо, писати структуровані тексти (есе, лист, рецензію) і впевнено пояснювати свою думку з аргументами. Курс орієнтований на загальну англійську B2; формати вправ близькі до Cambridge B2 First.</p>
      <h3>Анатомія модуля</h3>
      <div class="anatomy">
        <div class="a"><b>01 · Vocabulary</b><span>22 слова, колокації та фразові дієслова</span></div>
        <div class="a"><b>02 · Grammar</b><span>теорія, типові помилки, 19 вправ</span></div>
        <div class="a"><b>03 · Reading</b><span>текст 350–450 слів + 5 запитань</span></div>
        <div class="a"><b>04 · Listening</b><span>аудіо або TTS + 4 запитання</span></div>
        <div class="a"><b>05 · Use of English</b><span>15 завдань у форматі B2 First</span></div>
        <div class="a"><b>06 · Writing</b><span>завдання, модель і чекліст</span></div>
        <div class="a"><b>07 · Speaking</b><span>промпти, фрази й self-check</span></div>
        <div class="a"><b>08 · Mini-test</b><span>8 питань на повторення модуля</span></div>
      </div>
      <h3 style="margin-top:6mm">Що знадобиться</h3>
      <p>Зошит або планшет для письмових вправ, телефон для запису говоріння, 60 хвилин тиші на кожну сесію. Словник — лише після першого прочитання тексту. Головне — регулярність: краще 40 хвилин чотири рази на тиждень, ніж одна тригодинна сесія.</p>
    </section>`;
  }

  function printTOC() {
    const modPages = TOC_PAGES.modules || {};
    const rows = [
      { n: "0", t: "Diagnostic test", u: "Діагностичний тест", w: "Перед стартом", p: TOC_PAGES.diagnostic },
      ...MODULES.map((m) => ({ n: String(m.id), t: m.title, u: m.titleUa, w: `Тиждень ${m.id}`, p: modPages[m.id] })),
      { n: "★", t: "Final test & review", u: "Фінальний тест і підсумок", w: "Тиждень 12", p: TOC_PAGES.final },
      { n: "A", t: "Answer key", u: "Відповіді до всіх вправ", w: "Довідка", p: TOC_PAGES.answer },
      { n: "B", t: "Listening scripts", u: "Скрипти аудіювання", w: "Довідка", p: TOC_PAGES.scripts },
    ];
    return `<section class="p-section" style="break-before:page">
      <h2>Зміст</h2>
      <div class="sub">12 тижнів · 11 модулів · діагностика та фінальний тест</div>
      <div class="toc">${rows.map((r) => `<div class="row"><span class="n">${esc(r.n)}</span><span class="t">${esc(r.t)}</span><span class="u">${esc(r.u)}</span><span class="w">${esc(r.w)}</span><span class="p">${r.p ? esc(r.p) : ""}</span></div>`).join("")}</div>
      <p class="small" style="margin-top:6mm;color:#6b7280">Відповіді до всіх вправ — у кінці зошита. Скрипти аудіювання — в додатку після ключів.</p>
    </section>`;
  }

  function printModule(m) {
    return `<section id="pm-${m.id}">
      <div class="module-cover">
        <div class="wk">Module ${m.id} · Week ${m.id}</div>
        <h1>${esc(m.title)}</h1>
        <div class="ua">${esc(m.titleUa)}</div>
        <p class="intro">${esc(m.intro)}</p>
        <div class="goalbox"><h3>Після модуля ви зможете</h3><ul>${m.goals.map((g) => `<li>${esc(g)}</li>`).join("")}</ul></div>
        <div class="plan">${m.weekPlan.map((d) => `<div class="d"><b>${esc(d.day)}</b>${esc(d.focus)} · ${d.minutes} хв</div>`).join("")}</div>
      </div>
      ${printVocab(m)}
      ${printGrammar(m)}
      ${printReadingBlock(m)}
      ${printListeningBlock(m)}
      ${printUseBlock(m)}
      ${printWritingBlock(m)}
      ${printSpeakingBlock(m)}
      ${printTestBlock(m)}
    </section>`;
  }

  function printVocab(m) {
    const table = (items) => `<table class="vocab-table"><thead><tr><th>English</th><th>Українською</th><th>Example</th></tr></thead><tbody>
      ${items.map((v) => `<tr><td class="w">${esc(v.en)}</td><td class="u">${esc(v.ua)}</td><td class="e">${esc(v.ex)}</td></tr>`).join("")}
    </tbody></table>`;
    return `<section class="block">
      <h2>Vocabulary</h2>
      <p class="intro">${esc(m.vocabIntro || "Ключова лексика модуля. Звертайте увагу на колокації — саме вони роблять мову природною.")}</p>
      ${table(m.vocab)}
      <div class="vocab-sub">Collocations</div>
      ${table(m.collocations)}
      <div class="vocab-sub">Phrasal verbs & idioms</div>
      ${table(m.phrasal)}
    </section>`;
  }

  function printGrammar(m) {
    const g = m.grammar;
    return `<section class="block">
      <h2>Grammar · ${esc(g.title)}</h2>
      <div class="theory-print">
        ${g.sections.map((s) => `<div class="part"><h3>${esc(s.h)}</h3>${s.body.map((p) => `<p>${esc(p)}</p>`).join("")}
          ${s.ex && s.ex.length ? `<ul class="examples">${s.ex.map((e) => `<li><span class="en">${esc(e.en)}</span> <span class="ua">— ${esc(e.ua)}</span></li>`).join("")}</ul>` : ""}
        </div>`).join("")}
      </div>
      <h3>Типові помилки</h3>
      <table class="mistake-table"><thead><tr><th style="width:38%">✕ Неправильно</th><th style="width:38%">✓ Правильно</th><th>Чому</th></tr></thead><tbody>
        ${g.mistakes.map((x) => `<tr><td class="w">${esc(x.wrong)}</td><td class="r">${esc(x.right)}</td><td class="n">${esc(x.note)}</td></tr>`).join("")}
      </tbody></table>

      <div class="exercise"><h4>Practice 1 · Заповніть пропуски</h4><p class="hint">Поставте слово в дужках у правильну форму.</p>
        <ol class="q-list-print">${g.gapfill.map((q, i) => `<li class="q-print"><span class="qn">${i + 1}.</span>${printBlanks(q.text)}</li>`).join("")}</ol>
      </div>
      <div class="exercise"><h4>Practice 2 · Оберіть правильний варіант</h4>
        <ol class="q-list-print">${g.choice.map((q, i) => printMCQ(q, i)).join("")}</ol>
      </div>
      <div class="exercise"><h4>Practice 3 · Key word transformation</h4><p class="hint">Перепишіть речення, використавши виділене слово.</p>
        <ol class="q-list-print">${g.transform.map((q, i) => `<li class="q-print"><span class="qn">${i + 1}.</span><span class="en">${esc(q.original)}</span><br><span class="kw">${esc(q.keyword)}</span> <span class="start">${esc(q.start)}</span><span class="answer-line"></span></li>`).join("")}</ol>
      </div>
    </section>`;
  }

  function printBlanks(text) {
    return esc(text).replace(/_{2,}/g, '<span class="answer-line"></span>');
  }

  function printMCQ(q, i) {
    return `<li class="q-print"><span class="qn">${i + 1}.</span>${esc(q.text || q.q)}
      <div class="opts">${q.options.map((o, j) => `<span>${letter(j)}) ${esc(o)}</span>`).join("")}</div></li>`;
  }

  function printReadingBlock(m) {
    const r = m.reading;
    return `<section class="block">
      <h2>Reading</h2>
      <div class="reading-print">
        <h3>${esc(r.title)}</h3>
        <div class="lead">${esc(r.lead)}</div>
        ${r.paragraphs.map((p) => `<p>${esc(p)}</p>`).join("")}
      </div>
      <div class="exercise"><h4>Comprehension</h4>
        <ol class="q-list-print">${r.questions.map((q, i) => printMCQ(q, i)).join("")}</ol>
      </div>
    </section>`;
  }

  function printListeningBlock(m) {
    const l = m.listening;
    return `<section class="block">
      <h2>Listening</h2>
      <div class="audio-note">Аудіо доступне в інтерактивній версії курсу (кнопка «Прослухати», озвучення en-GB). Скрипт — у додатку в кінці зошита. Спочатку дайте відповіді, потім перевіряйте скрипт.</div>
      <p class="intro">${esc(l.context || "Прослухайте запис двічі.")}</p>
      <div class="exercise"><h4>Questions</h4>
        <ol class="q-list-print">${l.questions.map((q, i) => printMCQ(q, i)).join("")}</ol>
      </div>
    </section>`;
  }

  function printUseBlock(m) {
    const u = m.use;
    return `<section class="block">
      <h2>Use of English</h2>
      <div class="exercise"><h4>Part 1 · Multiple-choice cloze</h4>
        <ol class="q-list-print">${u.cloze.map((q, i) => printMCQ(q, i)).join("")}</ol>
      </div>
      <div class="exercise"><h4>Part 2 · Word formation</h4>
        <ol class="q-list-print">${u.wordFormation.map((q, i) => `<li class="q-print"><span class="qn">${i + 1}.</span>${printBlanks(q.text)} ${q.hint ? `<span class="start">${esc(q.hint)}</span>` : ""}</li>`).join("")}</ol>
      </div>
      <div class="exercise"><h4>Part 3 · Key word transformation</h4>
        <ol class="q-list-print">${u.keyWord.map((q, i) => `<li class="q-print"><span class="qn">${i + 1}.</span><span class="en">${esc(q.original)}</span><br><span class="kw">${esc(q.keyword)}</span> <span class="start">${esc(q.start)}</span><span class="answer-line"></span></li>`).join("")}</ol>
      </div>
    </section>`;
  }

  function printWritingBlock(m) {
    const w = m.writing;
    return `<section class="block">
      <h2>Writing</h2>
      <h3>${esc(w.title)}</h3>
      <div class="task-box-print"><div class="lbl">Завдання · ${esc(w.words || "120–180 слів")}</div><p>${esc(w.task)}</p>
        ${w.bullets && w.bullets.length ? `<ul style="margin:1mm 0 0;padding-left:5mm;font-size:9.6pt">${w.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : ""}
      </div>
      <div class="model-print"><div class="lbl">Model answer</div>${w.model.split("\n\n").map((p) => `<p>${esc(p)}</p>`).join("")}</div>
      <div style="display:grid;grid-template-columns:1.1fr .9fr;gap:6mm">
        <div><div class="vocab-sub" style="margin-top:2mm">Checklist</div><ul class="check-print">${w.checklist.map((c) => `<li>${esc(c)}</li>`).join("")}</ul></div>
        <div><div class="vocab-sub" style="margin-top:2mm">Useful language</div><div class="phrase-print">${w.useful.map((p) => `<span>${esc(p)}</span>`).join("")}</div></div>
      </div>
    </section>`;
  }

  function printSpeakingBlock(m) {
    const s = m.speaking;
    return `<section class="block">
      <h2>Speaking</h2>
      <p class="intro">Записуйте себе на телефон: 1–2 хвилини на завдання. Слухайте запис і позначайте, що покращити.</p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:6mm">
        <div><h3>Part 1 · Warm-up</h3><ul style="margin:0;padding-left:5mm;font-size:9.6pt">${s.part1.map((q) => `<li>${esc(q)}</li>`).join("")}</ul></div>
        <div><h3>Part 2 · Long turn</h3><p class="small" style="font-style:italic">${esc(s.part2.prompt)}</p><ul style="margin:0;padding-left:5mm;font-size:9.6pt">${s.part2.points.map((q) => `<li>${esc(q)}</li>`).join("")}</ul></div>
      </div>
      <div class="vocab-sub" style="margin-top:3mm">Useful phrases</div>
      <div class="phrase-print">${s.phrases.map((p) => `<span>${esc(p)}</span>`).join("")}</div>
      <div class="vocab-sub" style="margin-top:3mm">Self-check</div>
      <ul class="check-print">
        <li>Я відповідав(ла) 90–120 секунд без довгих пауз.</li>
        <li>Використав(ла) щонайменше 5 нових слів модуля.</li>
        <li>Є приклад або історія, а не лише загальні фрази.</li>
        <li>Я виправив(ла) найчастішу помилку після прослуховування.</li>
      </ul>
    </section>`;
  }

  function printTestBlock(m) {
    return `<section class="block test-block">
      <h2>Mini-test</h2>
      <p class="intro">${m.test.length} питань · 10 хвилин. Мета — 7/8 або краще. Відповіді — в кінці зошита.</p>
      <div class="test-score">Результат: <span></span> / ${m.test.length}</div>
      <ol class="q-list-print">${m.test.map((q, i) => printMCQ(q, i)).join("")}</ol>
      <div class="test-notes">
        <div class="lbl">Після тесту · Що повторити</div>
        <p class="small">Запишіть 2–3 помилки або теми, до яких варто повернутися.</p>
        <div class="note-line"></div><div class="note-line"></div><div class="note-line"></div><div class="note-line"></div>
      </div>
    </section>`;
  }

  function printDiagnostic(d) {
    return `<section class="p-section" style="break-before:page">
      <h2>${esc(d.title)}</h2>
      <div class="sub">${esc(d.intro)}</div>
      <ol class="q-list-print">${d.questions.map((q, i) => printMCQ(q, i)).join("")}</ol>
      <p class="small" style="margin-top:4mm">Результат: _____ / ${d.questions.length}. ${esc(d.note || "")}</p>
    </section>`;
  }

  function printFinal(f) {
    return `<section class="final-cover">
      <h1>${esc(f.title)}</h1>
      <p>${esc(f.intro)}</p>
    </section>
    <section class="p-section">
      <h2>Final test</h2>
      <div class="sub">${f.questions.length} питань · 45 хвилин · без словника</div>
      <ol class="q-list-print">${f.questions.map((q, i) => printMCQ(q, i)).join("")}</ol>
      ${f.writing ? `<div class="task-box-print" style="margin-top:5mm"><div class="lbl">Writing</div><p>${esc(f.writing.task)}</p><p class="small">${esc(f.writing.words || "")}</p></div>` : ""}
      ${f.selfAssessment ? `<h3>Can-do self-assessment</h3><ul class="check-print">${f.selfAssessment.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>` : ""}
    </section>`;
  }

  function printAnswerKey() {
    return `<section class="key-block">
      <h2>Answer key · Відповіді</h2>
      <p class="small" style="color:#6b7280">Спочатку виконайте вправу, потім перевіряйте. Якщо помилка повторюється — поверніться до теорії.</p>
      ${MODULES.map((m) => {
        const g = m.grammar, r = m.reading, l = m.listening, u = m.use, t = m.test;
        return `<div class="key-item"><b>Module ${m.id} · ${esc(m.title)}</b>
          <span><i>Grammar 1:</i> ${g.gapfill.map((q, i) => `${i + 1}. ${esc(q.answer[0])}`).join(" · ")}</span><br>
          <span><i>Grammar 2:</i> ${g.choice.map((q, i) => `${i + 1}${letter(q.answer)}`).join(" · ")} · <i>3:</i> ${g.transform.map((q, i) => `${i + 1}. ${esc(q.start)} ${esc(q.answer[0])}`).join(" · ")}</span><br>
          <span><i>Reading:</i> ${r.questions.map((q, i) => `${i + 1}${letter(q.answer)}`).join(" · ")} · <i>Listening:</i> ${l.questions.map((q, i) => `${i + 1}${letter(q.answer)}`).join(" · ")}</span><br>
          <span><i>Use of English:</i> ${u.cloze.map((q, i) => `${i + 1}${letter(q.answer)}`).join(" · ")} · WF: ${u.wordFormation.map((q, i) => `${i + 1}. ${esc(q.answer[0])}`).join(" · ")} · KW: ${u.keyWord.map((q, i) => `${i + 1}. ${esc(q.start)} ${esc(q.answer[0])}`).join(" · ")}</span><br>
          <span><i>Mini-test:</i> ${t.map((q, i) => `${i + 1}${letter(q.answer)}`).join(" · ")}</span>
        </div>`;
      }).join("")}
      <div class="key-item"><b>Diagnostic test</b><span>${DIAG.questions.map((q, i) => `${i + 1}${letter(q.answer)}`).join(" · ")}</span></div>
      <div class="key-item"><b>Final test</b><span>${FINAL.questions.map((q, i) => `${i + 1}${letter(q.answer)}`).join(" · ")}</span></div>
      <div class="key-item"><b>Writing</b><span>Модельні відповіді — у кожному модулі після завдання. Оцінюйте за чеклістом: зміст, структура, лексика, граматика.</span></div>
    </section>`;
  }

  function printScripts() {
    return `<section class="key-block">
      <h2>Listening scripts · Скрипти аудіювання</h2>
      <p class="small" style="color:#6b7280">Слухайте без тексту. Відкривайте скрипт лише після відповідей — і прочитайте вголос уголос.</p>
      ${MODULES.map((m) => `<div style="margin-top:4mm;break-inside:avoid">
        <div class="vocab-sub">Module ${m.id} · ${esc(m.listening.title)}</div>
        <div class="script-print">${m.listening.script.map((p) => {
          const match = p.match(/^([A-Z][A-Za-z ]{1,20}):\s*(.*)$/);
          return match ? `<p><span class="who">${esc(match[1])}:</span> ${esc(match[2])}</p>` : `<p>${esc(p)}</p>`;
        }).join("")}</div>
      </div>`).join("")}
    </section>`;
  }

  /* ---------------- init ---------------- */
  document.documentElement.dataset.theme = THEME;
  const isPrint = new URLSearchParams(location.search).has("print");
  if (!isPrint && "scrollRestoration" in history) history.scrollRestoration = "manual";
  if (!isPrint && !location.hash) {
    const lastHash = store.get(LAST_HASH_KEY, "");
    if (lastHash) history.replaceState(null, "", lastHash);
  }
  if (new URLSearchParams(location.search).has("embed")) document.body.classList.add("embed");
  window.addEventListener("message", (e) => {
    if (e.data && e.data.type === "b2:theme") {
      const next = e.data.theme === "dark" ? "dark" : "light";
      document.documentElement.dataset.theme = next;
      store.set("b2.theme", next);
    }
  });
  if (isPrint) {
    document.body.classList.add("print-preview");
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", renderPrint);
    } else {
      renderPrint();
    }
  } else {
    render();
    notifyLocation();
  }

  const params = new URLSearchParams(location.search);
  if (!isPrint) {
    if (params.get("reset") === "1") {
      store.del("b2.progress"); store.del("b2.srs");
      PROGRESS = {}; SRS = {};
      syncSave(true);
    }
  }
})();
