/* B2 English Course — desktop hub */
(function () {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const state = {
    data: null,
    meta: null,
    update: null,
    view: "dashboard",
    courseHash: "#/",
    noteQuery: "",
    editingNoteId: null,
    lastTick: null,
  };

  const SECTIONS = [
    { key: "vocab", label: "Vocabulary", short: "лексика" },
    { key: "grammar", label: "Grammar", short: "граматика" },
    { key: "reading", label: "Reading", short: "читання" },
    { key: "listening", label: "Listening", short: "аудіювання" },
    { key: "use", label: "Use of English", short: "практика" },
    { key: "writing", label: "Writing", short: "письмо" },
    { key: "speaking", label: "Speaking", short: "говоріння" },
    { key: "test", label: "Mini-test", short: "міні-тест" },
  ];

  const VIEW_TITLES = {
    dashboard: "Панель",
    course: "Курс",
    review: "Повторення слів",
    errors: "Робота над помилками",
    pdf: "PDF-зошит",
    anki: "Anki-колода",
    notes: "Нотатки",
    settings: "Налаштування",
  };

  const ICONS = {
    chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
    vocab: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/><path d="M9 7h6"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/></svg>',
    note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    flame: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22c4 0 7-2.6 7-6.5 0-2.4-1.3-4.3-3.2-6.1-.4 1.4-1.3 2.4-2.3 3 .3-2.8-.7-5.7-2.7-7.4-.5 2.8-1.8 4.5-3.3 6.1C6.3 12.4 5 14.3 5 16.5 5 20 8 22 12 22Z"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg>',
    spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8"/></svg>',
  };

  /* ---------------- helpers ---------------- */
  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  function plural(n, one, few, many) {
    const abs = Math.abs(n) % 100;
    const last = abs % 10;
    if (abs > 10 && abs < 20) return many;
    if (last === 1) return one;
    if (last >= 2 && last <= 4) return few;
    return many;
  }

  function dayKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function parseDay(key) {
    const [y, m, d] = key.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function formatDay(key) {
    return new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long" }).format(parseDay(key));
  }

  function formatDateTime(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("uk-UA", {
      day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
    }).format(date);
  }

  function minutes(seconds) {
    return Math.round((seconds || 0) / 60);
  }

  function duration(seconds) {
    const mins = minutes(seconds);
    if (mins < 60) return `${mins} хв`;
    const hours = Math.floor(mins / 60);
    const rest = mins % 60;
    return rest ? `${hours} год ${rest} хв` : `${hours} год`;
  }

  async function api(url, options = {}) {
    const opts = { method: options.method || "GET", headers: {} };
    if (options.body !== undefined) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(options.body);
    }
    const res = await fetch(url, opts);
    let data = {};
    try { data = await res.json(); } catch (e) { data = {}; }
    if (!res.ok) throw new Error(data.error || `Помилка ${res.status}`);
    return data;
  }

  let toastTimer = null;
  function toast(message, kind) {
    const el = $("#toast");
    el.textContent = message;
    el.className = "toast show" + (kind === "error" ? " error" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = "toast"; }, 2600);
  }

  /* ---------------- progress maths ---------------- */
  function progressOf(mid) {
    return (state.data.course.progress && state.data.course.progress[mid]) || {};
  }

  function sectionDone(mid, section) {
    const p = progressOf(mid);
    return Object.entries(p).filter(([key, value]) => value && key.includes("." + section + ".")).length;
  }

  function moduleStats(m) {
    const done = {};
    Object.keys(m.counts).forEach((key) => {
      done[key] = Math.min(sectionDone(m.id, key), m.counts[key]);
    });
    const total = m.total || 1;
    const sum = Object.values(done).reduce((a, b) => a + b, 0);
    return { done: done, total, sum, pct: Math.round((sum / total) * 100) };
  }

  function overallProgress() {
    const modules = state.meta.modules || [];
    const total = modules.reduce((sum, m) => sum + m.total, 0) || 1;
    const done = modules.reduce((sum, m) => sum + moduleStats(m).sum, 0);
    return { done, total, pct: Math.round((done / total) * 100) };
  }

  function moduleVocabSeen(m) {
    const srs = state.data.course.srs || {};
    let seen = 0;
    Object.entries(m.vocab || {}).forEach(([type, count]) => {
      for (let i = 0; i < count; i += 1) if (srs[`${m.id}.${type}.${i}`]) seen += 1;
    });
    return seen;
  }

  function vocabStats() {
    const srs = state.data.course.srs || {};
    let known = 0;
    let seen = 0;
    let due = 0;
    let fresh = 0;
    const now = Date.now();
    (state.meta.modules || []).forEach((m) => {
      Object.entries(m.vocab || {}).forEach(([type, count]) => {
        for (let i = 0; i < count; i += 1) {
          const card = srs[`${m.id}.${type}.${i}`];
          if (!card) { fresh += 1; continue; }
          seen += 1;
          if ((card.box || 0) >= 4) known += 1;
          if (!card.due || card.due <= now) due += 1;
        }
      });
    });
    return { known, seen, due, fresh, total: state.meta.vocabTotal || 0 };
  }

  function accuracyStats() {
    const attempts = (state.data.course && state.data.course.attempts) || {};
    const entries = Object.entries(attempts).filter(([, a]) => a && (a.tries || 0) > 0);
    const firstTry = entries.filter(([, a]) => a.firstTry).length;
    const bySection = {};
    entries.forEach(([key, a]) => {
      const parts = String(key).split(".");
      let section = "інше";
      if (parts[0] === "srs") section = "srs";
      else if (parts[0] === "diagnostic") section = "diagnostic";
      else if (parts[0] === "final") section = "final";
      else if (parts[0] === "mock") section = "mock";
      else if (/^rev\d+$/.test(parts[0])) section = "revision";
      else if (parts.length >= 2) section = parts[1];
      const bucket = bySection[section] || (bySection[section] = { tries: 0, wrong: 0 });
      bucket.tries += a.tries || 0;
      bucket.wrong += a.wrong || 0;
    });
    const weakest = Object.entries(bySection)
      .filter(([, v]) => v.wrong > 0)
      .sort((x, y) => (y[1].wrong / Math.max(1, y[1].tries)) - (x[1].wrong / Math.max(1, x[1].tries)))[0];
    const wrongTotal = entries.reduce((s, [, a]) => s + (a.wrong || 0), 0);
    const errorItems = entries.filter(([, a]) => a.wrong > 0).length;
    return {
      total: entries.length,
      firstTryPct: entries.length ? Math.round((firstTry / entries.length) * 100) : null,
      wrongTotal,
      errorItems,
      weakestSection: weakest ? weakest[0] : null,
    };
  }

  function studyStats() {
    const map = new Map((state.data.study || []).map((item) => [item.day, item.seconds]));
    const today = dayKey(new Date());
    const todaySeconds = map.get(today) || 0;

    const now = new Date();
    const monday = new Date(now);
    const offset = (now.getDay() + 6) % 7;
    monday.setDate(now.getDate() - offset);
    monday.setHours(0, 0, 0, 0);
    let weekSeconds = 0;
    for (let i = 0; i < 7; i += 1) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      weekSeconds += map.get(dayKey(d)) || 0;
    }

    const activeDays = new Set(
      Array.from(map.entries()).filter(([, value]) => value > 0).map(([key]) => key)
    );
    let cursor = new Date();
    cursor.setHours(0, 0, 0, 0);
    if (!activeDays.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
    let streak = 0;
    while (activeDays.has(dayKey(cursor)) && streak < 4000) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
    const totalSeconds = Array.from(map.values()).reduce((a, b) => a + b, 0);
    return { map, today, todaySeconds, weekSeconds, streak, totalSeconds };
  }

  function diagnosticDone() {
    const p = progressOf("diagnostic");
    return p["diagnostic.score"] != null;
  }

  function finalScore() {
    const p = progressOf("final");
    return p["final.score"] != null ? Number(p["final.score"]) : null;
  }

  function nextModule() {
    return (state.meta.modules || []).find((m) => moduleStats(m).sum < m.total) || null;
  }

  function sectionInfo(m, key) {
    if (key === "vocab") {
      return { done: moduleVocabSeen(m), total: m.vocabTotal, label: "Vocabulary", hash: `#/m/${m.id}/vocab` };
    }
    const done = Math.min(sectionDone(m.id, key), m.counts[key] || 0);
    const meta = SECTIONS.find((s) => s.key === key);
    return { done, total: m.counts[key] || 0, label: meta ? meta.label : key, hash: `#/m/${m.id}/${key}` };
  }

  function nextSection(m) {
    for (const section of SECTIONS) {
      const info = sectionInfo(m, section.key);
      if (info.done < info.total) return info;
    }
    return null;
  }

  function focusData() {
    if (!diagnosticDone()) {
      return {
        kind: "diagnostic",
        num: "?",
        title: "Діагностичний тест",
        ua: "15 питань · 15 хвилин",
        meta: "Спочатку з'ясуймо, на чому зосередитися. Без словника й без оцінки.",
        pct: 0,
        track: "Це займе близько 15 хвилин",
        hash: "#/diagnostic",
        cta: "Пройти діагностику",
        time: "старт курсу",
      };
    }
    const m = nextModule();
    if (m) {
      const info = nextSection(m) || sectionInfo(m, "test");
      const stats = moduleStats(m);
      return {
        kind: "module",
        module: m,
        section: info,
        num: String(m.id).padStart(2, "0"),
        title: m.title,
        ua: m.titleUa,
        meta: `${info.label} · ${info.done} із ${info.total} у розділі`,
        pct: stats.pct,
        track: `${stats.sum} із ${stats.total} вправ модуля`,
        hash: info.hash,
        cta: "Продовжити модуль",
        time: "~60 хв",
      };
    }
    const score = finalScore();
    return {
      kind: "final",
      num: "★",
      title: "Фінальний тест",
      ua: "20 питань · 45 хвилин",
      meta: score != null ? `Кращий результат: ${score} / ${state.meta.final.questions}` : "Усі модулі позаду. Час перевірити рівень.",
      pct: 100,
      track: score != null ? "Можна пройти ще раз" : "Письмо та самооцінка всередині",
      hash: "#/final",
      cta: "До фінального тесту",
      time: "без словника",
    };
  }

  /* ---------------- chrome ---------------- */
  function updateChrome() {
    if (!state.data) return;
    const s = studyStats();
    const goal = Number(state.data.settings.weekly_goal) || 180;
    $("#weekGoal").textContent = `${minutes(s.weekSeconds)} / ${goal} хв`;
    $("#topStreak").textContent = String(s.streak);
    $("#sideStreak").textContent = `${s.streak} ${plural(s.streak, "день", "дні", "днів")}`;

    const due = vocabStats().due;
    const badge = $("#dueBadge");
    badge.textContent = String(due);
    badge.dataset.zero = due ? "0" : "1";
  }

  function applyTheme(theme, persist) {
    const next = theme === "dark" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    if (state.data) state.data.settings.theme = next;
    try { localStorage.setItem("b2.theme", JSON.stringify(next)); } catch (e) { /* ignore */ }
    const frame = $("#courseFrame");
    try {
      if (frame && frame.contentWindow) frame.contentWindow.postMessage({ type: "b2:theme", theme: next }, "*");
    } catch (e) { /* ignore */ }
    if (persist) {
      api("/api/settings", { method: "POST", body: { theme: next } })
        .then((res) => { if (res.settings) state.data.settings = res.settings; })
        .catch(() => toast("Не вдалося зберегти тему", "error"));
    }
  }

  /* ---------------- dashboard ---------------- */
  function renderDashboard() {
    const root = $("#dashboardRoot");
    if (!root || !state.data) return;
    const now = new Date();
    const dateLabel = new Intl.DateTimeFormat("uk-UA", {
      weekday: "long", day: "numeric", month: "long",
    }).format(now);
    const name = String(state.data.settings.name || "").trim();
    const greeting = name ? `Вітаю, <em>${esc(name)}</em>` : "Вітаю<em>!</em>";
    const overall = overallProgress();
    const focus = focusData();
    const s = studyStats();
    const vocab = vocabStats();
    const goal = Number(state.data.settings.weekly_goal) || 180;
    const next = nextModule();
    const subtitle = next
      ? `Тиждень ${Math.min(next.id, 12)} із 12 · наступний крок уже чекає`
      : "Усі 11 модулів позаду · залишився фінальний тест";

    root.innerHTML = `
      <div class="hello">
        <div>
          <div class="eyebrow">${esc(dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1))}</div>
          <h1>${greeting}</h1>
          <p>${esc(subtitle)}. Тримай ритм 3–4 години на тиждень — і B2 стане звичкою, а не марафоном.</p>
        </div>
        <div class="ring" style="--p:${overall.pct}" role="img" aria-label="Загальний прогрес ${overall.pct}%">
          <div class="ring-inner"><b>${overall.pct}%</b><span>курс</span></div>
        </div>
      </div>

      <div class="dash-grid">
        <article class="focus-card">
          <div class="focus-eyebrow">${focus.kind === "diagnostic" ? "З чого почати" : focus.kind === "final" ? "Фінішна пряма" : "Наступний крок"}</div>
          <div class="focus-body">
            <div class="focus-num">${esc(focus.num)}</div>
            <div class="focus-copy">
              <h2>${esc(focus.title)}</h2>
              <div class="ua">${esc(focus.ua)}</div>
              <div class="meta">${esc(focus.meta)}</div>
              <div class="focus-track"><i style="width:${focus.pct}%"></i></div>
              <div class="focus-track-label">${esc(focus.track)}</div>
            </div>
          </div>
          <div class="focus-actions">
            <button class="btn btn-light" type="button" data-open-course="${esc(focus.hash)}">${esc(focus.cta)} <span aria-hidden="true">→</span></button>
            ${focus.kind === "diagnostic" ? `<button class="btn btn-ghost-light" type="button" data-open-course="#/easy">🧭 Легкий старт · 10 хв</button>` : ""}
            <span class="time">${esc(focus.time)}</span>
          </div>
        </article>

        <div class="mini-grid">
          <div class="mini-card">
            <div class="mini-top"><div class="mini-icon">${ICONS.flame}</div><span class="mini-label">Серія</span></div>
            <div>
              <div class="mini-value">${s.streak}<small>${plural(s.streak, "день", "дні", "днів")}</small></div>
              <div class="mini-note">${s.streak ? "Так тримати — щодня" : "Одна сесія сьогодні — і старт є"}</div>
            </div>
          </div>
          <div class="mini-card">
            <div class="mini-top"><div class="mini-icon">${ICONS.vocab}</div><span class="mini-label">Лексика</span></div>
            <div>
              <div class="mini-value">${vocab.due}<small>карток</small></div>
              <div class="mini-note">${vocab.due ? "прострочено повторити" : "усе повторено"}${vocab.fresh ? ` · нових доступно: ${Math.min(vocab.fresh, Number(state.data.settings.new_cards_day ?? 10))}` : ""}</div>
            </div>
          </div>
          <div class="mini-card wide">
            <div class="mini-icon">${ICONS.clock}</div>
            <div class="week-box">
              <div class="row"><span>Цього тижня</span><b>${minutes(s.weekSeconds)} / ${goal} хв</b></div>
              <div class="week-track"><i style="width:${Math.min(100, Math.round((minutes(s.weekSeconds) / Math.max(goal, 1)) * 100))}%"></i></div>
            </div>
          </div>
        </div>
      </div>

      <div class="stat-grid">
        <div class="stat-card"><div class="stat-icon">${ICONS.chart}</div><div class="stat-body"><b>${overall.pct}%</b><span>курс пройдено</span></div></div>
        <div class="stat-card"><div class="stat-icon">${ICONS.vocab}</div><div class="stat-body"><b>${vocab.known} <small>/ ${vocab.total}</small></b><span>слів засвоєно</span></div></div>
        <div class="stat-card"><div class="stat-icon gold">${ICONS.clock}</div><div class="stat-body"><b>${duration(s.totalSeconds)}</b><span>усього навчання</span></div></div>
        <div class="stat-card"><div class="stat-icon">${ICONS.note}</div><div class="stat-body"><b>${state.data.notes.length}</b><span>${plural(state.data.notes.length, "нотатка", "нотатки", "нотаток")}</span></div></div>
      </div>

      <div class="section-head">
        <div><h2>Твої модулі</h2><p>11 тем, кожна — чотири дні по 55–60 хвилин</p></div>
        <button class="section-link" type="button" data-open-course="#/vocab">Словник курсу →</button>
      </div>
      <div class="module-grid">
        ${(state.meta.modules || []).map((m) => moduleCard(m)).join("")}
      </div>

      <div class="bottom-grid">
        ${activityCard()}
        ${planCard(focus, vocab)}
        ${analyticsCard()}
      </div>
    `;
  }

  function moduleCard(m) {
    const stats = moduleStats(m);
    const isNext = nextModule() && nextModule().id === m.id;
    const status = stats.sum >= stats.total ? "Завершено" : stats.sum > 0 ? "У процесі" : "Не розпочато";
    const statusClass = stats.sum >= stats.total ? "done" : stats.sum > 0 ? "active" : "";
    return `
      <button class="module-card${isNext ? " is-next" : ""}" type="button" data-open-course="#/m/${m.id}">
        <div class="module-top">
          <span class="module-no">${String(m.id).padStart(2, "0")}</span>
          <span class="module-state ${statusClass}">${status}</span>
        </div>
        <div class="module-title">${esc(m.title)}</div>
        <div class="module-ua">${esc(m.titleUa)}</div>
        <div class="module-grammar">${esc(m.grammar)}</div>
        <div class="module-progress">
          <div class="module-track"><i style="width:${stats.pct}%"></i></div>
          <span class="module-count">${stats.sum}/${stats.total}</span>
        </div>
        <span class="module-arrow">${ICONS.arrow}</span>
      </button>`;
  }

  function activityCard() {
    const map = studyStats().map;
    const days = [];
    for (let i = 13; i >= 0; i -= 1) {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      const key = dayKey(d);
      days.push({ key, seconds: map.get(key) || 0, label: d.getDate() });
    }
    const max = Math.max(1, ...days.map((d) => minutes(d.seconds)));
    const today = dayKey(new Date());
    const total = Array.from(map.values()).reduce((a, b) => a + b, 0);
    return `
      <div class="panel-card">
        <div class="panel-head">
          <div><h3>Ритм навчання</h3><p>Останні 14 днів · хвилини у курсі</p></div>
          <div class="panel-head-note">${duration(total)}</div>
        </div>
        <div class="chart">
          ${days.map((d) => {
            const mins = minutes(d.seconds);
            const height = d.seconds ? Math.max(8, Math.round((mins / max) * 100)) : 3;
            return `<div class="chart-col" title="${formatDay(d.key)} · ${mins} хв">
              <div class="chart-bar${d.key === today ? " today" : ""}" style="height:${height}%"></div>
              <div class="chart-day">${d.label}</div>
            </div>`;
          }).join("")}
        </div>
        <div class="chart-foot">
          <span>Сьогодні: <b>${minutes(studyStats().todaySeconds)} хв</b></span>
          <span>Серія: <b>${studyStats().streak} ${plural(studyStats().streak, "день", "дні", "днів")}</b></span>
        </div>
      </div>`;
  }

  function coursePrefs() {
    const s = state.data ? state.data.settings : {};
    return {
      easy: s.easy_mode !== false,
      ttsRate: Number(s.tts_rate) || 0.92,
      fontScale: s.font_scale === "large" ? "large" : "normal",
      newLimit: Number(s.new_cards_day ?? 10),
    };
  }
  function pushPrefsToCourse() {
    const frame = $("#courseFrame");
    try {
      if (frame && frame.contentWindow) {
        frame.contentWindow.postMessage({ type: "b2:prefs", prefs: coursePrefs() }, "*");
      }
    } catch (e) { /* ignore */ }
  }
  function applyFontScale(scale) {
    document.body.classList.toggle("font-large", scale === "large");
    pushPrefsToCourse();
  }

  function analyticsCard() {
    const acc = accuracyStats();
    const diag = (state.data.course.progress || {}).diagnostic || {};
    const fin = (state.data.course.progress || {}).final || {};
    const diagScore = diag["diagnostic.score"];
    const finScore = fin["final.score"];
    const sectionUa = {
      grammar: "граматика", use: "Use of English", reading: "читання",
      listening: "аудіювання", test: "міні-тести", srs: "лексика (SRS)",
      diagnostic: "діагностика", final: "фінальний тест", mock: "mock-екзамен", revision: "контрольні повторення",
    };
    return `
      <div class="panel-card">
        <div class="panel-head">
          <div><h3>Точність і слабкі місця</h3><p>За журналом спроб — без оцінок, лише напрямок</p></div>
        </div>
        ${acc.total ? `
          <div class="plan-list">
            <div class="plan-item done"><span class="plan-check">${ICONS.check}</span><span class="plan-text"><b>${acc.firstTryPct}% з першої спроби</b><span>у ${acc.total} вправах, де були спроби</span></span></div>
            ${acc.weakestSection ? `<button class="plan-item" type="button" data-open-course="#/errors"><span class="plan-check">${ICONS.check}</span><span class="plan-text"><b>Найчастіше помиляєтеся: ${esc(sectionUa[acc.weakestSection] || acc.weakestSection)}</b><span>вправ із помилками: ${acc.errorItems} · відкрити роботу над помилками</span></span><span class="plan-arrow">→</span></button>` : `<div class="plan-item done"><span class="plan-check">${ICONS.check}</span><span class="plan-text"><b>Помилок поки немає</b><span>так тримати</span></span></div>`}
            ${diagScore != null && finScore != null ? `<div class="plan-item done"><span class="plan-check">${ICONS.check}</span><span class="plan-text"><b>Діагностика ${diagScore}/15 → фінал ${finScore}/20</b><span>порівняйте свої стартові й фінішні результати</span></span></div>` : ""}
          </div>
          <p class="plan-note">Порада: 10 хвилин у розділі помилок після кожного модуля роблять більше, ніж година нового матеріалу.</p>
        ` : `
          <p class="small muted">Щойно почнете вправи, тут зʼявиться точність першої спроби та підказка, який розділ повторювати найчастіше.</p>
          <div class="plan-list"><button class="plan-item" type="button" data-open-course="#/easy"><span class="plan-check">${ICONS.check}</span><span class="plan-text"><b>Легкий старт · 10 хвилин</b><span>5 слів і 3 вправи — мʼякий вхід без оцінок</span></span><span class="plan-arrow">→</span></button></div>
        `}
      </div>`;
  }

  function planCard(focus, vocab) {
    const items = [];
    const focusLabel = focus.kind === "diagnostic"
      ? "Пройти діагностику"
      : focus.kind === "final"
        ? "Спробувати фінальний тест"
        : `${focus.section.label}: ${focus.section.done}/${focus.section.total}`;
    const focusSub = focus.kind === "module" ? focus.module.title : focus.ua;
    items.push(`<button class="plan-item" type="button" data-open-course="${esc(focus.hash)}">
      <span class="plan-check">${ICONS.check}</span>
      <span class="plan-text"><b>${esc(focusLabel)}</b><span>${esc(focusSub)}</span></span>
      <span class="plan-arrow">→</span>
    </button>`);

    items.push(`<button class="plan-item${vocab.due ? "" : " done"}" type="button" data-open-course="#/review">
      <span class="plan-check">${ICONS.check}</span>
      <span class="plan-text"><b>${vocab.due ? `Повторити ${vocab.due} ${plural(vocab.due, "картку", "картки", "карток")}` : "Лексика на сьогодні повторена"}</b><span>${vocab.due ? "Інтервальне повторення · 10–15 хв" : "Можна йти далі"}</span></span>
      <span class="plan-arrow">→</span>
    </button>`);

    items.push(`<button class="plan-item" type="button" data-goto-view="notes">
      <span class="plan-check">${ICONS.check}</span>
      <span class="plan-text"><b>Занотувати 3 нові вирази</b><span>Своїми словами — найкраще запам'ятовується</span></span>
      <span class="plan-arrow">→</span>
    </button>`);

    const plannedDays = Array.isArray(state.data.settings.weekly_days) ? state.data.settings.weekly_days : [1, 3, 5];
    const todayDow = new Date().getDay();
    const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
    const map = studyStats().map;
    const missedYesterday = plannedDays.includes(yesterday.getDay()) && !map.get(dayKey(yesterday));
    if (missedYesterday) {
      items.push(`<button class="plan-item" type="button" data-open-course="${esc(focus.hash)}">
        <span class="plan-check">${ICONS.check}</span>
        <span class="plan-text"><b>Надолуження · 15 хвилин</b><span>Учора був запланований день — коротка сесія сьогодні все виправить</span></span>
        <span class="plan-arrow">→</span>
      </button>`);
    } else if (plannedDays.includes(todayDow)) {
      items.push(`<div class="plan-item done"><span class="plan-check">${ICONS.check}</span><span class="plan-text"><b>Сьогодні — день занять за планом</b><span>${map.get(dayKey(new Date())) ? "вже розпочато, чудово" : "виберіть один маленький крок угорі"}</span></span></div>`);
    }

    return `
      <div class="panel-card">
        <div class="panel-head">
          <div><h3>План на сьогодні</h3><p>Маленькі кроки, які працюють</p></div>
        </div>
        <div class="plan-list">${items.join("")}</div>
        <p class="plan-note">Порада: спершу 10 хвилин повторення, потім нова тема. Так мозок краще будує зв'язки.</p>
      </div>`;
  }

  /* ---------------- notes ---------------- */
  function renderNotes() {
    const root = $("#notesRoot");
    if (!root) return;
    const options = [`<option value="0">Загальна нотатка</option>`]
      .concat((state.meta.modules || []).map((m) => `<option value="${m.id}">Модуль ${m.id} · ${esc(m.title)}</option>`))
      .join("");
    const notes = state.data.notes || [];
    root.innerHTML = `
      <div class="page-head">
        <div>
          <div class="eyebrow">Твоя пам'ять</div>
          <h1>Нотатки</h1>
          <p>Записуйте помилки, корисні фрази та думки після кожного модуля. Це найшвидший спосіб побачити власний прогрес.</p>
        </div>
        <div class="page-tools">
          <input type="search" id="noteSearch" placeholder="Пошук у нотатках…" value="${esc(state.noteQuery)}" autocomplete="off">
        </div>
      </div>
      <div class="notes-grid">
        <form class="panel-card note-form" id="noteForm">
          <h3 id="noteFormTitle">Нова нотатка</h3>
          <p class="note-hint">Модуль допоможе потім згадати контекст. Текст зберігається лише на цьому комп'ютері.</p>
          <input type="hidden" id="noteId" value="">
          <label class="field"><span>Модуль</span><select id="noteModule">${options}</select></label>
          <label class="field"><span>Текст</span><textarea id="noteText" required maxlength="6000" placeholder="Наприклад: &#10;• I'd rather you didn't... — після rather you йде минулий час.&#10;• take up = почати займатися&#10;• Плутаю make і do — повторити колокації."></textarea></label>
          <div class="form-actions">
            <button class="btn btn-primary" type="submit">Зберегти</button>
            <button class="btn btn-ghost" type="button" id="noteCancel" hidden>Скасувати</button>
          </div>
        </form>
        <div class="notes-list" id="notesList">
          ${notes.length ? notes.map(noteItem).join("") : emptyNotes()}
        </div>
      </div>`;

    if (state.editingNoteId) {
      const note = notes.find((n) => n.id === state.editingNoteId);
      if (note) fillNoteForm(note); else state.editingNoteId = null;
    }
    filterNotes();
  }

  function noteItem(note) {
    const moduleLabel = note.module ? `МОДУЛЬ ${note.module}` : "ЗАГАЛЬНЕ";
    const search = `${note.text} ${note.module || ""}`.toLowerCase();
    return `<article class="note-item" data-note-id="${note.id}" data-search="${esc(search)}">
      <div class="note-head">
        <span class="note-module">${moduleLabel}</span>
        <span class="note-date">${esc(formatDateTime(note.updated_at))}</span>
        <div class="note-actions">
          <button class="note-action" type="button" data-note-edit="${note.id}" title="Редагувати" aria-label="Редагувати">${ICONS.edit}</button>
          <button class="note-action del" type="button" data-note-delete="${note.id}" title="Видалити" aria-label="Видалити">${ICONS.trash}</button>
        </div>
      </div>
      <p class="note-text">${esc(note.text)}</p>
    </article>`;
  }

  function emptyNotes() {
    return `<div class="empty-state">
      <div class="empty-icon">${ICONS.note}</div>
      <b>Поки що тихо</b>
      <span>Додайте першу нотатку — навіть один вираз чи одна помилка вже варті уваги.</span>
    </div>`;
  }

  function fillNoteForm(note) {
    const form = $("#noteForm");
    if (!form) return;
    $("#noteId").value = note.id;
    $("#noteModule").value = String(note.module || 0);
    $("#noteText").value = note.text;
    $("#noteFormTitle").textContent = "Редагувати нотатку";
    $("#noteCancel").hidden = false;
    $("#noteText").focus();
  }

  function resetNoteForm() {
    state.editingNoteId = null;
    const form = $("#noteForm");
    if (!form) return;
    form.reset();
    $("#noteId").value = "";
    $("#noteFormTitle").textContent = "Нова нотатка";
    $("#noteCancel").hidden = true;
  }

  function filterNotes() {
    const query = state.noteQuery.trim().toLowerCase();
    $$("#notesList .note-item").forEach((el) => {
      el.style.display = !query || (el.dataset.search || "").includes(query) ? "" : "none";
    });
  }

  async function saveNote(form) {
    const id = Number($("#noteId").value) || null;
    const text = $("#noteText").value.trim();
    const module = Number($("#noteModule").value) || 0;
    if (!text) { toast("Напишіть текст нотатки", "error"); return; }
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    try {
      const res = await api("/api/notes", { method: "POST", body: { id, module, text } });
      const notes = (state.data.notes || []).filter((n) => n.id !== res.note.id);
      notes.unshift(res.note);
      state.data.notes = notes;
      state.editingNoteId = null;
      renderNotes();
      toast(id ? "Нотатку оновлено" : "Нотатку збережено");
    } catch (err) {
      toast(err.message || "Не вдалося зберегти", "error");
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function deleteNote(id) {
    if (!confirm("Видалити цю нотатку?")) return;
    try {
      await api(`/api/notes/${id}`, { method: "DELETE" });
      state.data.notes = (state.data.notes || []).filter((n) => n.id !== id);
      if (state.editingNoteId === id) state.editingNoteId = null;
      renderNotes();
      toast("Нотатку видалено");
    } catch (err) {
      toast(err.message || "Не вдалося видалити", "error");
    }
  }

  /* ---------------- anki ---------------- */
  function renderAnki() {
    const root = $("#ankiRoot");
    if (!root) return;
    const total = state.meta.vocabTotal || 242;
    const modules = state.meta.modules || [];
    root.innerHTML = `
      <div class="page-head">
        <div>
          <div class="eyebrow">Офлайн-повторення</div>
          <h1>Anki-колода</h1>
          <p>${total} карток для інтервального повторення. Експорт уже готовий — імпортуйте один файл і працюйте з телефона або комп'ютера.</p>
        </div>
      </div>
      <div class="deck-hero">
        <div class="panel-card deck-main">
          <div class="deck-count">${total}</div>
          <div class="deck-sub">карток · 11 підколод</div>
          <p>Кожна картка містить англійське слово, український переклад і приклад. Колода розбита за модулями, тому повторення йде разом із курсом.</p>
          <button class="btn btn-light" type="button" data-open="anki">Відкрити теку з колодою</button>
        </div>
        <div class="panel-card deck-side">
          <h3>Як імпортувати</h3>
          <ol class="steps">
            <li><b>Відкрийте Anki</b> на комп'ютері або телефоні.</li>
            <li><b>File → Import</b> і виберіть <b>b2-vocabulary.apkg</b> із відкритої теки.</li>
            <li><b>Повторюйте 10–15 хвилин</b> щодня — колода сама визначить інтервал.</li>
          </ol>
        </div>
      </div>
      <div class="panel-card deck-panel">
        <h3>Склад колоди</h3>
        <div class="deck-chips">
          ${modules.map((m) => `<span class="deck-chip"><b>${String(m.id).padStart(2, "0")}</b>${esc(m.title)} · ${m.vocabTotal}</span>`).join("")}
        </div>
      </div>
      <div class="deck-tip">
        <div class="tip-icon">${ICONS.spark}</div>
        <div><b>Навіщо це працює</b><p>Anki показує картку саме перед тим, як ви її забудете. Не намагайтеся вчити все за один день: 10 хвилин щодня кращі за годину раз на тиждень.</p></div>
      </div>`;
  }

  /* ---------------- settings ---------------- */
  function updatePlatform(update) {
    const platform = update && update.platform;
    if (platform === "win32") return "Windows";
    return platform || "ця платформа";
  }

  function updateMessage(update) {
    if (!update) return { kind: "muted", text: "Перевіряю оновлення…" };
    if (update.pending) return { kind: "ok", text: `Оновлення${update.latest ? " " + update.latest : ""} завантажено. Воно встановиться після перезапуску.` };
    if (update.error === "auth") return { kind: "error", text: "GitHub не дав доступу до релізів (можливо, вичерпано ліміт запитів)." };
    if (update.error === "offline") return { kind: "warn", text: "Немає зв'язку з GitHub. Перевірте інтернет." };
    if (update.error === "no-asset") return { kind: "warn", text: `Версія ${update.latest} є, але для ${updatePlatform(update)} ще немає готової збірки.` };
    if (update.error === "bad-response") return { kind: "error", text: "Не вдалося прочитати відповідь GitHub." };
    if (update.error && update.error.startsWith("http-")) return { kind: "error", text: `GitHub відповів помилкою ${update.error.slice(5)}.` };
    if (update.update_available) return { kind: "warn", text: `Доступна версія ${update.latest} (у вас ${update.current}).` };
    if (update.latest) return { kind: "ok", text: `У вас остання версія (${update.current}).` };
    return { kind: "muted", text: "Ще не перевірено." };
  }

  function renderSettings() {
    const root = $("#settingsRoot");
    if (!root) return;
    const settings = state.data.settings;
    const theme = document.documentElement.dataset.theme;
    const update = state.update;
    const updateInfo = updateMessage(update);
    const version = (state.data.app && state.data.app.version) || "1.1.0";
    const canInstall = update && update.update_available && update.can_install && !update.pending;
    root.innerHTML = `
      <div class="page-head">
        <div>
          <div class="eyebrow">Твій простір</div>
          <h1>Налаштування</h1>
          <p>Ім'я, тижнева ціль, тема й оновлення. Усі дані зберігаються локально — без акаунтів і хмари.</p>
        </div>
      </div>
      <div class="settings-grid">
        <form class="panel-card setting-card" id="settingsForm">
          <h3>Профіль і ціль</h3>
          <p>Ціль допомагає бачити, чи вистачає ритму. 180 хвилин на тиждень — це приблизно 3–4 сесії.</p>
          <label class="field"><span>Як до вас звертатися</span><input type="text" id="setName" maxlength="40" value="${esc(settings.name || "")}" placeholder="Наприклад, Андрію"></label>
          <label class="field"><span>Тижнева ціль, хвилин</span><input type="number" id="setGoal" min="30" max="1200" step="10" value="${Number(settings.weekly_goal) || 180}"></label>
          <label class="field"><span><input type="checkbox" id="setEasy" ${settings.easy_mode === false ? "" : "checked"}> Щадний режим (легший вхід)</span>
            <span class="small muted" style="display:block;margin-top:4px">Підказки раніше, толерантність до друкарських помилок, поступові нові слова.</span></label>
          <label class="field"><span>Швидкість озвучення</span>
            <select id="setTtsRate">${[0.75, 0.92, 1.1].map((r) => `<option value="${r}" ${Math.abs((Number(settings.tts_rate) || 0.92) - r) < 0.01 ? "selected" : ""}>${r}×</option>`).join("")}</select></label>
          <label class="field"><span>Розмір шрифту</span>
            <select id="setFontScale">
              <option value="normal" ${settings.font_scale !== "large" ? "selected" : ""}>Звичайний</option>
              <option value="large" ${settings.font_scale === "large" ? "selected" : ""}>Великий</option>
            </select></label>
          <label class="field"><span>Нових карток за сесію</span><input type="number" id="setNewLimit" min="0" max="30" step="1" value="${Number(settings.new_cards_day ?? 10)}"></label>
          <label class="field"><span>Фокус-сесія, хвилин</span>
            <select id="setFocusMinutes">${[15, 25, 50].map((n) => `<option value="${n}" ${Number(settings.focus_minutes || 25) === n ? "selected" : ""}>${n} хв</option>`).join("")}</select></label>
          <fieldset class="field days-field"><span>Дні занять на тиждень</span>
            <span class="days-row">${["Нд", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"].map((d, i) => `<label><input type="checkbox" data-weekday="${i}" ${(Array.isArray(settings.weekly_days) ? settings.weekly_days : [1, 3, 5]).includes(i) ? "checked" : ""}> ${d}</label>`).join("")}</span>
          </fieldset>
          <button class="btn btn-primary" type="submit">Зберегти</button>
        </form>

        <div class="panel-card setting-card">
          <h3>Вигляд</h3>
          <p>Тема застосовується до панелі та інтерактивного курсу.</p>
          <div class="theme-options">
            <button class="theme-card${theme === "light" ? " active" : ""}" type="button" data-theme-set="light">
              <div class="theme-preview"><div class="tp-side"></div><div class="tp-main"><i></i><i></i><i></i></div></div>
              <div class="theme-name">Світла<span>папір і тепле світло</span></div>
            </button>
            <button class="theme-card${theme === "dark" ? " active" : ""}" type="button" data-theme-set="dark">
              <div class="theme-preview"><div class="tp-side"></div><div class="tp-main"><i></i><i></i><i></i></div></div>
              <div class="theme-name">Темна<span>для вечірніх сесій</span></div>
            </button>
          </div>
        </div>

        <div class="panel-card setting-card">
          <h3>Оновлення</h3>
          <p>Версія <b>${esc(version)}</b> · ${esc(updatePlatform(update))}. Нові версії завантажуються з GitHub Releases.</p>
          <div class="update-status ${updateInfo.kind}">${esc(updateInfo.text)}</div>
          <div class="button-row">
            <button class="btn" type="button" data-act="update-check">Перевірити</button>
            ${canInstall ? `<button class="btn btn-primary" type="button" data-act="update-install">Оновити до ${esc(update.latest)}</button>` : ""}
          </div>
        </div>

        <div class="panel-card setting-card">
          <h3>Дані</h3>
          <p>Прогрес, повторення, час занять і нотатки зберігаються у <code>data/b2-app.db</code>. Бекап — це один JSON-файл: експортуйте його перед перестановкою системи або перенесенням на інший компʼютер, а потім імпортуйте тут. Перед імпортом застосунок автоматично робить знімок поточних даних.</p>
          <div class="button-row">
            <button class="btn" type="button" data-open="data">Відкрити теку даних</button>
            <a class="btn" href="/api/backup">Експортувати бекап</a>
            <button class="btn" type="button" data-act="backup-snapshot">Зробити знімок зараз</button>
          </div>
          <label class="field" style="margin-top:14px"><span>Імпортувати бекап (.json)</span>
            <input type="file" id="backupFile" accept="application/json,.json"></label>
          <p class="small muted">Файл бекапу, створений кнопкою «Експортувати бекап». Імпорт замінює прогрес, нотатки, час занять і налаштування.</p>
        </div>

        <div class="panel-card setting-card danger-card">
          <h3>Скинути прогрес</h3>
          <p>Видалить відповіді, повторення та результати тестів. Нотатки, ім'я й налаштування залишаться.</p>
          <button class="btn btn-danger" type="button" id="resetProgress">Скинути прогрес курсу</button>
        </div>
      </div>
      <p class="settings-foot">B2 English Course v${esc(version)} · Python + SQLite · працює офлайн</p>`;
  }

  async function saveSettings(form) {
    const name = $("#setName").value.trim();
    const goal = Number($("#setGoal").value) || 180;
    const easy = $("#setEasy") ? $("#setEasy").checked : true;
    const ttsRate = $("#setTtsRate") ? Number($("#setTtsRate").value) : 0.92;
    const fontScale = $("#setFontScale") ? $("#setFontScale").value : "normal";
    const newLimit = $("#setNewLimit") ? Number($("#setNewLimit").value) : 10;
    const focusMinutes = $("#setFocusMinutes") ? Number($("#setFocusMinutes").value) : 25;
    const weeklyDays = $$("[data-weekday]").filter((c) => c.checked).map((c) => Number(c.dataset.weekday));
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    try {
      const res = await api("/api/settings", { method: "POST", body: {
        name, weekly_goal: goal, easy_mode: easy, tts_rate: ttsRate, font_scale: fontScale,
        new_cards_day: newLimit, focus_minutes: focusMinutes, weekly_days: weeklyDays,
      } });
      state.data.settings = res.settings;
      resetFocusTimer();
      applyFontScale(fontScale);
      pushPrefsToCourse();
      updateChrome();
      if (state.view === "dashboard") renderDashboard();
      toast("Налаштування збережено");
    } catch (err) {
      toast(err.message || "Не вдалося зберегти", "error");
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function checkUpdates(force) {
    try {
      const update = force
        ? await api("/api/update/check", { method: "POST" })
        : await api("/api/update");
      state.update = update;
      if (state.view === "settings") renderSettings();
    } catch (err) {
      toast(err.message || "Не вдалося перевірити оновлення", "error");
    }
  }

  async function installUpdate() {
    try {
      const res = await api("/api/update/install", { method: "POST" });
      state.update = Object.assign({}, state.update || {}, {
        pending: Boolean(res.pending),
        latest: res.version || (state.update && state.update.latest),
      });
      toast(res.manual ? "Архів завантажено — відкрив теку" : `Оновлення ${res.version} завантажено. Перезапустіть застосунок.`);
      if (state.view === "settings") renderSettings();
    } catch (err) {
      toast(err.message || "Не вдалося оновити", "error");
    }
  }

  function autoUpdate(update) {
    if (!update || !update.update_available || !update.can_install || update.pending) return;
    api("/api/update/install", { method: "POST" })
      .then((res) => {
        state.update = Object.assign({}, update, { pending: Boolean(res.pending) });
        toast(`Оновлення ${res.version} завантажено. Застосується після перезапуску.`);
        if (state.view === "settings") renderSettings();
      })
      .catch(() => {});
  }

  async function makeSnapshot() {
    try {
      const res = await api("/api/backup/snapshot", { method: "POST", body: {} });
      toast(res.snapshot ? "Знімок бази збережено в data/backups" : "Знімок не вдався", res.snapshot ? undefined : "error");
    } catch (err) {
      toast(err.message || "Не вдалося зробити знімок", "error");
    }
  }

  async function importBackupFile(file) {
    if (!file) return;
    if (!confirm("Імпортувати бекап? Поточні прогрес, нотатки та налаштування буде замінено (спершу автоматично збережеться знімок).")) return;
    try {
      const payload = JSON.parse(await file.text());
      const res = await api("/api/backup/import", { method: "POST", body: payload });
      const data = await api("/api/state");
      state.data = data;
      try {
        localStorage.removeItem("b2.progress");
        localStorage.removeItem("b2.srs");
        localStorage.removeItem("b2.attempts");
        localStorage.removeItem("b2.drafts");
      } catch (e) { /* ignore */ }
      applyTheme(data.settings.theme || "light", false);
      applyFontScale(data.settings.font_scale || "normal");
      updateChrome();
      reloadCourse();
      renderSettings();
      const imp = res.imported || {};
      toast(`Бекап імпортовано: нотаток ${imp.notes ?? 0}, днів занять ${imp.studyDays ?? 0}`);
    } catch (err) {
      toast(err.message || "Не вдалося імпортувати бекап", "error");
    }
  }

  async function resetProgress() {
    if (!confirm("Скинути весь прогрес курсу? Відповіді, повторення й результати тестів буде видалено. Нотатки залишаться.")) return;
    try {
      await api("/api/course-state/reset", { method: "POST", body: {} });
      state.data.course = { progress: {}, srs: {}, attempts: {}, drafts: {}, theme: state.data.settings.theme, updatedAt: null };
      try {
        localStorage.removeItem("b2.progress");
        localStorage.removeItem("b2.srs");
        localStorage.removeItem("b2.attempts");
        localStorage.removeItem("b2.drafts");
      } catch (e) { /* ignore */ }
      const frame = $("#courseFrame");
      if (frame) {
        frame.dataset.src = "";
        try { frame.contentWindow.location.reload(); } catch (e) { /* ignore */ }
      }
      updateChrome();
      renderSettings();
      toast("Прогрес скинуто");
    } catch (err) {
      toast(err.message || "Не вдалося скинути прогрес", "error");
    }
  }

  /* ---------------- focus timer (Pomodoro) ---------------- */
  const focus = { left: 25 * 60, running: false, timer: null };
  function focusTotalSeconds() {
    const mins = state.data ? Number(state.data.settings.focus_minutes || 25) : 25;
    return Math.max(5, Math.min(90, mins || 25)) * 60;
  }
  function renderFocus() {
    const el = $("#focusBtn");
    if (!el) return;
    const mm = String(Math.floor(focus.left / 60)).padStart(2, "0");
    const ss = String(focus.left % 60).padStart(2, "0");
    el.textContent = `⏱ ${mm}:${ss}`;
    el.classList.toggle("running", focus.running);
    el.title = focus.running ? "Пауза (клік) · скинути — подвійний клік" : "Старт фокус-сесії (клік) · скинути — подвійний клік";
  }
  function resetFocusTimer() {
    focus.running = false;
    if (focus.timer) { clearInterval(focus.timer); focus.timer = null; }
    focus.left = focusTotalSeconds();
    renderFocus();
  }
  function toggleFocus() {
    if (focus.running) {
      focus.running = false;
      if (focus.timer) { clearInterval(focus.timer); focus.timer = null; }
      renderFocus();
      return;
    }
    if (focus.left <= 0) focus.left = focusTotalSeconds();
    focus.running = true;
    focus.timer = setInterval(() => {
      focus.left -= 1;
      renderFocus();
      if (focus.left <= 0) {
        focus.running = false;
        clearInterval(focus.timer); focus.timer = null;
        focus.left = 0;
        renderFocus();
        toast("Фокус-сесія завершена. Гарна робота — перепочиньте трохи.");
      }
    }, 1000);
    renderFocus();
  }

  /* ---------------- global search (Ctrl+K) ---------------- */
  let searchTimer = null;
  function openSearch() {
    const overlay = $("#searchOverlay");
    if (!overlay) return;
    overlay.hidden = false;
    const input = $("#searchInput");
    if (input) { input.value = ""; input.focus(); }
    renderSearchResults([]);
  }
  function closeSearch() {
    const overlay = $("#searchOverlay");
    if (overlay) overlay.hidden = true;
  }
  function renderSearchResults(results) {
    const box = $("#searchResults");
    if (!box) return;
    if (!results.length) {
      box.innerHTML = `<p class="small muted">Введіть щонайменше 2 символи: назву теми, граматичне правило чи слово.</p>`;
      return;
    }
    box.innerHTML = results.map((r) => `
      <button type="button" class="search-item" data-search-hash="${esc(r.hash || "#/")}">
        <b>${esc(r.title || "")}</b><span>${esc(r.label || "")}</span>
        <span class="small muted">${esc(String(r.text || "").slice(0, 160))}</span>
      </button>`).join("");
  }
  async function runSearch(query) {
    if (query.trim().length < 2) { renderSearchResults([]); return; }
    try {
      const res = await api(`/api/search?q=${encodeURIComponent(query.trim())}`);
      renderSearchResults(res.results || []);
    } catch (e) {
      renderSearchResults([]);
    }
  }

  /* ---------------- navigation ---------------- */
  function isStudyView() {
    return state.view === "course" || state.view === "pdf";
  }

  function updateNavActive() {
    const view = state.view;
    const specialHashes = new Set(["#/review", "#/errors"]);
    $$(".nav-item").forEach((btn) => {
      let active = false;
      if (view === "course" && btn.dataset.view === "course") {
        active = btn.dataset.hash ? btn.dataset.hash === state.courseHash : !specialHashes.has(state.courseHash);
      } else if (view !== "course") {
        active = btn.dataset.view === view && !btn.dataset.hash;
      }
      btn.classList.toggle("active", active);
    });
    $("#crumbTitle").textContent = view === "course" && state.courseHash === "#/review"
      ? VIEW_TITLES.review
      : view === "course" && state.courseHash === "#/errors"
        ? VIEW_TITLES.errors
        : VIEW_TITLES[view];
  }

  function navigate(view, options = {}) {
    flushStudy();
    if (view === "review") { view = "course"; options.hash = "#/review"; }
    if (!VIEW_TITLES[view] || view === "review") view = "dashboard";
    if (options.hash) state.courseHash = options.hash;
    if (view === "course" && !state.courseHash) state.courseHash = "#/";
    state.view = view;
    document.body.dataset.view = view;

    $$(".view").forEach((el) => el.classList.toggle("active", el.id === "view-" + view));
    updateNavActive();

    if (view === "dashboard") renderDashboard();
    else if (view === "course") openCourse(state.courseHash);
    else if (view === "notes") renderNotes();
    else if (view === "anki") renderAnki();
    else if (view === "settings") renderSettings();

    if (!options.silent) {
      window.scrollTo({ top: 0, behavior: "auto" });
      const lastView = view === "course" && state.courseHash === "#/review" ? "review" : view;
      const payload = { last_view: lastView };
      if (view === "course") payload.last_hash = state.courseHash || "#/";
      api("/api/settings", { method: "POST", body: payload }).catch(() => {});
    }

    if (isStudyView()) state.lastTick = Date.now();
  }

  function openCourse(hash) {
    const target = hash || "#/";
    state.courseHash = target;
    try { localStorage.setItem("b2.hub.courseHash", target); } catch (e) { /* ignore */ }
    const frame = $("#courseFrame");
    if (!frame) return;
    const src = "/course?embed=1" + target;
    if (frame.dataset.src !== src) {
      frame.dataset.src = src;
      frame.src = src;
    }
  }

  function reloadCourse() {
    const frame = $("#courseFrame");
    if (!frame) return;
    frame.dataset.src = "";
    openCourse(state.courseHash || "#/");
  }

  /* ---------------- study time ---------------- */
  function sendStudy(seconds) {
    if (!seconds || seconds < 1) return;
    api("/api/session", { method: "POST", body: { seconds } })
      .then((res) => {
        if (res.study) state.data.study = res.study;
        updateChrome();
      })
      .catch(() => {});
  }

  function studyTick() {
    if (!isStudyView() || !state.lastTick) return;
    if (document.visibilityState !== "visible") {
      state.lastTick = Date.now();
      return;
    }
    const seconds = Math.round((Date.now() - state.lastTick) / 1000);
    if (seconds >= 12) {
      state.lastTick = Date.now();
      sendStudy(seconds);
    }
  }

  function flushStudy() {
    if (!isStudyView() || !state.lastTick) {
      state.lastTick = null;
      return;
    }
    const seconds = Math.round((Date.now() - state.lastTick) / 1000);
    state.lastTick = null;
    if (seconds >= 2) sendStudy(seconds);
  }

  function flushOnExit() {
    if (!isStudyView() || !state.lastTick) return;
    const seconds = Math.round((Date.now() - state.lastTick) / 1000);
    state.lastTick = null;
    if (seconds < 2) return;
    try {
      const body = new Blob([JSON.stringify({ seconds })], { type: "application/json" });
      navigator.sendBeacon("/api/session", body);
    } catch (e) { /* ignore */ }
  }

  /* ---------------- events ---------------- */
  function onClick(event) {
    const nav = event.target.closest(".nav-item[data-view]");
    if (nav) {
      event.preventDefault();
      const hash = nav.dataset.hash || (nav.dataset.view === "course" ? "#/" : undefined);
      navigate(nav.dataset.view, { hash });
      return;
    }

    const openCourseBtn = event.target.closest("[data-open-course]");
    if (openCourseBtn) {
      event.preventDefault();
      navigate("course", { hash: openCourseBtn.dataset.openCourse });
      return;
    }

    const courseHashBtn = event.target.closest("[data-course-hash]");
    if (courseHashBtn) {
      event.preventDefault();
      navigate("course", { hash: courseHashBtn.dataset.courseHash });
      return;
    }

    const goto = event.target.closest("[data-goto-view]");
    if (goto) {
      event.preventDefault();
      navigate(goto.dataset.gotoView);
      return;
    }

    const opener = event.target.closest("[data-open]");
    if (opener) {
      event.preventDefault();
      const target = opener.dataset.open;
      api("/api/open", { method: "POST", body: { target } })
        .then(() => toast(target === "anki" ? "Відкриваю теку з колодою" : "Відкриваю…"))
        .catch((err) => toast(err.message || "Не вдалося відкрити", "error"));
      return;
    }

    const themeCard = event.target.closest("[data-theme-set]");
    if (themeCard) {
      event.preventDefault();
      applyTheme(themeCard.dataset.themeSet, true);
      renderSettings();
      return;
    }

    if (event.target.closest('[data-act="reload-course"]')) {
      event.preventDefault();
      reloadCourse();
      return;
    }

    if (event.target.closest('[data-act="update-check"]')) {
      event.preventDefault();
      checkUpdates(true);
      return;
    }

    if (event.target.closest('[data-act="backup-snapshot"]')) {
      event.preventDefault();
      makeSnapshot();
      return;
    }

    const searchItem = event.target.closest("[data-search-hash]");
    if (searchItem) {
      event.preventDefault();
      closeSearch();
      navigate("course", { hash: searchItem.dataset.searchHash });
      return;
    }

    if (event.target.closest('[data-act="update-install"]')) {
      event.preventDefault();
      installUpdate();
      return;
    }

    const edit = event.target.closest("[data-note-edit]");
    if (edit) {
      event.preventDefault();
      state.editingNoteId = Number(edit.dataset.noteEdit);
      renderNotes();
      return;
    }

    const del = event.target.closest("[data-note-delete]");
    if (del) {
      event.preventDefault();
      deleteNote(Number(del.dataset.noteDelete));
      return;
    }

    if (event.target.closest("#noteCancel")) {
      event.preventDefault();
      resetNoteForm();
      return;
    }

    if (event.target.closest("#resetProgress")) {
      event.preventDefault();
      resetProgress();
    }
  }

  function onSubmit(event) {
    if (event.target.id === "noteForm") {
      event.preventDefault();
      saveNote(event.target);
    } else if (event.target.id === "settingsForm") {
      event.preventDefault();
      saveSettings(event.target);
    }
  }

  function onInput(event) {
    if (event.target.id === "noteSearch") {
      state.noteQuery = event.target.value;
      filterNotes();
    } else if (event.target.id === "searchInput") {
      const q = event.target.value;
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(() => runSearch(q), 180);
    }
  }

  function onChange(event) {
    if (event.target.id === "backupFile" && event.target.files && event.target.files[0]) {
      importBackupFile(event.target.files[0]);
      event.target.value = "";
    }
  }

  async function refreshAll() {
    try {
      const data = await api("/api/state");
      state.data = data;
      updateChrome();
      if (state.view === "dashboard") renderDashboard();
      else if (state.view === "settings") renderSettings();
      toast("Дані оновлено");
    } catch (err) {
      toast(err.message || "Не вдалося оновити", "error");
    }
  }

  function bind() {
    document.addEventListener("click", onClick);
    document.addEventListener("submit", onSubmit);
    document.addEventListener("input", onInput);
    document.addEventListener("change", onChange);
    const searchBtn = $("#searchBtn");
    if (searchBtn) searchBtn.addEventListener("click", openSearch);
    const searchOverlay = $("#searchOverlay");
    if (searchOverlay) {
      searchOverlay.addEventListener("click", (e) => { if (e.target === searchOverlay) closeSearch(); });
    }
    const focusBtn = $("#focusBtn");
    if (focusBtn) {
      focusBtn.addEventListener("click", toggleFocus);
      focusBtn.addEventListener("dblclick", resetFocusTimer);
    }
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openSearch();
      } else if (e.key === "Escape") {
        closeSearch();
      }
    });
    $("#refreshBtn").addEventListener("click", refreshAll);
    $("#themeBtn").addEventListener("click", () => {
      applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark", true);
      if (state.view === "settings") renderSettings();
    });

    setInterval(studyTick, 15000);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flushStudy();
      else if (isStudyView()) state.lastTick = Date.now();
    });
    window.addEventListener("beforeunload", flushOnExit);

    const courseFrame = $("#courseFrame");
    if (courseFrame) {
      courseFrame.addEventListener("load", () => {
        try {
          courseFrame.contentWindow.postMessage({
            type: "b2:theme",
            theme: document.documentElement.dataset.theme || "light",
          }, "*");
          pushPrefsToCourse();
        } catch (e) { /* ignore */ }
      });
    }

    window.addEventListener("message", async (event) => {
      if (event.origin !== location.origin) return;
      if (event.data && event.data.type === "b2:location" && typeof event.data.hash === "string") {
        const hash = event.data.hash;
        if (!/^#(?:\/[A-Za-z0-9_\-/]*)?$/.test(hash) || hash === state.courseHash) return;
        state.courseHash = hash;
        try { localStorage.setItem("b2.hub.courseHash", hash); } catch (e) { /* ignore */ }
        updateNavActive();
        api("/api/settings", {
          method: "POST",
          body: { last_view: hash === "#/review" ? "review" : "course", last_hash: hash },
        }).catch(() => {});
        return;
      }
      if (!event.data || event.data.type !== "b2:course-state") return;
      try {
        const course = await api("/api/course-state");
        state.data.course = course;
        if (course.theme && course.theme !== document.documentElement.dataset.theme) {
          applyTheme(course.theme, false);
          state.data.settings.theme = course.theme;
        }
        updateChrome();
        if (state.view === "dashboard") renderDashboard();
      } catch (e) { /* ignore */ }
    });
  }

  /* ---------------- boot ---------------- */
  async function boot() {
    try {
      const [data, meta] = await Promise.all([api("/api/state"), api("/api/meta")]);
      state.data = data;
      state.meta = meta;
      const pdfInfo = $("#pdfPageInfo");
      if (pdfInfo && meta.pdfPages) pdfInfo.textContent = `${meta.pdfPages} сторінок · A4`;
      applyTheme(data.settings.theme || "light", false);
      applyFontScale(data.settings.font_scale || "normal");
      updateChrome();
      resetFocusTimer();
      bind();

      let storedHash = "#/";
      try { storedHash = localStorage.getItem("b2.hub.courseHash") || "#/"; } catch (e) { /* ignore */ }
      const savedHash = typeof data.settings.last_hash === "string" && /^#(?:\/[A-Za-z0-9_\-/]*)?$/.test(data.settings.last_hash)
        ? data.settings.last_hash
        : "";
      const resumeHash = savedHash || storedHash || "#/";
      const last = data.settings.last_view;
      if (last === "review") navigate("course", { hash: "#/review", silent: true });
      else if (last === "course") navigate("course", { hash: resumeHash, silent: true });
      else if (last && last !== "dashboard" && VIEW_TITLES[last]) navigate(last, { silent: true });
      else navigate("dashboard", { silent: true });

      api("/api/update")
        .then((update) => {
          state.update = update;
          autoUpdate(update);
          if (state.view === "settings") renderSettings();
        })
        .catch(() => {});

      setTimeout(() => $("#boot").classList.add("hide"), 280);
    } catch (err) {
      $("#boot").innerHTML = `<div class="boot-mark">B2</div>
        <div class="boot-error">Не вдалося запустити застосунок.<br>${esc(err.message)}<br><br>Перевірте, чи запущено <code>app.py</code>, і перезавантажте вікно.</div>`;
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
