// theme.js — Loaded with defer. DOM is guaranteed to exist.
// Purpose: Theme toggle logic and icon state management.
// Depends on: theme-init.js having already set data-bs-theme on <html>.

function toggleTheme() {
    const current = document.documentElement.getAttribute('data-bs-theme');
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-bs-theme', next);
    localStorage.setItem('theme', next);
    updateThemeIcon(next);
}

function updateThemeIcon(theme) {
    const icon = document.getElementById('theme-icon');
    if (icon) {
        icon.className = theme === 'dark' ? 'bi bi-sun' : 'bi bi-moon-stars';
    }
}

// Wire up toggle button — no inline onclick
document.addEventListener('DOMContentLoaded', () => {
    const btn = document.getElementById('theme-toggle');
    if (btn) {
        btn.addEventListener('click', toggleTheme);
    }

    // Sync icon with the theme already applied by theme-init.js
    const current = document.documentElement.getAttribute('data-bs-theme');
    updateThemeIcon(current);
});
