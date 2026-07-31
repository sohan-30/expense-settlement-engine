// app.js - Global initializations and utilities

/**
 * Format paise to formatted Rupees (e.g. 150000 -> "₹1,500.00")
 * @param {number} paiseAmount 
 * @returns {string} Formatted currency string
 */
function formatPaise(paiseAmount) {
    if (paiseAmount == null) return '₹0.00';
    const rupees = paiseAmount / 100;
    return new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR'
    }).format(rupees);
}

/**
 * Format ISO date string to relative time (e.g. "2 days ago")
 * @param {string} isoString 
 * @returns {string} Relative time string
 */
function formatRelativeTime(isoString) {
    if (!isoString) return '';
    const date = new Date(isoString);
    const now = new Date();
    const diffMs = now - date;
    const diffSec = Math.round(diffMs / 1000);
    const diffMin = Math.round(diffSec / 60);
    const diffHour = Math.round(diffMin / 60);
    const diffDay = Math.round(diffHour / 24);

    if (diffSec < 60) return 'just now';
    if (diffMin < 60) return `${diffMin} min ago`;
    if (diffHour < 24) return `${diffHour} hr ago`;
    if (diffDay === 1) return 'yesterday';
    if (diffDay < 7) return `${diffDay} days ago`;
    
    return date.toLocaleDateString();
}

/**
 * Show a Bootstrap Toast notification
 * @param {string} message The message to display
 * @param {string} type 'success', 'danger', 'warning', 'info'
 */
function showToast(message, type = 'success') {
    const container = document.getElementById('toastContainer');
    const template = document.getElementById('toast-template');
    
    if (!container || !template) {
        console.error('Toast container or template not found');
        return;
    }

    const clone = template.content.cloneNode(true);
    const toastEl = clone.querySelector('.toast');
    const messageEl = clone.querySelector('#toast-message');
    
    // Set type
    toastEl.className = `toast align-items-center text-bg-${type} border-0 mb-2`;
    
    // Set message
    messageEl.textContent = message;
    
    container.appendChild(toastEl);
    
    // Initialize and show toast
    const toast = new bootstrap.Toast(toastEl, { delay: 4000 });
    toast.show();
    
    // Remove from DOM after hidden
    toastEl.addEventListener('hidden.bs.toast', () => {
        toastEl.remove();
    });
}

/**
 * Initialize relative timestamps globally.
 * Any element with class="relative-time" and data-timestamp="<ISO string>"
 * will have its text content replaced with a human-readable relative string.
 * The title attribute (set server-side) preserves the exact timestamp on hover.
 */
document.addEventListener('DOMContentLoaded', () => {
    // Relative timestamp formatting
    document.querySelectorAll('.relative-time[data-timestamp]').forEach((el) => {
        el.textContent = formatRelativeTime(el.dataset.timestamp);
    });

    // Pending toast: shown after a page reload triggered by an AJAX action
    // (expense add, payment record, member add).
    // The action stores { message, type } in sessionStorage before reloading;
    // we consume it exactly once here so it doesn't linger across navigations.
    const pendingToastRaw = sessionStorage.getItem('pendingToast');
    if (pendingToastRaw) {
        sessionStorage.removeItem('pendingToast'); // clear immediately — show once only
        try {
            const { message, type } = JSON.parse(pendingToastRaw);
            if (message) showToast(message, type || 'success');
        } catch (_) { /* malformed JSON — ignore */ }
    }
});

