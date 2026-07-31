// group.js — Group detail page interactions.
// Scope: Members tab — Add Member (with email autocomplete), Remove Member, Change Role.
//
// AJAX policy:
//   - Email autocomplete: AJAX-justified (real-time search while typing).
//   - Add/Remove/Role change: AJAX-justified (instant DOM update without reload).
//
// All values needing server-side data are passed via window.__GROUP_ID__ etc.
// (set in group/index.ejs) — avoids embedding data in HTML attributes.

(function () {
    'use strict';

    const container = document.getElementById('groupTabContent');
    if (!container) return; // Guard: only run on group detail page

    const GROUP_ID      = container.dataset.groupId;
    const CURRENT_ROLE  = container.dataset.currentRole;
    const CURRENT_UID   = container.dataset.currentUid;

    // ─────────────────────────────────────────────────────────────────────────
    // 0. Edit Group Name (Available on all tabs)
    // ─────────────────────────────────────────────────────────────────────────

    const editGroupModal = document.getElementById('editGroupModal');
    const editGroupSubmit = document.getElementById('edit-group-submit');
    const editGroupNameInput = document.getElementById('edit-group-name');
    const editGroupSpinner = document.getElementById('edit-group-spinner');
    const editGroupError = document.getElementById('edit-group-error');
    const groupNameDisplay = document.getElementById('group-name-display');

    if (editGroupSubmit && editGroupModal) {
        editGroupSubmit.addEventListener('click', async () => {
            const newName = editGroupNameInput?.value.trim();

            // Client-side validation — show inline error, don't submit
            if (!newName) {
                if (editGroupError) {
                    editGroupError.textContent = 'Group name is required. Please enter a name before saving.';
                    editGroupError.classList.remove('d-none');
                }
                editGroupNameInput?.focus();
                return;
            }

            editGroupSubmit.disabled = true;
            editGroupSpinner?.classList.remove('d-none');
            editGroupError?.classList.add('d-none');

            try {
                const res = await fetch(`/groups/${GROUP_ID}`, {
                    method: 'PATCH',
                    headers: {
                        'Content-Type': 'application/json',
                        'Accept': 'application/json',
                    },
                    credentials: 'same-origin',
                    body: JSON.stringify({ name: newName }),
                });

                const data = await res.json();

                if (!res.ok) {
                    editGroupError.textContent = data?.error?.message || 'Failed to update group name.';
                    editGroupError.classList.remove('d-none');
                    editGroupSubmit.disabled = false;
                    editGroupSpinner?.classList.add('d-none');
                    return;
                }

                // Update DOM directly without reload
                if (groupNameDisplay) {
                    groupNameDisplay.textContent = newName;
                }
                
                // Update breadcrumb
                const activeBreadcrumb = document.querySelector('.breadcrumb-item.active');
                if (activeBreadcrumb) {
                    activeBreadcrumb.textContent = newName;
                }

                bootstrap.Modal.getInstance(editGroupModal)?.hide();
                showToast('Group name updated!', 'success');
                
                // Reset state
                editGroupSubmit.disabled = false;
                editGroupSpinner?.classList.add('d-none');

            } catch (err) {
                editGroupError.textContent = 'Network error. Please try again.';
                editGroupError.classList.remove('d-none');
                editGroupSubmit.disabled = false;
                editGroupSpinner?.classList.add('d-none');
            }
        });

        // Focus input + clear any prior error when modal opens
        editGroupModal.addEventListener('shown.bs.modal', () => {
            editGroupNameInput?.focus();
            editGroupError?.classList.add('d-none');
        });

        // Clear error as the user types
        editGroupNameInput?.addEventListener('input', () => {
            editGroupError?.classList.add('d-none');
        });
    }

    // ── Guard: The following features only run on the Members tab ─────────────
    const membersTable = document.getElementById('members-table');
    if (!membersTable) return;

    // ─────────────────────────────────────────────────────────────────────────
    // 1. Role Change (inline <select> on each non-owner row)
    // ─────────────────────────────────────────────────────────────────────────

    document.querySelectorAll('.role-select').forEach((select) => {
        const originalValue = select.value;

        select.addEventListener('change', async () => {
            const userId  = select.dataset.userId;
            const newRole = select.value;

            try {
                const res = await fetch(`/groups/${GROUP_ID}/members/${userId}`, {
                    method: 'PATCH',
                    headers: {
                        'Content-Type': 'application/json',
                        'Accept': 'application/json',
                    },
                    credentials: 'same-origin',
                    body: JSON.stringify({ role: newRole }),
                });

                if (!res.ok) {
                    const data = await res.json();
                    showToast(data?.error?.message || 'Failed to update role.', 'danger');
                    select.value = originalValue; // revert
                    return;
                }

                showToast(`Role updated to ${newRole}.`, 'success');

            } catch (err) {
                showToast('Network error. Please try again.', 'danger');
                select.value = originalValue;
            }
        });
    });

    // ─────────────────────────────────────────────────────────────────────────
    // 2. Remove Member
    // ─────────────────────────────────────────────────────────────────────────

    const removeMemberModal  = document.getElementById('removeMemberModal');
    const removeMemberName   = document.getElementById('remove-member-name');
    const removeMemberBtn    = document.getElementById('remove-member-confirm');
    const removeMemberSpinner = document.getElementById('remove-member-spinner');

    let pendingRemoveUserId   = null;

    // Populate confirmation modal when Remove button is clicked
    document.querySelectorAll('.remove-member-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            pendingRemoveUserId = btn.dataset.userId;
            if (removeMemberName) {
                removeMemberName.textContent = btn.dataset.userName;
            }
        });
    });

    if (removeMemberBtn) {
        removeMemberBtn.addEventListener('click', async () => {
            if (!pendingRemoveUserId) return;

            removeMemberBtn.disabled = true;
            removeMemberSpinner?.classList.remove('d-none');

            try {
                const res = await fetch(`/groups/${GROUP_ID}/members/${pendingRemoveUserId}`, {
                    method: 'DELETE',
                    headers: { 'Accept': 'application/json' },
                    credentials: 'same-origin',
                });

                if (!res.ok) {
                    const data = await res.json();
                    bootstrap.Modal.getInstance(removeMemberModal)?.hide();
                    showToast(data?.error?.message || 'Failed to remove member.', 'danger');
                    return;
                }

                // Remove the row from the DOM
                const row = document.getElementById(`member-row-${pendingRemoveUserId}`);
                if (row) row.remove();

                bootstrap.Modal.getInstance(removeMemberModal)?.hide();
                showToast('Member removed.', 'success');

            } catch (err) {
                bootstrap.Modal.getInstance(removeMemberModal)?.hide();
                showToast('Network error. Please try again.', 'danger');
            } finally {
                removeMemberBtn.disabled = false;
                removeMemberSpinner?.classList.add('d-none');
                pendingRemoveUserId = null;
            }
        });
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 3. Add Member — Email Autocomplete + Form Submission
    // ─────────────────────────────────────────────────────────────────────────

    const addMemberModal   = document.getElementById('addMemberModal');
    const emailInput       = document.getElementById('add-member-email');
    const autocompleteBox  = document.getElementById('email-autocomplete-results');
    const userIdInput      = document.getElementById('add-member-user-id');
    const roleSelect       = document.getElementById('add-member-role');
    const submitBtn        = document.getElementById('add-member-submit');
    const submitSpinner    = document.getElementById('add-member-spinner');
    const errorBox         = document.getElementById('add-member-error');

    if (!addMemberModal) return;

    let autocompleteDebounce = null;

    // ── Email autocomplete ────────────────────────────────────────────────────
    if (emailInput) {
        emailInput.addEventListener('input', () => {
            clearTimeout(autocompleteDebounce);
            userIdInput.value = ''; // clear previous selection

            const q = emailInput.value.trim();
            if (q.length < 2) {
                clearAutocomplete();
                return;
            }

            autocompleteDebounce = setTimeout(async () => {
                try {
                    const res = await fetch(`/api/users/search?q=${encodeURIComponent(q)}`, {
                        credentials: 'same-origin',
                    });
                    const data = await res.json();
                    renderAutocomplete(data.users || []);
                } catch (err) {
                    clearAutocomplete();
                }
            }, 250); // 250ms debounce
        });

        // Close autocomplete when clicking outside
        document.addEventListener('click', (e) => {
            if (!emailInput.contains(e.target) && !autocompleteBox?.contains(e.target)) {
                clearAutocomplete();
            }
        });
    }

    function renderAutocomplete(users) {
        if (!autocompleteBox) return;
        autocompleteBox.innerHTML = '';

        if (users.length === 0) {
            autocompleteBox.innerHTML = '<div class="list-group-item text-muted small">No users found.</div>';
            return;
        }

        for (const user of users) {
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'list-group-item list-group-item-action d-flex justify-content-between align-items-center';
            item.innerHTML = `
                <span>${escapeHtml(user.name)}</span>
                <small class="text-muted">${escapeHtml(user.email)}</small>`;

            item.addEventListener('click', () => {
                emailInput.value  = user.email;
                userIdInput.value = user.id;
                clearAutocomplete();
                emailInput.focus();
            });

            autocompleteBox.appendChild(item);
        }
    }

    function clearAutocomplete() {
        if (autocompleteBox) autocompleteBox.innerHTML = '';
    }

    // ── Add Member form submission ─────────────────────────────────────────────
    if (submitBtn) {
        submitBtn.addEventListener('click', async () => {
            hideError();

            const userId = userIdInput?.value?.trim();
            const role   = roleSelect?.value;

            if (!userId) {
                showError('Please select a user from the autocomplete list.');
                emailInput?.focus();
                return;
            }

            setLoading(true);

            try {
                const res = await fetch(`/groups/${GROUP_ID}/members`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Accept': 'application/json',
                    },
                    credentials: 'same-origin',
                    body: JSON.stringify({ userId: Number(userId), role }),
                });

                const data = await res.json();

                if (!res.ok) {
                    showError(data?.error?.message || 'Failed to add member.');
                    setLoading(false);
                    return;
                }

                bootstrap.Modal.getInstance(addMemberModal)?.hide();
                // Store toast message in sessionStorage so it survives the reload
                sessionStorage.setItem('pendingToast', JSON.stringify({ message: 'Member added!', type: 'success' }));
                window.location.reload();

            } catch (err) {
                showError('Network error. Please try again.');
                setLoading(false);
            }
        });
    }

    // ── Reset modal state on close ────────────────────────────────────────────
    if (addMemberModal) {
        addMemberModal.addEventListener('hidden.bs.modal', () => {
            if (emailInput)   emailInput.value   = '';
            if (userIdInput)  userIdInput.value  = '';
            if (roleSelect)   roleSelect.value   = 'member';
            clearAutocomplete();
            hideError();
            setLoading(false);
        });

        addMemberModal.addEventListener('shown.bs.modal', () => {
            emailInput?.focus();
        });
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    function setLoading(isLoading) {
        if (submitBtn)    submitBtn.disabled = isLoading;
        if (submitSpinner) submitSpinner.classList.toggle('d-none', !isLoading);
    }

    function showError(message) {
        if (!errorBox) return;
        errorBox.textContent = message;
        errorBox.classList.remove('d-none');
    }

    function hideError() {
        if (!errorBox) return;
        errorBox.textContent = '';
        errorBox.classList.add('d-none');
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
