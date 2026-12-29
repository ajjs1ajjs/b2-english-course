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
  const SEARCH_INDEX = DATA.searchIndex || [];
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
  let ATTEMPTS_PERSIST = store.get("b2.attempts", {}) || {};
  let DRAFTS = store.get("b2.drafts", {}) || {};
  let PREFS = Object.assign(
    { easy: true, ttsRate: 0.92, fontScale: "normal", newLimit: 10 },
    store.get("b2.prefs", {}) || {}
  );
  const EASY = () => PREFS.easy !== false;
  const THEME = store.get("b2.theme", "light");

  function syncSave(force) {
    try { if (window.__b2Sync) window.__b2Sync(Boolean(force)); } catch (e) { /* standalone mode */ }
  }
  function saveProgress() { store.set("b2.progress", PROGRESS); syncSave(); }
  function saveSrs() { store.set("b2.srs", SRS); syncSave(); }
  function saveAttempts() { store.set("b2.attempts", ATTEMPTS_PERSIST); syncSave(); }
  function saveDrafts() { store.set("b2.drafts", DRAFTS); syncSave(); }
  function savePrefs() { store.set("b2.prefs", PREFS); syncSave(); }

  /* Persistent attempt journal: feeds the mistakes page and hub analytics. */
  function recordAttempt(key, correct) {
    const entry = ATTEMPTS_PERSIST[key] || { tries: 0, wrong: 0, done: false, firstTry: false, last: 0 };
    if (correct && entry.done) return entry;
    const first = entry.tries === 0 && !entry.done;
    entry.tries += 1;
    if (!correct) entry.wrong += 1;
    if (correct) entry.done = true;
    if (first) entry.firstTry = Boolean(correct);
    entry.last = Date.now();
    ATTEMPTS_PERSIST[key] = entry;
    saveAttempts();
    return entry;
  }

  function editDistance(a, b) {
    const rows = a.length + 1, cols = b.length + 1;
    const d = Array.from({ length: rows }, () => new Array(cols).fill(0));
    for (let i = 0; i < rows; i++) d[i][0] = i;
    for (let j = 0; j < cols; j++) d[0][j] = j;
    for (let i = 1; i < rows; i++) {
      for (let j = 1; j < cols; j++) {
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
    }
    return d[a.length][b.length];
  }

  const CONTRACTION_MAP = [
    [/\bcan't\b/g, "cannot"], [/\bcan not\b/g, "cannot"], [/\bwon't\b/g, "will not"],
    [/\bshan't\b/g, "shall not"], [/\bdon't\b/g, "do not"], [/\bdoesn't\b/g, "does not"],
    [/\bdidn't\b/g, "did not"], [/\bhaven't\b/g, "have not"], [/\bhasn't\b/g, "has not"],
    [/\bhadn't\b/g, "had not"], [/\bwouldn't\b/g, "would not"], [/\bcouldn't\b/g, "could not"],
    [/\bshouldn't\b/g, "should not"], [/\bmustn't\b/g, "must not"], [/\bneedn't\b/g, "need not"],
    [/\bisn't\b/g, "is not"], [/\baren't\b/g, "are not"], [/\bwasn't\b/g, "was not"],
    [/\bweren't\b/g, "were not"], [/\bi'm\b/g, "i am"], [/\byou're\b/g, "you are"],
    [/\bwe're\b/g, "we are"], [/\bthey're\b/g, "they are"], [/\bi've\b/g, "i have"],
    [/\byou've\b/g, "you have"], [/\bwe've\b/g, "we have"], [/\bthey've\b/g, "they have"],
    [/\bi'll\b/g, "i will"], [/\byou'll\b/g, "you will"], [/\bhe'll\b/g, "he will"],
    [/\bshe'll\b/g, "she will"], [/\bwe'll\b/g, "we will"], [/\bthey'll\b/g, "they will"],
    [/\bit'll\b/g, "it will"], [/\blet's\b/g, "let us"],
  ];
  function expandContractions(s) {
    let out = s;
    for (const [re, rep] of CONTRACTION_MAP) out = out.replace(re, rep);
    return out;
  }

  /* Щадний режим: одна друкарська помилка в довгому слові не карається.
     Короткі граматичні форми (know → known) навмисне не пробачаються.
     Скорочені й повні форми (don't ↔ do not, can't ↔ cannot) еквівалентні. */
  function answersMatch(value, accepted) {
    const v = norm(value);
    if (!v) return false;
    const vExp = expandContractions(v);
    const list = (accepted || []).map(norm);
    if (list.some((a) => a === v || expandContractions(a) === vExp)) return true;
    if (!EASY()) return false;
    return list.some((a) => {
      const aExp = expandContractions(a);
      if (Math.abs(aExp.length - vExp.length) > 1) return false;
      const aw = aExp.split(" "), vw = vExp.split(" ");
      return aw.length === vw.length && aw.every((w, i) =>
        w === vw[i] || (w.length >= 7 && editDistance(w, vw[i]) <= 1));
    });
  }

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
  let speechQueueId = 0;
  function refreshVoices() { voices = window.speechSynthesis ? speechSynthesis.getVoices() : []; }
  if (window.speechSynthesis) {
    refreshVoices();
    speechSynthesis.onvoiceschanged = refreshVoices;
  }
  function pickVoice(offset) {
    const gb = voices.filter((v) => /en-GB/i.test(v.lang));
    const pool = gb.length ? gb : voices.filter((v) => /^en/i.test(v.lang));
    if (!pool.length) return null;
    return pool[offset % pool.length];
  }
  function stripSpeaker(line) {
    const match = String(line || "").match(/^([A-Z][A-Za-z .]{1,22}):\s*(.*)$/);
    return match ? { who: match[1], body: match[2] } : { who: "", body: String(line || "") };
  }
  function clearSpeakingHighlight() {
    $$(".listen-para.speaking").forEach((el) => el.classList.remove("speaking"));
    const pauseBtn = $("[data-act='tts-pause']");
    if (pauseBtn) { pauseBtn.disabled = true; pauseBtn.textContent = "❚❚ Пауза"; }
  }
  function speak(text, rate) {
    if (!("speechSynthesis" in window)) { toast("Озвучення недоступне в цьому браузері."); return; }
    speechQueueId += 1;
    speechSynthesis.cancel();
    clearSpeakingHighlight();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-GB";
    u.rate = rate || PREFS.ttsRate || 0.92;
    const preferred = pickVoice(0);
    if (preferred) u.voice = preferred;
    speechSynthesis.speak(u);
  }
  function speakScript(lines, rate) {
    if (!("speechSynthesis" in window)) { toast("Озвучення недоступне в цьому браузері."); return; }
    speechQueueId += 1;
    const myId = speechQueueId;
    speechSynthesis.cancel();
    clearSpeakingHighlight();
    const speakers = new Map();
    const parsed = (lines || []).map((line) => {
      const p = stripSpeaker(line);
      if (p.who && !speakers.has(p.who)) speakers.set(p.who, speakers.size);
      return { ...p, voiceIdx: p.who ? speakers.get(p.who) : 0 };
    });
    const pauseBtn = $("[data-act='tts-pause']");
    if (pauseBtn) { pauseBtn.disabled = false; pauseBtn.textContent = "❚❚ Пауза"; }
    const playNext = (idx) => {
      if (myId !== speechQueueId) return;
      if (idx >= parsed.length) { clearSpeakingHighlight(); return; }
      const item = parsed[idx];
      $$(".listen-para.speaking").forEach((el) => el.classList.remove("speaking"));
      const row = $(`[data-listen-para="${idx}"]`);
      if (row) row.classList.add("speaking");
      const u = new SpeechSynthesisUtterance(item.body);
      u.lang = "en-GB";
      u.rate = rate || PREFS.ttsRate || 0.92;
      const v = pickVoice(item.voiceIdx);
      if (v) u.voice = v;
      u.onend = () => { if (myId === speechQueueId) setTimeout(() => playNext(idx + 1), 220); };
      u.onerror = () => { if (myId === speechQueueId) clearSpeakingHighlight(); };
      speechSynthesis.speak(u);
    };
    playNext(0);
  }
  function togglePauseSpeech() {
    if (!("speechSynthesis" in window)) return;
    const btn = $("[data-act='tts-pause']");
    if (speechSynthesis.paused) {
      speechSynthesis.resume();
      if (btn) btn.textContent = "❚❚ Пауза";
    } else if (speechSynthesis.speaking) {
      speechSynthesis.pause();
      if (btn) btn.textContent = "▶ Продовжити";
    }
  }
  function stopSpeech() {
    speechQueueId += 1;
    if (window.speechSynthesis) speechSynthesis.cancel();
    clearSpeakingHighlight();
  }

  /* ---------------- routing ---------------- */
  function parseHash() {
    const raw = location.hash.replace(/^#\/?/, "");
    const parts = raw.split("/").filter(Boolean);
    if (!parts.length) return { view: "home" };
    if (parts[0] === "review") return { view: "review" };
    if (parts[0] === "vocab") return { view: "vocab" };
    if (parts[0] === "easy") return { view: "easy" };
    if (parts[0] === "errors") return { view: "errors" };
    if (parts[0] === "mock") return { view: "mock" };
    if (parts[0] === "revision" && parts[1]) return { view: "revision", level: Number(parts[1]) };
    if (parts[0] === "cheatsheet" && parts[1]) return { view: "cheatsheet", id: Number(parts[1]) };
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

  function closeMenu() {
    const sb = $(".sidebar");
    const ov = $(".overlay");
    const btn = $(".menu-btn");
    if (sb) sb.classList.remove("open");
    if (ov) ov.classList.remove("show");
    if (btn) btn.setAttribute("aria-expanded", "false");
  }

  function render() {
    closeMenu();
    stopSpeech();
    stopMockTimer();
    stopRecorder(false);
    const r = parseHash();
    updateSidebar(r);
    const view = $("#view");
    if (r.view === "home") view.innerHTML = renderHome();
    else if (r.view === "module" && byId.has(r.id)) view.innerHTML = renderModule(byId.get(r.id), r.tab);
    else if (r.view === "review") view.innerHTML = renderReview();
    else if (r.view === "vocab") view.innerHTML = renderVocabPage();
    else if (r.view === "easy") view.innerHTML = renderEasyStart();
    else if (r.view === "errors") view.innerHTML = renderErrors();
    else if (r.view === "revision") view.innerHTML = renderRevision(r.level);
    else if (r.view === "mock") view.innerHTML = renderMock();
    else if (r.view === "cheatsheet" && byId.has(r.id)) view.innerHTML = renderCheatsheet(byId.get(r.id));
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
      else if (nav === "easy") active = r.view === "easy";
      else if (nav === "errors") active = r.view === "errors";
      else if (nav === "mock") active = r.view === "mock";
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
          ${done < 15 ? `<a class="btn btn-primary" href="#/easy">🧭 Легкий старт · 10 хв</a>` : ""}
          ${next ? `<a class="btn ${done < 15 ? "" : "btn-primary"}" href="#/m/${next.id}">Продовжити: модуль ${next.id} →</a>` : `<a class="btn btn-primary" href="#/final">Фінальний тест →</a>`}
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
            <h3>Практика і повторення</h3>
            <ul>
              <li><a href="#/easy">Легкий старт</a> — 10 хвилин мʼякого входу: 5 слів і 3 легкі вправи.</li>
              <li><a href="#/errors">Робота над помилками</a> — усі вправи, де ви помилялися, в одному місці. (${Object.values(ATTEMPTS_PERSIST).filter((a) => a.wrong > 0).length} напрацьовано)</li>
              <li>Контрольні повторення: ${[3, 6, 9, 11].map((n) => `<a href="#/revision/${n}">після модуля ${n}</a>`).join(" · ")}</li>
              <li><a href="#/mock">Mock-екзамен B2 First</a> — 33 завдання із таймером на 60 хвилин.</li>
              <li><a href="#/cheatsheet/1">Шпаргалка з граматики</a> — одна сторінка на модуль: <a href="#/cheatsheet/6">напр., модуль 6</a>.</li>
            </ul>
          </div>
          <div class="panel">
            <h3>Щадний режим ${EASY() ? "· увімкнено" : ""}</h3>
            <p class="small muted" style="margin-bottom:8px">Підказки раніше, толерантність до друкарських помилок і менше нових карток за сесію. Вхід має бути легким — складність додасть сам курс.</p>
            <label class="small"><input type="checkbox" id="easyToggle" ${EASY() ? "checked" : ""}> Увімкнути щадний режим</label>
            <div class="small" style="margin-top:10px">Швидкість озвучення:
              <select id="ttsRateSel">
                ${[0.75, 0.92, 1.1].map((r) => `<option value="${r}" ${Math.abs((PREFS.ttsRate || 0.92) - r) < 0.01 ? "selected" : ""}>${r}×</option>`).join("")}
              </select>
            </div>
            <div class="small" style="margin-top:6px">Нових карток за сесію:
              <select id="newLimitSel">
                ${[5, 10, 20].map((n) => `<option value="${n}" ${Number(PREFS.newLimit || 10) === n ? "selected" : ""}>${n}</option>`).join("")}
              </select>
            </div>
          </div>
          <div class="panel">
            <h3>Anki-колода</h3>
            <p class="small muted" style="margin-bottom:8px">242 нотатки (484 двосторонні картки EN↔UA) для інтервального повторення в Anki на компʼютері або телефоні.</p>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <a class="btn btn-sm" href="anki/b2-vocabulary.apkg" download>Завантажити .apkg</a>
              <a class="btn btn-sm btn-ghost" href="anki/b2-vocabulary.tsv" download>TSV</a>
            </div>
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
    const order = ["vocab", "grammar", "reading", "listening", "use", "writing", "speaking", "test"];
    const nextTab = order.find((k) => { const s = sectionStat(m, k); return s.done < s.total; }) || "test";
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
        <a class="btn btn-primary btn-sm" href="#/m/${m.id}/${nextTab}">${done ? "Продовжити →" : "Почати модуль →"}</a>
        <a class="btn btn-sm" href="#/cheatsheet/${m.id}">Шпаргалка модуля</a>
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
          <button class="speak-btn" data-act="speak" data-text="${attr(v.en)}" title="Озвучити слово" aria-label="Озвучити ${attr(v.en)}">▶</button>
        </td>
        <td class="ua">${esc(v.ua)}</td>
        <td class="ex">${esc(v.ex)}
          <button class="speak-btn" data-act="speak" data-text="${attr(v.ex)}" title="Озвучити приклад" aria-label="Озвучити приклад">▶</button>
        </td>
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
      <p class="section-sub">${esc(m.vocabIntro || "Слова та вирази модуля. Натисніть ▶, щоб почути вимову слова або прикладу.")}</p>
      <div class="vocab-tools">
        <input type="search" placeholder="Пошук по всіх словах, колокаціях і фразових дієсловах…" data-act="filter" data-target="mod-vocab">
        <a class="btn btn-sm" href="#/review" data-act="srs-mod-jump" data-mod="${m.id}">Повторити модуль →</a>
      </div>
      <div id="mod-vocab">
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
      </div>
      <div class="empty" data-empty-for="mod-vocab" style="display:none">Нічого не знайдено.</div>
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
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">
          <div><h2>${esc(r.title)}</h2><p class="lead">${esc(r.lead)}</p></div>
          <div style="display:flex;gap:6px">
            <button class="btn btn-sm" data-act="tts-speak" data-text="${attr(r.paragraphs.join(" "))}">▶ Прослухати текст</button>
            <button class="btn btn-sm btn-ghost" data-act="tts-stop">■</button>
          </div>
        </div>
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
  let LISTEN_RATE = PREFS.ttsRate || 0.92;
  let LISTEN_SCRIPT = [];
  function renderListeningTab(m) {
    const l = m.listening;
    LISTEN_SCRIPT = l.script.slice();
    const rates = [0.75, 0.92, 1.25].map((r) =>
      `<button class="btn btn-sm ${Math.abs(LISTEN_RATE - r) < 0.01 ? "btn-primary" : ""}" data-act="listen-rate" data-rate="${r}">▶ ${r}×</button>`).join(" ");
    const paragraphs = l.script.map((p, i) => {
      const { who, body } = stripSpeaker(p);
      return `<div class="listen-para" data-listen-para="${i}"><button class="speak-btn" data-act="tts-speak" data-text="${attr(body)}" title="Прослухати цей фрагмент">▶</button> ${who ? `<b>${esc(who)}:</b> ` : ""}<span>${esc(body)}</span></div>`;
    }).join("");
    const dictation = l.script.map((p, i) => {
      const { body } = stripSpeaker(p);
      return `<div class="q" data-dict="${i}">
        <span class="qn">${i + 1}.</span>
        <button class="speak-btn" data-act="tts-speak" data-text="${attr(body)}" title="Прослухати">▶</button>
        <input class="blank dictation-input" data-dict-input="${i}" autocomplete="off" spellcheck="false" aria-label="Диктовка, речення ${i + 1}" style="min-width:280px">
        <button class="btn btn-sm" data-act="dictation-check" data-i="${i}">Перевірити</button>
        <span class="feedback" data-dict-fb="${i}"></span>
        <div class="small muted" data-dict-reveal="${i}" style="display:none"></div>
      </div>`;
    }).join("");
    return `
      <h2 class="section-title"><span class="no">04</span> Listening</h2>
      <p class="section-sub">${esc(l.context || "Прослухайте аудіо двічі та дайте відповіді.")}</p>
      <div class="audio-bar">
        <button class="btn btn-primary btn-sm" data-act="tts-play-script">▶ Прослухати все</button>
        <button class="btn btn-sm" data-act="tts-pause" disabled>❚❚ Пауза</button>
        <button class="btn btn-sm" data-act="tts-stop">■ Стоп</button>
        <span class="status">Швидкість: ${rates}</span>
      </div>
      <p class="hint">Імена спікерів автоматично прибрано з озвучення. Застрягли на фрагменті? Натисніть ▶ біля абзацу в скрипті чи диктовці.</p>
      <div class="ex-block">
        <h3>Questions</h3>
        <div class="q-list">${l.questions.map((q, i) => mcqHTML(q, `${m.id}.listening.${i + 1}`, i + 1, m.id)).join("")}</div>
      </div>
      <div class="ex-block">
        <h3>Диктовка (за бажанням)</h3>
        <p class="hint">Прослухайте речення й надрукуйте його. Потім перевірте себе.</p>
        ${dictation}
      </div>
      <details class="ex-block">
        <summary style="cursor:pointer;font-weight:600">Показати скрипт (після відповідей)</summary>
        <div class="script" style="margin-top:12px">${paragraphs}</div>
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
  function writingDraft(mid) {
    const d = (DRAFTS[`${mid}.writing`] || {});
    return { text: d.text || "", checklist: Array.isArray(d.checklist) ? d.checklist : [] };
  }
  function saveWritingDraft(mid, text, checklist) {
    DRAFTS[`${mid}.writing`] = { text, checklist: checklist || [], updated: Date.now() };
    saveDrafts();
  }
  function countWords(text) { return String(text || "").trim().split(/\s+/).filter(Boolean).length; }
  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  const IRREGULAR_STEMS = {
    make: "(?:mak[a-z]*|made)", take: "(?:tak[a-z]*|took)", give: "(?:giv[a-z]*|gave)",
    get: "(?:get[a-z]*|got[a-z]*)", break: "(?:break[a-z]*|brok[a-z]*)", strike: "(?:strik[a-z]*|struck)",
    keep: "(?:keep[a-z]*|kept)", go: "(?:go[a-z]*|went|gone)", fall: "(?:fall[a-z]*|fell)",
    pay: "(?:pay[a-z]*|paid)", grow: "(?:grow[a-z]*|grew)", come: "(?:com[a-z]*|came)",
    have: "(?:hav[a-z]*|has|had)", meet: "(?:meet[a-z]*|met)", catch: "(?:catch[a-z]*|caught)",
    throw: "(?:throw[a-z]*|threw)", see: "(?:see[a-z]*|saw)", burn: "(?:burn[a-z]*|burnt)",
  };
  function moduleVocabUsedList(m, text) {
    const clean = String(text || "").toLowerCase();
    if (!clean.trim()) return [];
    const items = [...m.vocab, ...m.collocations, ...m.phrasal];
    return items.filter((v) => {
      const phrase = v.en.toLowerCase().replace(/\s*\/\s*.*$/, "").trim();
      const words = phrase.split(/\s+/);
      if (words.length === 1) {
        const stem = phrase.length >= 6 ? phrase.replace(/(e|ed|ing|s)$/, "") : phrase;
        return new RegExp(`\\b${escapeRe(stem)}[a-z'-]*\\b`, "i").test(clean);
      }
      const pattern = words.map((w) => {
        if (IRREGULAR_STEMS[w]) return `\\b${IRREGULAR_STEMS[w]}\\b`;
        if (w.length <= 3) return `\\b${escapeRe(w)}\\b`;
        const stem = w.length >= 5 ? w.replace(/(e|ed|ing|s)$/, "") : w;
        return `\\b${escapeRe(stem)}[a-z'-]*\\b`;
      }).join("\\s+(?:[a-z'-]+\\s+){0,2}");
      return new RegExp(pattern, "i").test(clean);
    }).map((v) => v.en);
  }
  function moduleVocabUsed(m, text) { return moduleVocabUsedList(m, text).length; }
  function renderWritingTab(m) {
    const w = m.writing;
    const done = (PROGRESS[m.id] || {})[`${m.id}.writing.done`];
    const draft = writingDraft(m.id);
    const words = countWords(draft.text);
    const usedList = moduleVocabUsedList(m, draft.text);
    const range = (String(w.words || "").match(/(\d+)\s*[–-]\s*(\d+)/) || []).slice(1).map(Number);
    const target = range.length === 2 ? range : [120, 180];
    return `
      <h2 class="section-title"><span class="no">06</span> Writing</h2>
      <h3 style="font-size:21px">${esc(w.title)}</h3>
      <div class="task-box">
        <span class="tag warm">Завдання</span>
        <p>${esc(w.task)}</p>
        ${w.bullets && w.bullets.length ? `<ul class="small" style="margin:0;padding-left:18px">${w.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : ""}
        <p class="small muted" style="margin-top:8px">${w.words ? esc(w.words) : "120–180 слів"}</p>
      </div>
      <div class="ex-block">
        <h3>Ваш текст</h3>
        <p class="hint">Пишіть просто тут — чернетка зберігається автоматично. Спочатку текст, потім краса: помилки розберемо за чеклістом.</p>
        <textarea id="writingText" data-mod="${m.id}" rows="14" placeholder="Dear …" spellcheck="true">${esc(draft.text)}</textarea>
        <div class="small muted" style="margin-top:8px">
          <span data-writing-words>${words}</span> слів · ціль ${target[0]}–${target[1]} ·
          слів/виразів модуля вжито: <span data-writing-vocab>${usedList.length}</span> ·
          <span data-writing-saved>${draft.text ? "збережено" : "ще не збережено"}</span>
        </div>
        <div class="vocab-chips" data-writing-chips>${usedList.map((u) => `<span class="vocab-chip">✓ ${esc(u)}</span>`).join("")}</div>
      </div>
      <details class="model-details">
        <summary>Показати Model answer (порівняйте після свого тексту)</summary>
        <div class="model">
          <div class="mh">Model answer</div>
          ${w.model.split("\n\n").map((p) => `<p>${esc(p)}</p>`).join("")}
        </div>
      </details>
      <div class="two-col" style="margin-top:18px">
        <div class="panel">
          <h3>Чекліст перед здачею</h3>
          <ul class="checklist writing-checklist">${w.checklist.map((c, i) => `<li><label><input type="checkbox" data-writing-check="${i}" ${draft.checklist[i] ? "checked" : ""}> ${esc(c)}</label></li>`).join("")}</ul>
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
  const REC = { stream: null, recorder: null, chunks: [], startedAt: 0, timer: null, url: null, recognition: null };
  function stopRecorder(announce) {
    if (REC.timer) { clearInterval(REC.timer); REC.timer = null; }
    if (REC.recognition) { try { REC.recognition.stop(); } catch (e) {} REC.recognition = null; }
    if (REC.recorder && REC.recorder.state !== "inactive") { try { REC.recorder.stop(); } catch (e) {} }
    if (REC.stream) { REC.stream.getTracks().forEach((t) => t.stop()); REC.stream = null; }
    REC.recorder = null;
    const timerEl = $("#recTimer");
    if (announce && timerEl) timerEl.textContent = "0:00";
  }
  function recElapsed() {
    const s = Math.floor((Date.now() - REC.startedAt) / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }
  async function startRecorder() {
    const btn = $("[data-act='rec-start']");
    if (!navigator.mediaDevices || !window.MediaRecorder) {
      toast("Запис недоступний у цьому браузері — скористайтеся диктофоном телефону.");
      return;
    }
    try {
      REC.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      toast("Немає доступу до мікрофона. Дозвольте його в адресному рядку або запишіть на телефон.");
      return;
    }
    REC.chunks = [];
    REC.recorder = new MediaRecorder(REC.stream);
    REC.recorder.ondataavailable = (e) => { if (e.data.size) REC.chunks.push(e.data); };
    REC.recorder.onstop = () => {
      const blob = new Blob(REC.chunks, { type: REC.recorder.mimeType || "audio/webm" });
      if (REC.url) URL.revokeObjectURL(REC.url);
      REC.url = URL.createObjectURL(blob);
      const audio = $("#recAudio");
      if (audio) { audio.src = REC.url; audio.hidden = false; }
      const del = $("[data-act='rec-delete']");
      if (del) del.hidden = false;
    };
    REC.recorder.start();
    REC.startedAt = Date.now();
    if (btn) btn.disabled = true;
    const stop = $("[data-act='rec-stop']"); if (stop) stop.disabled = false;
    REC.timer = setInterval(() => { const t = $("#recTimer"); if (t) t.textContent = recElapsed(); }, 500);
    toast("Запис іде. Говоріть — таймер показує час.");
  }
  function stopRecorderButton() {
    stopRecorder(true);
    const start = $("[data-act='rec-start']"); if (start) start.disabled = false;
    const stop = $("[data-act='rec-stop']"); if (stop) stop.disabled = true;
  }
  function speechSupported() { return "SpeechRecognition" in window || "webkitSpeechRecognition" in window; }
  function updateSpeechBtn(active) {
    const btn = $("[data-act='speech-listen']");
    if (!btn) return;
    btn.textContent = active ? "■ Зупинити диктування" : "▶ Диктувати англійською";
    btn.classList.toggle("btn-primary", active);
  }
  function startListening() {
    if (REC.recognition) {
      try { REC.recognition.stop(); } catch (e) {}
      REC.recognition = null;
      updateSpeechBtn(false);
      toast("Диктування зупинено.");
      return;
    }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { toast("Розпізнавання мовлення недоступне в цьому браузері (Chrome — найкращий варіант)."); return; }
    const rec = new SR();
    rec.lang = "en-GB";
    rec.interimResults = false;
    rec.continuous = true;
    rec.onresult = (e) => {
      let text = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) text += e.results[i][0].transcript + " ";
      }
      const area = $("#speechTranscript");
      if (area && text.trim()) {
        area.value = (area.value + " " + text).trim();
        area.dispatchEvent(new Event("input", { bubbles: true }));
      }
    };
    rec.onerror = () => { REC.recognition = null; updateSpeechBtn(false); toast("Розпізнавання зупинилося — спробуйте ще раз."); };
    rec.onend = () => { REC.recognition = null; updateSpeechBtn(false); };
    REC.recognition = rec;
    try { rec.start(); updateSpeechBtn(true); toast("Слухаю англійською… натисніть ще раз, щоб зупинити."); }
    catch (e) { REC.recognition = null; updateSpeechBtn(false); toast("Не вдалося запустити розпізнавання."); }
  }
  function countSpeechPhrases(m, text) {
    const lower = ` ${String(text || "").toLowerCase()} `;
    const phrases = [...(m.speaking.phrases || []), ...((m.speaking.part2 && m.speaking.part2.points) || [])];
    const found = phrases.filter((p) => lower.includes(String(p).toLowerCase().replace(/\.{3}.*$/, "").trim()));
    const vocabUsed = moduleVocabUsed(m, text);
    const el = $("[data-speech-result]");
    if (el) el.innerHTML = `Фраз-цілей вжито: <b>${found.length}</b>${found.length ? " — " + found.slice(0, 4).map(esc).join("; ") : ""}. Нових слів модуля: <b>${vocabUsed}</b>.`;
  }

  function renderSpeakingTab(m) {
    const s = m.speaking;
    const done = (PROGRESS[m.id] || {})[`${m.id}.speaking.done`];
    const draft = (DRAFTS[`${m.id}.speaking`] || {});
    return `
      <h2 class="section-title"><span class="no">07</span> Speaking</h2>
      <p class="section-sub">Записуйте себе прямо тут: 1–2 хвилини на завдання. Потім слухайте й позначайте, що покращити. Або запишіть на телефон — як зручніше.</p>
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
      <div class="ex-block">
        <h3>Рекордер</h3>
        <div class="audio-bar" style="margin:0">
          <button class="btn btn-primary btn-sm" data-act="rec-start">● Почати запис</button>
          <button class="btn btn-sm" data-act="rec-stop" disabled>■ Зупинити</button>
          <span class="status" id="recTimer">0:00</span>
          <button class="btn btn-sm btn-ghost" data-act="rec-delete" hidden>Видалити запис</button>
        </div>
        <audio id="recAudio" controls hidden style="margin-top:10px;width:100%"></audio>
        <p class="hint">Запис живе лише в цій сесії й не надсилається нікуди — послухали, видалили, пішли далі.</p>
        <div style="margin-top:12px">
          <label class="small" for="speechTranscript">Транскрипт ${speechSupported() ? "(можна автоматично)" : "(вручну)"}</label>
          <textarea id="speechTranscript" data-mod="${m.id}" rows="5" placeholder="What I said: …">${esc(draft.text || "")}</textarea>
          <div class="check-row" style="margin-top:8px">
            ${speechSupported() ? `<button class="btn btn-sm" data-act="speech-listen">▶ Диктувати англійською</button>` : ""}
            <button class="btn btn-sm" data-act="speech-count" data-mod="${m.id}">Порахувати фрази й слова модуля</button>
          </div>
          <div class="small muted" data-speech-result></div>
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
  let srsFilterMod = "all";
  let srsDir = "en-ua";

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

  function filteredDeck() {
    return srsFilterMod === "all" ? DECK : DECK.filter((c) => c.module === Number(srsFilterMod));
  }
  function dueCards() {
    const now = Date.now();
    return filteredDeck().filter((c) => {
      const s = SRS[c.key];
      return s && (!s.due || s.due <= now);
    });
  }
  function newCards() {
    return filteredDeck().filter((c) => !SRS[c.key]);
  }
  function newLimit() {
    const n = Number(PREFS.newLimit);
    return Number.isFinite(n) && n >= 0 ? n : 10;
  }

  function startSession(limit, mode) {
    const cap = limit || 20;
    const queue = [];
    dueCards().forEach((c) => { if (queue.length < cap) queue.push(c.key); });
    let addedNew = 0;
    const freshCap = srsFilterMod === "all" ? newLimit() : Math.max(newLimit(), 22);
    newCards().forEach((c) => {
      if (queue.length < cap && addedNew < freshCap) { queue.push(c.key); addedNew += 1; }
    });
    session = { queue, index: 0, revealed: false, reviewed: 0, again: 0, mode: mode || "flash", dir: srsDir, typeWrong: 0 };
    render();
  }
  function acceptedUa(back) {
    const variants = [back];
    String(back).split(/[,;]/).forEach((part) => {
      variants.push(part.replace(/\([^)]*\)/g, "").trim());
      const inner = part.match(/\(([^)]*)\)/);
      if (inner) variants.push(inner[1].trim());
    });
    return variants.map((v) => norm(v)).filter(Boolean);
  }

  function renderReview() {
    const pool = filteredDeck();
    const due = dueCards();
    const fresh = newCards();
    if (!session) {
      const known = pool.filter((c) => (SRS[c.key] || {}).box >= 4).length;
      const freshCap = srsFilterMod === "all" ? newLimit() : Math.max(newLimit(), 22);
      const todayCount = Math.min(due.length + Math.min(fresh.length, freshCap), 20);
      return `
        <div class="review-wrap">
          <h1>Повторення лексики</h1>
          <p class="lead">Інтервальне повторення за системою Лейтнера: 1 → 3 → 7 → 14 → 30 днів. Нові картки додаються поступово — не більше ${newLimit()} за сесію, щоб вхід був легким.</p>
          <div class="srs-controls">
            <label class="small">Модуль:
              <select id="srsModSel">
                <option value="all" ${srsFilterMod === "all" ? "selected" : ""}>Усі модулі (${DECK.length})</option>
                ${MODULES.map((m) => `<option value="${m.id}" ${String(srsFilterMod) === String(m.id) ? "selected" : ""}>Модуль ${m.id}: ${esc(m.title)}</option>`).join("")}
              </select>
            </label>
            <label class="small">Напрямок:
              <select id="srsDirSel">
                <option value="en-ua" ${srsDir === "en-ua" ? "selected" : ""}>EN → UA</option>
                <option value="ua-en" ${srsDir === "ua-en" ? "selected" : ""}>UA → EN</option>
              </select>
            </label>
          </div>
          <div class="stat-grid" style="grid-template-columns:repeat(3,1fr)">
            <div class="stat"><b>${pool.length}</b><span>карток у вибірці</span></div>
            <div class="stat"><b>${due.length}</b><span>прострочено повторити</span></div>
            <div class="stat"><b>${known}</b><span>засвоєно</span></div>
          </div>
          <div class="panel" style="text-align:center;padding:36px">
            <p style="margin-bottom:16px">${todayCount ? `Доступно до ${todayCount} карток (повторення + нові слова поступово).` : "На сьогодні все повторено. Оберіть інший модуль або поверніться завтра."}</p>
            ${todayCount ? `<div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><button class="btn btn-primary" data-act="srs-start" data-limit="20" data-mode="flash">Картки · до 20 →</button><button class="btn" data-act="srs-start" data-limit="20" data-mode="type">Ввести відповідь →</button></div>` : `<a class="btn" href="#/m/1">Повернутися до модулів</a>`}
            <p class="small muted" style="margin-top:12px">Клавіші: <b>Пробіл</b> — показати відповідь, <b>1</b> «ще раз», <b>2</b> «добре», <b>3</b> «легко».</p>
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
          <div class="check-row" style="justify-content:center"><button class="btn btn-primary" data-act="srs-home">До повторень</button><a class="btn" href="#/">На головну</a></div>
        </div></div>`;
    }

    const isReverse = session.dir === "ua-en";
    const promptText = isReverse ? card.back : card.front;
    const answerText = isReverse ? card.front : card.back;
    return `
      <div class="review-wrap">
        <div class="review-meta">Картка ${session.index + 1} із ${session.queue.length} · Модуль ${card.module}: ${esc(card.title)} · ${isReverse ? "UA → EN" : "EN → UA"}${session.mode === "type" ? " · введення" : ""}</div>
        <div class="flashcard">
          <div class="fc-module">Module ${card.module}</div>
          <div class="fc-front">${esc(promptText)}</div>
          ${!isReverse || session.revealed ? `<button class="speak-btn" style="margin-top:12px" data-act="speak" data-text="${attr(card.front)}" title="Озвучити слово">▶</button>` : ""}
          ${session.revealed ? `
            <div class="fc-back">${esc(answerText)}</div>
            <div class="fc-ex">${esc(card.ex)} <button class="speak-btn" data-act="speak" data-text="${attr(card.ex)}" title="Озвучити приклад">▶</button></div>` : `<div class="fc-hint">${session.mode === "type" ? (isReverse ? "Напишіть англійський відповідник і натисніть «Перевірити» (або Enter)." : "Напишіть переклад українською й натисніть «Перевірити» (або Enter).") : "Згадайте відповідь, потім натисніть «Показати»."}</div>`}
          ${session.mode === "type" && !session.revealed ? `<div style="margin-top:14px"><input id="srsType" class="blank" autocomplete="off" placeholder="${isReverse ? "English…" : "Переклад…"}" aria-label="Ваша відповідь"> <button class="btn btn-sm btn-primary" data-act="srs-typecheck">Перевірити</button> <span class="feedback" data-srs-fb></span></div>` : ""}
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

  function checkSrsType() {
    if (!session) return;
    const card = DECK.find((c) => c.key === session.queue[session.index]);
    const input = $("#srsType");
    const fb = $("[data-srs-fb]");
    if (!card || !input || !input.value.trim()) return;
    const accepted = session.dir === "ua-en" ? [card.front] : acceptedUa(card.back);
    if (answersMatch(input.value, accepted)) {
      session.revealed = true;
      session.typeWrong = 0;
      render();
    } else {
      session.typeWrong = (session.typeWrong || 0) + 1;
      recordAttempt(`srs.${card.key}`, false);
      if (session.typeWrong >= 2) { session.revealed = true; session.typeWrong = 0; render(); return; }
      if (fb) { fb.textContent = "✕ Не зовсім. Ще спроба — або «Показати відповідь»."; fb.className = "feedback bad"; }
      input.classList.add("bad");
    }
  }

  function rateCard(rate) {
    const key = session.queue[session.index];
    recordAttempt(`srs.${key}`, rate !== "again");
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
    session.typeWrong = 0;
    render();
  }

  /* ---------------- final / diagnostic test ---------------- */
  function renderTestPage(test, kind) {
    const isFinal = kind === "final";
    const lastScore = (PROGRESS[kind] || {})[`${kind}.score`];
    const finalDraft = isFinal ? (DRAFTS["final.writing"] || {}).text || "" : "";
    return `
      <div class="module-head">
        <div class="module-num">${isFinal ? "★" : "?"}</div>
        <div><h1>${esc(test.title)}</h1><div class="ua">${esc(test.titleUa || "")}</div></div>
      </div>
      <p class="lead">${esc(test.intro)}</p>
      ${!isFinal ? `<div class="panel" style="margin-top:14px"><h3>Це не іспит</h3><p class="small">Відповідайте чесно й без словника — результат покаже лише стартову точку. Можна й пропустити: <a href="#/easy">легкий старт на 10 хвилин</a> або одразу <a href="#/m/1">модуль 1</a>. Помилки тут нічого не коштують.</p></div>` : ""}
      ${lastScore != null ? `<p class="small muted">Кращий результат: <b>${esc(lastScore)}</b> / ${test.questions.length}</p>` : ""}
      ${isFinal && test.parts ? test.parts.map((p) => `
        <div class="panel" style="margin-top:14px"><h3>${esc(p.title)}</h3><p class="small" style="margin:0">${esc(p.desc)}</p></div>`).join("") : ""}
      <div class="card pad" style="margin-top:18px" data-test-wrap="${kind}">
        ${test.questions.map((q, i) => `
          <div class="final-q" data-test-q="${i}" data-answer="${q.answer}">
            <div class="q"><span class="qn">${i + 1}.</span> ${esc(q.text)}</div>
            <div class="opts">${q.options.map((o, j) => `<label><input type="radio" name="${kind}-q${i}" value="${j}"><span>${letter(j)}) ${esc(o)}</span></label>`).join("")}</div>
            ${q.why ? `<div class="final-why" data-test-why="${i}">${esc(q.why)}</div>` : ""}
          </div>`).join("")}
        <div class="check-row"><button class="btn btn-primary" data-act="test-submit" data-kind="${kind}">Перевірити результат</button><button class="btn btn-ghost" data-act="test-reset" data-kind="${kind}">Очистити</button></div>
        <div class="test-score" data-test-result="${kind}"></div>
      </div>
      ${test.writing ? `<div class="ex-block" style="margin-top:18px">
        <h3>${esc(test.writing.title)}</h3>
        <p>${esc(test.writing.task)}</p>
        <textarea id="finalWritingText" rows="12" placeholder="Write your essay here…" spellcheck="true">${esc(finalDraft)}</textarea>
        <div class="small muted" style="margin-top:8px"><span data-final-words>${countWords(finalDraft)}</span> слів · ціль ${esc(test.writing.words || "180–220 слів")} · <span data-final-saved>${finalDraft ? "збережено" : "чернетка зберігається автоматично"}</span></div>
      </div>` : ""}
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
      const whyEl = $(`[data-test-why="${i}"]`, q);
      if (whyEl) whyEl.classList.add("show");
      if (chosen && Number(chosen.value) === answer) correct += 1;
      if (chosen) recordAttempt(`${kind}.q${i + 1}`, Number(chosen.value) === answer);
    });
    PROGRESS[kind] = PROGRESS[kind] || {};
    const prev = PROGRESS[kind][`${kind}.score`];
    PROGRESS[kind][`${kind}.score`] = prev != null ? Math.max(Number(prev), correct) : correct;
    PROGRESS[kind][`${kind}.total`] = qs.length;
    saveProgress();
    const band = (kind === "final" ? FINAL.bands : DIAG.bands || []).find((b) => correct >= b.min && correct <= b.max);
    const result = $(`[data-test-result="${kind}"]`);
    result.innerHTML = `Результат: <b>${correct} / ${qs.length}</b>${band ? ` — ${esc(band.label)}` : ""}`;
    result.classList.add("show");
    result.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  /* ---------------- standalone search & backup ---------------- */
  function openCourseSearch() {
    const modal = $("#courseSearchModal");
    if (!modal) return;
    modal.hidden = false;
    const input = $("#courseSearchInput");
    if (input) { input.value = ""; input.focus(); }
    renderCourseSearch("");
  }
  function closeCourseSearch() {
    const modal = $("#courseSearchModal");
    if (modal) modal.hidden = true;
  }
  function renderCourseSearch(query) {
    const box = $("#courseSearchResults");
    if (!box) return;
    const q = String(query || "").trim().toLowerCase();
    if (q.length < 2) {
      box.innerHTML = `<div class="small muted" style="padding:10px 12px">Введіть щонайменше 2 символи: слово, правило граматики або тему модуля.</div>`;
      return;
    }
    const hits = [];
    for (const entry of SEARCH_INDEX) {
      const hay = `${entry.title || ""} ${entry.label || ""} ${entry.text || ""}`.toLowerCase();
      if (hay.includes(q)) hits.push(entry);
      if (hits.length >= 25) break;
    }
    if (!hits.length) {
      box.innerHTML = `<div class="small muted" style="padding:10px 12px">Нічого не знайдено.</div>`;
      return;
    }
    box.innerHTML = hits.map((h) => `
      <button type="button" class="search-hit" data-act="search-go" data-hash="${attr(h.hash || "#/")}">
        <b>${esc(h.title)}</b>
        <span class="meta">${esc(h.label)}</span>
        <span class="small muted">${esc(String(h.text || "").slice(0, 140))}</span>
      </button>`).join("");
  }
  function exportStandaloneBackup() {
    const payload = {
      app: { name: "B2 English Course", version: COURSE.version },
      exportedAt: new Date().toISOString(),
      course: {
        progress: PROGRESS,
        srs: SRS,
        attempts: ATTEMPTS_PERSIST,
        drafts: DRAFTS,
        theme: document.documentElement.dataset.theme || "light",
      },
      prefs: PREFS,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `b2-progress-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast("Бекап прогресу збережено");
  }
  async function importStandaloneBackup(file) {
    if (!file) return;
    if (!confirm("Імпортувати бекап прогресу? Поточні дані в цьому браузері буде замінено.")) return;
    try {
      const data = JSON.parse(await file.text());
      const src = (data && typeof data.course === "object" && data.course) ? data.course : data;
      if (!src || (typeof src.progress !== "object" && typeof src.srs !== "object")) {
        throw new Error("Невірний формат файлу бекапу.");
      }
      PROGRESS = src.progress && typeof src.progress === "object" ? src.progress : {};
      SRS = src.srs && typeof src.srs === "object" ? src.srs : {};
      ATTEMPTS_PERSIST = src.attempts && typeof src.attempts === "object" ? src.attempts : {};
      DRAFTS = src.drafts && typeof src.drafts === "object" ? src.drafts : {};
      if (data.prefs && typeof data.prefs === "object") PREFS = Object.assign({}, PREFS, data.prefs);
      if (src.theme === "dark" || src.theme === "light") {
        document.documentElement.dataset.theme = src.theme;
        store.set("b2.theme", src.theme);
      }
      document.body.classList.toggle("font-large", PREFS.fontScale === "large");
      store.set("b2.progress", PROGRESS);
      store.set("b2.srs", SRS);
      store.set("b2.attempts", ATTEMPTS_PERSIST);
      store.set("b2.drafts", DRAFTS);
      store.set("b2.prefs", PREFS);
      syncSave(true);
      session = null;
      render();
      updateOverall();
      toast("Прогрес успішно відновлено");
    } catch (err) {
      toast(err.message || "Не вдалося прочитати файл бекапу");
    }
  }

  /* ---------------- event wiring ---------------- */
  function wireScreen() {
    if ($("[data-mock-clock]")) startMockTimer();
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
    // restore completed written exercises (gap-fill, transform, word formation, key word)
    $$("[data-key]").forEach((w) => {
      const key = w.dataset.key;
      const mod = w.dataset.mod;
      if (!(PROGRESS[mod] || {})[key]) return;
      const input = $("[data-input]", w);
      const ans = (ANSWERS.get(key) || [])[0];
      if (input && !input.value && ans) input.value = ans;
      if (input) { input.classList.remove("bad"); input.classList.add("ok"); }
      const fb = $(`[data-fb="${key}"]`, w);
      if (fb) { fb.textContent = "✓ Правильно"; fb.className = "feedback ok"; }
    });
  }

  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (!el) return;
    const act = el.dataset.act;

    if (act === "speak") { speak(el.dataset.text, 0.9); }
    else if (act === "tts-play") { speak(el.dataset.text, LISTEN_RATE); }
    else if (act === "tts-play-script") { speakScript(LISTEN_SCRIPT, LISTEN_RATE); }
    else if (act === "tts-pause") { togglePauseSpeech(); }
    else if (act === "tts-speak") { speak(el.dataset.text, LISTEN_RATE); }
    else if (act === "listen-rate") {
      LISTEN_RATE = Number(el.dataset.rate) || 0.92;
      PREFS.ttsRate = LISTEN_RATE; savePrefs();
      $$("[data-act='listen-rate']").forEach((b) => b.classList.toggle("btn-primary", Math.abs(Number(b.dataset.rate) - LISTEN_RATE) < 0.01));
      toast(`Швидкість озвучення: ${LISTEN_RATE}×`);
    }
    else if (act === "dictation-check") { checkDictation(Number(el.dataset.i)); }
    else if (act === "rec-start") { startRecorder(); }
    else if (act === "rec-stop") { stopRecorderButton(); }
    else if (act === "rec-delete") {
      stopRecorderButton();
      const a = $("#recAudio"); if (a) { a.hidden = true; a.removeAttribute("src"); }
      el.hidden = true;
      if (REC.url) { URL.revokeObjectURL(REC.url); REC.url = null; }
      toast("Запис видалено");
    }
    else if (act === "speech-listen") { startListening(); }
    else if (act === "speech-count") { const m = byId.get(Number(el.dataset.mod)); if (m) countSpeechPhrases(m, $("#speechTranscript")?.value || ""); }
    else if (act === "easy-reveal") {
      const s = $(`[data-easy-ua="${el.dataset.i}"]`);
      if (s) s.style.display = "";
      el.disabled = true;
    }
    else if (act === "easy-rate") {
      rateEasyCard(el.dataset.key, el.dataset.rate);
      el.closest(".q").querySelectorAll("[data-act='easy-rate']").forEach((b) => { b.disabled = true; });
      toast(el.dataset.rate === "again" ? "Добре, слово повернеться у повторення завтра." : "Чудово, слово в повторенні.");
    }
    else if (act === "mock-finish") { finishMock(false); }
    else if (act === "mock-reset") {
      if (confirm("Почати mock-екзамен заново? Поточні відповіді цієї спроби буде очищено.")) {
        delete PROGRESS.mock;
        try { localStorage.removeItem("b2.mockDeadline"); } catch (e) {}
        saveProgress();
        render();
      }
    }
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
    else if (act === "srs-mod-jump") { srsFilterMod = String(el.dataset.mod || "all"); session = null; }
    else if (act === "srs-home") { session = null; render(); }
    else if (act === "srs-start") { startSession(Number(el.dataset.limit) || 20, el.dataset.mode || "flash"); }
    else if (act === "srs-typecheck") { checkSrsType(); }
    else if (act === "srs-reveal") { session.revealed = true; render(); }
    else if (act === "srs-skip") { session.index += 1; session.revealed = false; session.typeWrong = 0; render(); }
    else if (act === "srs-rate") { rateCard(el.dataset.rate); }
    else if (act === "test-submit") { submitTest(el.dataset.kind); }
    else if (act === "test-reset") {
      const wrap = $(`[data-test-wrap="${el.dataset.kind}"]`);
      $$("input", wrap).forEach((i) => { i.checked = false; });
      $$("label", wrap).forEach((l) => { l.style.background = ""; });
      $$("[data-test-why]", wrap).forEach((w) => w.classList.remove("show"));
      $(`[data-test-result="${el.dataset.kind}"]`).classList.remove("show");
    }
    else if (act === "theme") {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      store.set("b2.theme", next);
      syncSave();
    }
    else if (act === "font-toggle") {
      PREFS.fontScale = PREFS.fontScale === "large" ? "normal" : "large";
      document.body.classList.toggle("font-large", PREFS.fontScale === "large");
      savePrefs();
      toast(PREFS.fontScale === "large" ? "Великий шрифт увімкнено" : "Звичайний шрифт");
    }
    else if (act === "export-backup") { exportStandaloneBackup(); }
    else if (act === "import-backup") { const inp = $("#standaloneBackupInput"); if (inp) inp.click(); }
    else if (act === "open-search") { openCourseSearch(); }
    else if (act === "search-go") { closeCourseSearch(); go(el.dataset.hash || "#/"); }
    else if (act === "menu") {
      const open = $(".sidebar").classList.toggle("open");
      $(".overlay").classList.toggle("show", open);
      const btn = $(".menu-btn");
      if (btn) btn.setAttribute("aria-expanded", String(open));
    }
    else if (act === "reset-progress") {
      if (confirm("Скинути весь прогрес і повторення? Це незворотно.")) {
        store.del("b2.progress"); store.del("b2.srs"); store.del("b2.attempts"); store.del("b2.drafts");
        PROGRESS = {}; SRS = {}; ATTEMPTS_PERSIST = {}; DRAFTS = {}; session = null;
        syncSave(true);
        render(); updateOverall(); toast("Прогрес скинуто");
      }
    }
  });

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && !document.body.classList.contains("embed")) {
      e.preventDefault();
      openCourseSearch();
      return;
    }
    if (e.key === "Escape") {
      closeCourseSearch();
      closeMenu();
      return;
    }
    if (e.key === "Enter" && e.target.matches("[data-input]")) {
      e.preventDefault();
      checkInput(e.target.closest("[data-key]"));
      return;
    }
    if (e.key === "Enter" && e.target.id === "srsType") {
      e.preventDefault();
      checkSrsType();
      return;
    }
    if (session && !e.target.matches("input, textarea, select")) {
      if (e.code === "Space" && !session.revealed) {
        e.preventDefault();
        session.revealed = true;
        render();
      } else if (session.revealed && ["1", "2", "3"].includes(e.key)) {
        rateCard(e.key === "1" ? "again" : e.key === "2" ? "good" : "easy");
      }
    }
  });

  document.addEventListener("input", (e) => {
    if (e.target.id === "courseSearchInput") {
      renderCourseSearch(e.target.value);
      return;
    }
    if (e.target.matches("[data-input]")) {
      const wrapper = e.target.closest("[data-key]");
      if (!wrapper) return;
      const key = wrapper.dataset.key;
      const fb = $(`[data-fb="${key}"]`, wrapper);
      const accepted = (ANSWERS.get(key) || []).map(norm);
      if (answersMatch(e.target.value, accepted)) {
        // Record a corrected answer immediately, without waiting for Enter.
        checkInput(wrapper);
      } else {
        e.target.classList.remove("ok", "bad");
        if (fb && fb.textContent) { fb.textContent = ""; fb.className = "feedback"; }
      }
      return;
    }
    if (e.target.id === "writingText") {
      const mid = Number(e.target.dataset.mod);
      const mod = byId.get(mid);
      const checks = $$("[data-writing-check]").map((c) => c.checked);
      saveWritingDraft(mid, e.target.value, checks);
      const wEl = $("[data-writing-words]"); if (wEl) wEl.textContent = countWords(e.target.value);
      const usedList = mod ? moduleVocabUsedList(mod, e.target.value) : [];
      const vEl = $("[data-writing-vocab]"); if (vEl) vEl.textContent = usedList.length;
      const chipsEl = $("[data-writing-chips]");
      if (chipsEl) chipsEl.innerHTML = usedList.map((u) => `<span class="vocab-chip">✓ ${esc(u)}</span>`).join("");
      const sEl = $("[data-writing-saved]"); if (sEl) sEl.textContent = "збережено";
      return;
    }
    if (e.target.id === "finalWritingText") {
      DRAFTS["final.writing"] = { text: e.target.value, updated: Date.now() };
      saveDrafts();
      const wEl = $("[data-final-words]"); if (wEl) wEl.textContent = countWords(e.target.value);
      const sEl = $("[data-final-saved]"); if (sEl) sEl.textContent = "збережено";
      return;
    }
    if (e.target.id === "speechTranscript") {
      const mid = Number(e.target.dataset.mod);
      DRAFTS[`${mid}.speaking`] = { text: e.target.value, updated: Date.now() };
      saveDrafts();
      return;
    }
    if (e.target.matches("[data-act='filter']")) {
      const q = norm(e.target.value);
      const target = document.getElementById(e.target.dataset.target);
      if (!target) return;
      let visible = 0;
      $$("tbody tr", target).forEach((tr) => {
        const match = !q || (tr.dataset.search || "").includes(q);
        tr.style.display = match ? "" : "none";
        if (match) visible += 1;
      });
      const empty = $(`[data-empty-for="${e.target.dataset.target}"]`);
      if (empty) empty.style.display = visible ? "none" : "block";
    }
  });

  document.addEventListener("change", (e) => {
    if (e.target.id === "standaloneBackupInput" && e.target.files && e.target.files[0]) {
      importStandaloneBackup(e.target.files[0]);
      e.target.value = "";
    } else if (e.target.id === "srsModSel") {
      srsFilterMod = e.target.value || "all";
      render();
    } else if (e.target.id === "srsDirSel") {
      srsDir = e.target.value === "ua-en" ? "ua-en" : "en-ua";
      render();
    } else if (e.target.id === "easyToggle") {
      PREFS.easy = e.target.checked;
      savePrefs();
      toast(e.target.checked ? "Щадний режим увімкнено: підказки раніше, дрібні помилки пробачаються." : "Щадний режим вимкнено.");
      render();
    } else if (e.target.id === "ttsRateSel") {
      PREFS.ttsRate = Number(e.target.value) || 0.92;
      LISTEN_RATE = PREFS.ttsRate;
      savePrefs();
      toast("Швидкість озвучення збережено");
    } else if (e.target.id === "newLimitSel") {
      PREFS.newLimit = Number(e.target.value) || 10;
      savePrefs();
      toast("Ліміт нових карток збережено");
    } else if (e.target.matches("[data-writing-check]")) {
      const area = $("#writingText");
      if (area) {
        const checks = $$("[data-writing-check]").map((c) => c.checked);
        saveWritingDraft(Number(area.dataset.mod), area.value, checks);
      }
    }
  });

  window.addEventListener("hashchange", () => {
    saveScroll();
    notifyLocation();
    render();
  });

  function checkDictation(i) {
    const wrap = $(`[data-dict="${i}"]`);
    const input = $(`[data-dict-input="${i}"]`);
    const fb = $(`[data-dict-fb="${i}"]`);
    const reveal = $(`[data-dict-reveal="${i}"]`);
    if (!wrap || !input || !fb) return;
    const raw = LISTEN_SCRIPT[i] || "";
    const match = raw.match(/^([A-Z][A-Za-z ]{1,20}):\s*(.*)$/);
    const expected = match ? match[2] : raw;
    if (!input.value.trim()) return;
    if (answersMatch(input.value, [expected])) {
      input.classList.remove("bad"); input.classList.add("ok");
      fb.textContent = "✓ Точно так";
      fb.className = "feedback ok";
      if (reveal) reveal.style.display = "none";
    } else {
      input.classList.remove("ok"); input.classList.add("bad");
      fb.textContent = "✕ Ще не те — послухайте ще раз або подивіться текст.";
      fb.className = "feedback bad";
      if (reveal) { reveal.style.display = "block"; reveal.textContent = `Текст: ${expected}`; }
    }
  }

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
    if (answersMatch(input.value, accepted)) {
      input.classList.remove("bad"); input.classList.add("ok");
      if (fb) { fb.textContent = "✓ Правильно"; fb.className = "feedback ok"; }
      HINTS.delete(key); ATTEMPTS.delete(key);
      const box = $(`[data-reveal="${key}"]`, wrapper);
      if (box) box.style.display = "none";
      recordAttempt(key, true);
      markKey(mod, key);
    } else {
      const tries = (ATTEMPTS.get(key) || 0) + 1;
      ATTEMPTS.set(key, tries);
      recordAttempt(key, false);
      input.classList.remove("ok"); input.classList.add("bad");
      if (fb) {
        fb.textContent = tries >= 3
          ? "✕ Ще не те. Скористайтеся «Підказка» або «Показати відповіді»."
          : "✕ Ще не те — спробуйте ще раз";
        fb.className = "feedback bad";
      }
      if (tries >= (EASY() ? 1 : 2)) showHint(wrapper, key, true);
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
    recordAttempt(key, chosen === meta.answer);
    if (chosen === meta.answer) markKey(mod, key);
    updateBucketScore(mod);
  }

  function updateBucketScore(bucket) {
    const el = $(`[data-bucket-score="${bucket}"]`);
    if (!el) return;
    const keys = String(el.dataset.bucketKeys || "").split(",").filter(Boolean);
    el.innerHTML = `Виконано правильно: <b>${bucketScore(bucket, keys)}</b> із ${keys.length}`;
  }

  function markKey(mod, key) {
    if (!mod) return;
    PROGRESS[mod] = PROGRESS[mod] || {};
    PROGRESS[mod][key] = 1;
    saveProgress();
    updateOverall();
    updateTicks(mod);
    updateBucketScore(mod);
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
    const m = byId.get(Number(mid));
    if (!m) return;
    $$(".tabs .tab").forEach((tabEl) => {
      const match = (tabEl.getAttribute("href") || "").match(/#\/m\/\d+\/([a-z]+)/);
      if (!match) return;
      const st = sectionStat(m, match[1]);
      const complete = st.done >= st.total && st.total > 0;
      let tick = tabEl.querySelector(".tick");
      if (complete && !tick) {
        tick = document.createElement("span");
        tick.className = "tick";
        tick.textContent = "✓";
        tabEl.appendChild(tick);
      } else if (!complete && tick) {
        tick.remove();
      }
    });
  }

  /* ---------------- easy start / errors / revision / mock / cheatsheets ---------------- */
  function primeMaps(m) {
    m.grammar.gapfill.forEach((q, i) => ANSWERS.set(`${m.id}.grammar.gap.${i + 1}`, q.answer));
    m.grammar.transform.forEach((q, i) => ANSWERS.set(`${m.id}.grammar.kw.${i + 1}`, q.answer));
    m.use.wordFormation.forEach((q, i) => ANSWERS.set(`${m.id}.use.wf.${i + 1}`, q.answer));
    m.use.keyWord.forEach((q, i) => ANSWERS.set(`${m.id}.use.kw.${i + 1}`, q.answer));
  }
  function parseExerciseKey(key) {
    const parts = String(key).split(".");
    if (parts[0] === "diagnostic" && /^q\d+$/.test(parts[1] || "")) {
      const n = Number(parts[1].slice(1));
      const q = DIAG.questions[n - 1];
      return q ? { m: { id: "diagnostic" }, tab: "", link: "#/diagnostic", label: "Діагностичний тест", q } : null;
    }
    if (parts[0] === "final" && /^q\d+$/.test(parts[1] || "")) {
      const n = Number(parts[1].slice(1));
      const q = FINAL.questions[n - 1];
      return q ? { m: { id: "final" }, tab: "", link: "#/final", label: "Фінальний тест", q } : null;
    }
    if (parts[0] === "mock") {
      const n = Number(parts[2]);
      if (parts[1] === "reading") {
        const m = byId.get(5); const q = m?.reading.questions[n - 1];
        return q ? { m: { id: "mock" }, tab: "", link: "#/mock", label: "Mock · читання", q } : null;
      }
      if (parts[1] === "listening") {
        const m = byId.get(8); const q = m?.listening.questions[n - 1];
        return q ? { m: { id: "mock" }, tab: "", link: "#/mock", label: "Mock · аудіювання", q } : null;
      }
      if (/^cloze(\d+)$/.test(parts[1] || "")) {
        const mid = Number(parts[1].slice(5)); const m = byId.get(mid); const q = m?.use.cloze[n - 1];
        return q ? { m: { id: "mock" }, tab: "", link: "#/mock", label: `Mock · cloze (M${mid})`, q } : null;
      }
      if (parts[1] === "wf") {
        const m = byId.get(4); const q = m?.use.wordFormation[n - 1];
        if (q) ANSWERS.set(key, q.answer);
        return q ? { m: { id: "mock" }, tab: "", link: "#/mock", label: "Mock · словотворення", q, written: true, ua: q.text } : null;
      }
      return null;
    }
    if (/^rev(\d+)$/.test(parts[0] || "")) {
      const revLevel = Number(parts[0].slice(3));
      const mid = Number(parts[1]);
      const m = byId.get(mid);
      if (!m) return null;
      const spec = parts[2] || "";
      if (spec.startsWith("choice")) {
        const q = m.grammar.choice[Number(spec.slice(6)) - 1];
        return q ? { m: { id: parts[0] }, tab: "", link: `#/revision/${revLevel}`, label: `Повторення ${revLevel} · M${mid} граматика`, q } : null;
      }
      if (spec.startsWith("test")) {
        const q = m.test[Number(spec.slice(4)) - 1];
        return q ? { m: { id: parts[0] }, tab: "", link: `#/revision/${revLevel}`, label: `Повторення ${revLevel} · M${mid} тест`, q } : null;
      }
      return null;
    }
    const id = Number(parts[0]);
    const m = byId.get(id);
    if (!m) return null;
    const n = Number(parts[parts.length - 1]);
    const item = (arr) => (arr && arr[n - 1]) || null;
    if (parts[1] === "grammar" && parts[2] === "gap") { const q = item(m.grammar.gapfill); return q && { m, tab: "grammar", label: "Граматика · пропуски", q, written: true, ua: q.text }; }
    if (parts[1] === "grammar" && parts[2] === "kw") { const q = item(m.grammar.transform); return q && { m, tab: "grammar", label: "Граматика · трансформація", q, written: true, transform: true, ua: q.original }; }
    if (parts[1] === "grammar" && parts[2] === "choice") { const q = item(m.grammar.choice); return q && { m, tab: "grammar", label: "Граматика · вибір", q }; }
    if (parts[1] === "use" && parts[2] === "wf") { const q = item(m.use.wordFormation); return q && { m, tab: "use", label: "Use of English · словотворення", q, written: true, ua: q.text }; }
    if (parts[1] === "use" && parts[2] === "kw") { const q = item(m.use.keyWord); return q && { m, tab: "use", label: "Use of English · key word", q, written: true, transform: true, ua: q.original }; }
    if (parts[1] === "use" && parts[2] === "cloze") { const q = item(m.use.cloze); return q && { m, tab: "use", label: "Use of English · cloze", q }; }
    if (parts[1] === "reading") { const q = item(m.reading.questions); return q && { m, tab: "reading", label: "Читання", q }; }
    if (parts[1] === "listening") { const q = item(m.listening.questions); return q && { m, tab: "listening", label: "Аудіювання", q }; }
    if (parts[1] === "test") { const q = item(m.test); return q && { m, tab: "test", label: `Міні-тест модуля ${id}`, q }; }
    return null;
  }
  function rateEasyCard(key, rate) {
    const prev = SRS[key] || { box: 0 };
    let box = prev.box || 0;
    if (rate === "again") box = 0;
    else if (rate === "good") box = Math.min(box + 1, 5);
    else box = Math.min(box + 2, 5);
    const days = BOX_DAYS[box] || 0;
    SRS[key] = { box, due: Date.now() + Math.max(days, rate === "again" ? 1 : 0) * 86400000, seen: (prev.seen || 0) + 1, last: Date.now() };
    saveSrs();
  }
  function renderEasyStart() {
    const m = MODULES[0];
    primeMaps(m);
    const words = m.vocab.slice(0, 5).map((v, i) => `
      <div class="q" data-easy-word="${i}">
        <span class="qn">${i + 1}.</span> <span class="sentence"><b>${esc(v.en)}</b></span>
        <button class="speak-btn" data-act="speak" data-text="${attr(v.en)}">▶</button>
        <span data-easy-ua="${i}" style="display:none"> — ${esc(v.ua)} <span class="small muted">(${esc(v.ex)})</span></span>
        <span style="margin-left:8px">
          <button class="btn btn-sm btn-ghost" data-act="easy-reveal" data-i="${i}">Показати переклад</button>
          <button class="btn btn-sm" data-act="easy-rate" data-key="1.vocab.${i}" data-rate="again">Ще вчу</button>
          <button class="btn btn-sm btn-primary" data-act="easy-rate" data-key="1.vocab.${i}" data-rate="good">Знаю</button>
        </span>
      </div>`).join("");
    const gaps = m.grammar.gapfill.slice(0, 3).map((q, i) => {
      const key = `1.grammar.gap.${i + 1}`;
      return `<div class="q" data-key="${key}" data-mod="1" data-ua="${attr(q.text)}">
        <span class="qn">${i + 1}.</span> <span class="sentence">${esc(q.text).replace(/_{2,}/g, `<input class="blank" data-input="${key}" autocomplete="off" spellcheck="false" aria-label="Відповідь ${i + 1}">`)}</span>
        <span class="feedback" data-fb="${key}"></span>${hintBtn(key)}
        <div class="small muted" data-reveal="${key}" style="display:none"></div>
      </div>`;
    }).join("");
    return `
      <h1>Легкий старт</h1>
      <p class="lead">Жодних тестів і жодних оцінок. Десять хвилин: пʼять слів і три легкі вправи. Якщо щось не виходить — підказка є простою кліком, а помилка нічого не коштує.</p>
      <div class="ex-block">
        <h3>Крок 1 · Пʼять слів про характер людей</h3>
        <p class="hint">Слухайте вимову, згадайте переклад, потім відкрийте його. «Знаю» — слово піде в повторення, «Ще вчу» — повернеться завтра. Обидві відповіді правильні.</p>
        ${words}
      </div>
      <div class="ex-block">
        <h3>Крок 2 · Три речення з минулим і теперішнім</h3>
        <p class="hint">Поставте дієслово в дужках у потрібну форму. Підказка покаже переклад речення українською — це нормально й корисно.</p>
        ${gaps}
      </div>
      <div class="ex-block">
        <h3>Крок 3 · Що далі</h3>
        <p class="small">Гарний ритм — один маленький крок щодня. Далі можна піти в <a href="#/m/1/reading">читання модуля 1</a>, повторити слова в <a href="#/review">повторенні</a> або просто закрити застосунок — прогрес уже збережено.</p>
        <div class="check-row"><a class="btn btn-primary" href="#/m/1/reading">До читання модуля 1 →</a><a class="btn" href="#/review">Повторити слова</a></div>
      </div>`;
  }
  function renderErrors() {
    const entries = Object.entries(ATTEMPTS_PERSIST)
      .filter(([, a]) => a && a.wrong > 0)
      .sort((a, b) => (b[1].wrong - a[1].wrong) || ((b[1].last || 0) - (a[1].last || 0)));
    if (!entries.length) {
      return `<h1>Робота над помилками</h1><p class="lead">Тут збиратимуться вправи, де ви помилялися, — щоб повернутися до них саме тоді, коли треба. Поки що чисто: жодної записаної помилки.</p><div class="check-row"><a class="btn btn-primary" href="#/m/1">До модуля 1 →</a></div>`;
    }
    const blocks = entries.map(([key, a]) => {
      const parsed = parseExerciseKey(key);
      const status = a.done ? `<span class="tag">виправлено ✓</span>` : `<span class="tag warm">помилок: ${a.wrong}</span>`;
      if (key.startsWith("srs.")) {
        const card = DECK.find((c) => c.key === key.slice(4));
        return `<div class="ex-block"><b>Лексика</b> ${status}<p class="small" style="margin-top:8px">${card ? `<b>${esc(card.front)}</b> — ${esc(card.back)} · модуль ${card.module}` : esc(key)}</p><a class="btn btn-sm" href="#/review">Повторити в SRS →</a></div>`;
      }
      if (!parsed) {
        return `<div class="ex-block"><b>${esc(key)}</b> ${status} <a class="btn btn-sm" href="#/">На головну</a></div>`;
      }
      const { m, tab, link, label, q } = parsed;
      if (typeof m.id === "number") primeMaps(m);
      let widget = "";
      if (parsed.written && parsed.transform) {
        widget = `<div class="q transform" data-key="${key}" data-mod="${m.id}" data-ua="${attr(parsed.ua || q.original)}">
          <span class="orig">${esc(q.original)}</span> <span class="kw">${esc(q.keyword)}</span>
          <div class="line"><span>${esc(q.start)}</span><input data-input="${key}" autocomplete="off" spellcheck="false"><span class="feedback" data-fb="${key}"></span>${hintBtn(key)}</div>
          <div class="small muted" data-reveal="${key}" style="display:none"></div></div>`;
      } else if (parsed.written) {
        widget = `<div class="q" data-key="${key}" data-mod="${m.id}" data-ua="${attr(parsed.ua || q.text)}">
          <span class="sentence">${esc(q.text).replace(/_{2,}/g, `<input class="blank" data-input="${key}" autocomplete="off" spellcheck="false">`)}</span>
          <span class="feedback" data-fb="${key}"></span>${hintBtn(key)}
          <div class="small muted" data-reveal="${key}" style="display:none"></div></div>`;
      } else {
        widget = mcqHTML(q, key, "›", m.id);
      }
      const openHref = link || `#/m/${m.id}/${tab}`;
      const prefix = typeof m.id === "number" ? `Модуль ${m.id} · ` : "";
      return `<div class="ex-block err-item"><div class="small muted">${prefix}${esc(label)} · спроб: ${a.tries} ${status}</div>${widget}<a class="small" href="${openHref}">Відкрити розділ повністю →</a></div>`;
    }).join("");
    return `<h1>Робота над помилками</h1><p class="lead">Кожна помилка — це підказка мозку, куди повернутися. Виправте вправи нижче ще раз: без тиску, із підказками. Найперші — найчастіші.</p>${blocks}`;
  }
  function bucketScore(bucket, keys) {
    const p = PROGRESS[bucket] || {};
    return keys.filter((k) => p[k]).length;
  }
  function renderRevision(level) {
    if (![3, 6, 9, 11].includes(level)) return `<h1>Контрольне повторення</h1><p class="lead">Доступні повтори після модулів 3, 6, 9 і 11.</p>`;
    const bucket = `rev${level}`;
    const items = [];
    const keys = [];
    for (let mid = 1; mid <= level; mid++) {
      const m = byId.get(mid);
      [0, 2].forEach((idx) => {
        const q = m.grammar.choice[idx];
        if (!q) return;
        const key = `${bucket}.${mid}.choice${idx + 1}`;
        keys.push(key);
        items.push(`<div class="small muted" style="margin-top:14px">Модуль ${mid} · граматика</div>` + mcqHTML(q, key, items.length + 1, bucket));
      });
      [0, 5].forEach((idx) => {
        const q = m.test[idx];
        if (!q) return;
        const key = `${bucket}.${mid}.test${idx + 1}`;
        keys.push(key);
        items.push(`<div class="small muted" style="margin-top:14px">Модуль ${mid} · міні-тест</div>` + mcqHTML(q, key, items.length + 1, bucket));
      });
    }
    const score = bucketScore(bucket, keys);
    return `
      <h1>Контрольне повторення після модуля ${level}</h1>
      <p class="lead">Змішані питання з модулів 1–${level}: граматика і міні-тести. Без підготовки по гарячих слідах — саме так мозок і закріплює знання.</p>
      <div class="test-score show" data-bucket-score="${bucket}" data-bucket-keys="${attr(keys.join(","))}">Виконано правильно: <b>${score}</b> із ${keys.length}</div>
      <div class="ex-block">${items.join("")}</div>
      <div class="check-row"><a class="btn" href="#/errors">Робота над помилками</a><a class="btn btn-primary" href="#/review">Повторити лексику →</a></div>`;
  }
  let mockTimerId = null;
  function stopMockTimer() {
    if (mockTimerId) { clearInterval(mockTimerId); mockTimerId = null; }
  }
  function finishMock(auto) {
    stopMockTimer();
    const total = Number($("[data-mock-total]")?.dataset.mockTotal || 0);
    const p = PROGRESS.mock || {};
    const correct = Object.entries(p).filter(([k, v]) => v && k.startsWith("mock.") && k !== "mock.score" && k !== "mock.total").length;
    PROGRESS.mock = PROGRESS.mock || {};
    PROGRESS.mock["mock.score"] = correct;
    PROGRESS.mock["mock.total"] = total;
    saveProgress();
    const box = $("[data-mock-result]");
    if (box) {
      const pctv = total ? Math.round((correct / total) * 100) : 0;
      box.innerHTML = `${auto ? "Час вийшов. " : ""}Результат mock-екзамену: <b>${correct} / ${total}</b> (${pctv}%). ${pctv >= 75 ? "Рівень упевнено тримається біля B2." : pctv >= 50 ? "База є — добрайтесь до слабких місць у розділі помилок." : "Хороший стартовий знімок: поверніться до модулів і спробуйте ще раз за кілька тижнів."}`;
      box.classList.add("show");
      box.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    const clock = $("[data-mock-clock]");
    if (clock) clock.textContent = "завершено";
    try { localStorage.removeItem("b2.mockDeadline"); } catch (e) {}
  }
  function startMockTimer() {
    const clock = $("[data-mock-clock]");
    if (!clock) return;
    let deadline = Number(store.get("b2.mockDeadline", 0) || 0);
    if (!deadline || deadline < Date.now()) {
      deadline = Date.now() + 60 * 60 * 1000;
      store.set("b2.mockDeadline", deadline);
    }
    const tick = () => {
      const left = Math.max(0, deadline - Date.now());
      const mm = String(Math.floor(left / 60000)).padStart(2, "0");
      const ss = String(Math.floor((left % 60000) / 1000)).padStart(2, "0");
      clock.textContent = `залишилося ${mm}:${ss}`;
      if (left <= 0) finishMock(true);
    };
    tick();
    stopMockTimer();
    mockTimerId = setInterval(tick, 1000);
  }
  function renderMock() {
    const bucket = "mock";
    const keys = [];
    const reading = byId.get(5);
    const listening = byId.get(8);
    primeMaps(byId.get(4));
    const readingQ = reading.reading.questions.map((q, i) => {
      const key = `mock.reading.${i + 1}`; keys.push(key);
      return mcqHTML(q, key, i + 1, bucket);
    }).join("");
    const listeningQ = listening.listening.questions.map((q, i) => {
      const key = `mock.listening.${i + 1}`; keys.push(key);
      return mcqHTML(q, key, i + 1, bucket);
    }).join("");
    const clozeParts = [2, 7, 10].map((mid) => {
      const m = byId.get(mid);
      return `<div class="small muted" style="margin-top:12px">Модуль ${mid}: ${esc(m.title)}</div>` + m.use.cloze.map((q, i) => {
        const key = `mock.cloze${mid}.${i + 1}`; keys.push(key);
        return mcqHTML(q, key, i + 1, bucket);
      }).join("");
    }).join("");
    const wf = byId.get(4).use.wordFormation.map((q, i) => {
      const key = `mock.wf.${i + 1}`; keys.push(key);
      ANSWERS.set(key, q.answer);
      return `<div class="q" data-key="${key}" data-mod="mock" data-ua="${attr(q.text)}">
        <span class="qn">${i + 1}.</span> <span class="sentence">${esc(q.text).replace(/_{2,}/g, `<input class="blank" data-input="${key}" autocomplete="off" spellcheck="false" aria-label="Відповідь ${i + 1}">`)}</span>
        ${q.hint ? `<span class="given">${esc(q.hint)}</span>` : ""}
        <span class="feedback" data-fb="${key}"></span>${hintBtn(key)}
        <div class="small muted" data-reveal="${key}" style="display:none"></div></div>`;
    }).join("");
    const total = keys.length;
    const score = bucketScore(bucket, keys);
    const doneScore = (PROGRESS.mock || {})["mock.score"];
    LISTEN_SCRIPT = listening.listening.script.slice();
    return `
      <div data-mock-total="${total}">
        <h1>Mock-екзамен B2 First</h1>
        <p class="lead">Тренувальний іспит на ${total} завдань: читання, аудіювання, Use of English і словотворення. Таймер — 60 хвилин, але памʼятайте: це тренування, а не справжній іспит. Можна зупинитися й продовжити пізніше в межах сесії.</p>
        <div class="panel" style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">
          <b data-mock-clock>60:00</b>
          <span class="small muted" data-bucket-score="mock" data-bucket-keys="${attr(keys.join(","))}">Виконано правильно: <b>${score}</b> із ${total}</span>
          <button class="btn btn-primary btn-sm" data-act="mock-finish">Завершити й оцінити</button>
          <button class="btn btn-sm btn-ghost" data-act="mock-reset">Почати заново</button>
        </div>
        <div class="test-score ${doneScore != null ? "show" : ""}" data-mock-result>${doneScore != null ? `Попередній результат: <b>${doneScore}</b> / ${total}. Нова спроба його перезапише.` : ""}</div>
        <div class="ex-block">
          <h3>Reading · ${esc(reading.reading.title)}</h3>
          <article class="reading"><p class="lead">${esc(reading.reading.lead)}</p>${reading.reading.paragraphs.map((p, i) => `<p class="${i === 0 ? "drop" : ""}">${esc(p)}</p>`).join("")}</article>
          ${readingQ}
        </div>
        <div class="ex-block">
          <h3>Listening</h3>
          <div class="audio-bar" style="margin:0 0 10px">
            <button class="btn btn-primary btn-sm" data-act="tts-play-script">▶ Прослухати</button>
            <button class="btn btn-sm" data-act="tts-pause" disabled>❚❚ Пауза</button>
            <button class="btn btn-sm" data-act="tts-stop">■ Стоп</button>
          </div>
          ${listeningQ}
        </div>
        <div class="ex-block"><h3>Use of English · cloze</h3>${clozeParts}</div>
        <div class="ex-block"><h3>Word formation</h3>${wf}</div>
      </div>`;
  }
  function renderCheatsheet(m) {
    const g = m.grammar;
    return `
      <div class="module-head"><div class="module-num">${m.id}</div>
        <div><h1>Шпаргалка: ${esc(g.title)}</h1><div class="ua">${esc(m.title)} · модуль ${m.id}</div></div></div>
      <p class="lead">Одна сторінка для швидкого повторення перед міні-тестом або після перерви. Детальніше — у <a href="#/m/${m.id}/grammar">повному розділі граматики</a>.</p>
      <div class="cheat-grid">
        ${g.sections.map((s) => `<section class="ex-block cheat-card"><h3>${esc(s.h)}</h3>${s.body.map((p) => `<p class="small">${esc(p)}</p>`).join("")}${s.ex && s.ex.length ? `<ul class="small">${s.ex.map((e) => `<li><b>${esc(e.en)}</b> — ${esc(e.ua)}</li>`).join("")}</ul>` : ""}</section>`).join("")}
        <section class="ex-block cheat-card"><h3>Типові помилки</h3><div class="mistakes">${g.mistakes.map((x) => `<div class="mistake"><div class="wrong">${esc(x.wrong)}</div><div class="right">${esc(x.right)}</div><div class="note">${esc(x.note)}</div></div>`).join("")}</div></section>
        <section class="ex-block cheat-card"><h3>Лексика модуля</h3><ul class="small two-list">${[...m.vocab, ...m.collocations, ...m.phrasal].map((v) => `<li><b>${esc(v.en)}</b> — ${esc(v.ua)}</li>`).join("")}</ul></section>
        <section class="ex-block cheat-card"><h3>Корисні фрази для письма</h3><div class="phrasebox">${m.writing.useful.map((p) => `<span>${esc(p)}</span>`).join("")}</div></section>
      </div>
      <div class="check-row"><a class="btn" href="#/m/${m.id}">← До модуля</a><a class="btn btn-primary" href="#/m/${m.id}/test">Міні-тест →</a></div>`;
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
        <div class="a"><b>03 · Reading</b><span>текст 250–350 слів + 5 запитань</span></div>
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
      <p class="small" style="color:#6b7280">Слухайте без тексту. Відкривайте скрипт лише після відповідей — і прочитайте вголос.</p>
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
    if (e.data && e.data.type === "b2:prefs" && e.data.prefs && typeof e.data.prefs === "object") {
      PREFS = Object.assign({}, PREFS, e.data.prefs);
      LISTEN_RATE = PREFS.ttsRate || LISTEN_RATE;
      document.body.classList.toggle("font-large", PREFS.fontScale === "large");
      savePrefs();
    }
  });
  document.body.classList.toggle("font-large", PREFS.fontScale === "large");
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

  const searchModal = $("#courseSearchModal");
  if (searchModal) {
    searchModal.addEventListener("click", (e) => { if (e.target === searchModal) closeCourseSearch(); });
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
