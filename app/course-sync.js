/* Bridges the interactive course (localStorage) with the desktop app (SQLite). */
(function () {
  "use strict";

  var PROGRESS_KEY = "b2.progress";
  var SRS_KEY = "b2.srs";
  var ATTEMPTS_KEY = "b2.attempts";
  var DRAFTS_KEY = "b2.drafts";
  var PREFS_KEY = "b2.prefs";
  var THEME_KEY = "b2.theme";

  function parse(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function save(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      /* private mode */
    }
  }

  function mergeProgress(first, second) {
    var merged = {};
    [first, second].forEach(function (source) {
      if (!source || typeof source !== "object") return;
      Object.keys(source).forEach(function (module) {
        var values = source[module];
        if (!values || typeof values !== "object") return;
        var target = merged[module] || (merged[module] = {});
        Object.keys(values).forEach(function (key) {
          var next = values[key];
          var current = target[key];
          if (typeof next === "number") {
            target[key] = typeof current === "number" ? Math.max(current, next) : next;
          } else {
            target[key] = (next || current) ? 1 : 0;
          }
        });
      });
    });
    return merged;
  }

  function srsScore(card) {
    return [
      Number(card && card.seen) || 0,
      Number(card && card.last) || 0,
      Number(card && card.box) || 0
    ];
  }

  function mergeSrs(first, second) {
    var merged = {};
    [first, second].forEach(function (source) {
      if (!source || typeof source !== "object") return;
      Object.keys(source).forEach(function (key) {
        var next = source[key];
        if (!next || typeof next !== "object") return;
        var current = merged[key];
        if (!current) {
          merged[key] = next;
          return;
        }
        var a = srsScore(next);
        var b = srsScore(current);
        var better = a[0] > b[0] ||
          (a[0] === b[0] && a[1] > b[1]) ||
          (a[0] === b[0] && a[1] === b[1] && a[2] >= b[2]);
        if (better) merged[key] = next;
      });
    });
    return merged;
  }

  function mergeAttempts(first, second) {
    var merged = {};
    [first, second].forEach(function (source) {
      if (!source || typeof source !== "object") return;
      Object.keys(source).forEach(function (key) {
        var next = source[key];
        if (!next || typeof next !== "object") return;
        var current = merged[key] || {};
        merged[key] = {
          tries: Math.max(Number(current.tries) || 0, Number(next.tries) || 0),
          wrong: Math.max(Number(current.wrong) || 0, Number(next.wrong) || 0),
          done: Boolean(current.done || next.done),
          firstTry: Boolean(current.firstTry || next.firstTry),
          last: Math.max(Number(current.last) || 0, Number(next.last) || 0)
        };
      });
    });
    return merged;
  }

  function mergeDrafts(first, second) {
    var merged = {};
    [first, second].forEach(function (source) {
      if (!source || typeof source !== "object") return;
      Object.keys(source).forEach(function (key) {
        var next = source[key];
        if (!next || typeof next !== "object") return;
        var current = merged[key];
        if (!current || (Number(next.updated) || 0) >= (Number(current.updated) || 0)) merged[key] = next;
      });
    });
    return merged;
  }

  var server = window.__B2_STATE__ || {};
  var localProgress = parse(PROGRESS_KEY, {});
  var localSrs = parse(SRS_KEY, {});
  var mergedProgress = mergeProgress(server.progress || {}, localProgress);
  var mergedSrs = mergeSrs(server.srs || {}, localSrs);
  var mergedAttempts = mergeAttempts(server.attempts || {}, parse(ATTEMPTS_KEY, {}));
  var mergedDrafts = mergeDrafts(server.drafts || {}, parse(DRAFTS_KEY, {}));
  var localPrefs = parse(PREFS_KEY, {});
  var mergedPrefs = Object.assign({ easy: true, ttsRate: 0.92, fontScale: "normal", newLimit: 10 },
    localPrefs, server.prefs || {});
  var theme = server.theme || parse(THEME_KEY, null) || "light";

  save(PROGRESS_KEY, mergedProgress);
  save(SRS_KEY, mergedSrs);
  save(ATTEMPTS_KEY, mergedAttempts);
  save(DRAFTS_KEY, mergedDrafts);
  save(PREFS_KEY, mergedPrefs);
  save(THEME_KEY, theme);

  var timer = null;
  var forceNext = false;

  function collect() {
    return {
      progress: parse(PROGRESS_KEY, {}),
      srs: parse(SRS_KEY, {}),
      attempts: parse(ATTEMPTS_KEY, {}),
      drafts: parse(DRAFTS_KEY, {}),
      prefs: parse(PREFS_KEY, {}),
      theme: parse(THEME_KEY, "light")
    };
  }

  function push(force) {
    if (force) forceNext = true;
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () {
      var body = collect();
      if (forceNext) {
        body.force = true;
        forceNext = false;
      }
      fetch("/api/course-state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        keepalive: true
      })
        .then(function (res) { return res.json(); })
        .then(function () {
          try {
            if (window.parent && window.parent !== window) {
              window.parent.postMessage({ type: "b2:course-state" }, "*");
            }
          } catch (e) { /* ignore */ }
        })
        .catch(function () { /* offline: localStorage still works */ });
    }, 350);
  }

  window.__b2Sync = function (force) { push(Boolean(force)); };

  var hasLocal = Object.keys(localProgress).length > 0 || Object.keys(localSrs).length > 0 ||
    Object.keys(parse(ATTEMPTS_KEY, {})).length > 0 || Object.keys(parse(DRAFTS_KEY, {})).length > 0;
  if (hasLocal) push(false);

  window.addEventListener("pagehide", function () {
    try {
      if (localStorage.getItem(PROGRESS_KEY) === null && !forceNext) return;
      var body = collect();
      if (forceNext) body.force = true;
      var blob = new Blob([JSON.stringify(body)], { type: "application/json" });
      if (navigator.sendBeacon) navigator.sendBeacon("/api/course-state", blob);
    } catch (e) { /* ignore */ }
  });
})();
