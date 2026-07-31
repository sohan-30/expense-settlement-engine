// dashboard.js — Dashboard page interactions
// Scope: Create Group modal only (AJAX is justified: card appears inline, no reload)
// All other dashboard actions use standard form POSTs per project convention.

(function () {
    'use strict';

    const modal = document.getElementById('createGroupModal');
    const nameInput = document.getElementById('group-name-input');
    const submitBtn = document.getElementById('create-group-submit');
    const spinner = document.getElementById('create-group-spinner');
    const errorBox = document.getElementById('create-group-error');
    const grid = document.getElementById('groups-grid');

    if (!modal) return; // Guard — only runs on dashboard page

    // ── Reset modal state on close ────────────────────────────────────────────
    modal.addEventListener('hidden.bs.modal', () => {
        nameInput.value = '';
        hideError();
        setLoading(false);
    });

    // ── Focus input on open ───────────────────────────────────────────────────
    modal.addEventListener('shown.bs.modal', () => {
        nameInput.focus();
    });

    // ── Submit on Enter key ───────────────────────────────────────────────────
    nameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') submitBtn.click();
    });

    // ── Create Group ──────────────────────────────────────────────────────────
    submitBtn.addEventListener('click', async () => {
        const name = nameInput.value.trim();

        if (!name) {
            showError('Group name is required.');
            nameInput.focus();
            return;
        }

        setLoading(true);
        hideError();

        try {
            const response = await fetch('/groups', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                },
                body: JSON.stringify({ name }),
                credentials: 'same-origin',
            });

            const data = await response.json();

            if (!response.ok) {
                showError(data?.error?.message || 'Failed to create group.');
                setLoading(false);
                return;
            }

            // Close modal and inject new card
            bootstrap.Modal.getInstance(modal).hide();
            prependGroupCard(data.group);
            showToast(`Group "${data.group.name}" created!`, 'success');

        } catch (err) {
            showError('Network error. Please try again.');
            setLoading(false);
        }
    });

    // ── DOM helpers ───────────────────────────────────────────────────────────

    function setLoading(isLoading) {
        submitBtn.disabled = isLoading;
        spinner.classList.toggle('d-none', !isLoading);
    }

    function showError(message) {
        errorBox.textContent = message;
        errorBox.classList.remove('d-none');
    }

    function hideError() {
        errorBox.textContent = '';
        errorBox.classList.add('d-none');
    }

    /**
     * Mirrors views/partials/group-card.ejs.
     *
     * This client-side renderer exists so newly created groups
     * can appear instantly without reloading the dashboard.
     *
     * If the server-side partial changes, keep this function
     * synchronized.
     */
    function prependGroupCard(group) {
        if (!grid) {
            // Empty state is currently shown — simplest correct solution
            window.location.reload();
            return;
        }

        const col = document.createElement('div');
        col.className = 'col';
        col.id = `group-card-${group.id}`;

        // Determine badge based on role (creator is always owner)
        const roleBadgeClass = 'bg-primary';
        const roleLabel = 'Owner';

        col.innerHTML = `
            <a href="/groups/${group.id}" class="text-decoration-none">
                <div class="card h-100 border-secondary-subtle group-card">
                    <div class="card-body d-flex flex-column">
                        <div class="d-flex justify-content-between align-items-start mb-2">
                            <h5 class="card-title mb-0 text-truncate me-2" title="${escapeHtml(group.name)}">
                                ${escapeHtml(group.name)}
                            </h5>
                            <span class="badge ${roleBadgeClass} flex-shrink-0" title="RBAC: Owner / Admin / Member">
                                ${roleLabel}
                            </span>
                        </div>
                        <p class="card-text text-muted small mt-auto mb-0">
                            <i class="bi bi-calendar3 me-1"></i>
                            Created <span class="relative-time"
                                          data-timestamp="${new Date(group.created_at).toISOString()}"
                                          title="${new Date(group.created_at).toISOString()}">
                                just now
                            </span>
                        </p>
                    </div>
                    <div class="card-footer border-secondary-subtle text-muted small">
                        <i class="bi bi-arrow-right-short"></i> View group
                    </div>
                </div>
            </a>`;

        grid.insertBefore(col, grid.firstChild);

        // Update the group count in the header
        const countEl = document.getElementById('group-count');
        const pluralEl = document.getElementById('group-count-plural');
        if (countEl) {
            const count = document.querySelectorAll('[id^="group-card-"]').length;
            countEl.textContent = count;
            if (pluralEl) pluralEl.textContent = count === 1 ? '' : 's';
        }
    }

    function escapeHtml(text) {
        return String(text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

})();
