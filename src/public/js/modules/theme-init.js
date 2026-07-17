// theme-init.js — Runs synchronously in <head>, BEFORE paint, BEFORE DOM is ready.
// Purpose: Apply the saved (or default dark) theme instantly to prevent FOUC.
// Rule: NO DOM queries, NO event listeners, NO functions. Only one thing happens here.
(function () {
    const saved = localStorage.getItem('theme') ?? 'dark';
    document.documentElement.setAttribute('data-bs-theme', saved);
})();
