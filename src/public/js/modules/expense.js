// expense.js — Expenses tab interactions.
//
// Scope:
//   1. Expense Details Modal (read-only, opens on row click)
//   2. Client-side search (description filter, no backend calls)
//   3. Add Expense (Fetch POST)
//   4. Delete Expense (Fetch DELETE with confirmation)
//   5. Split type toggle: EQUAL ↔ EXACT (hides/shows checkboxes and inputs)
//
// AJAX policy:
//   - Add Expense: AJAX-justified (modal stays open on error, toast on success).
//   - Delete Expense: AJAX-justified (row fades out, no full reload needed).
//
// Amount convention:
//   - User enters Rupees (₹). We multiply by 100 and Math.round() before sending.
//   - This avoids exposing "paise" as a concept to the user.

(function () {
    'use strict';

    const container = document.getElementById('groupTabContent');
    if (!container) return;

    const GROUP_ID = container.dataset.groupId;

    // Guard: only run on expenses tab
    const addExpenseModal = document.getElementById('addExpenseModal');
    if (!addExpenseModal) return; // Not on expenses tab

    // ─────────────────────────────────────────────────────────────────────────
    // Helpers
    // ─────────────────────────────────────────────────────────────────────────

    function showError(msg) {
        const el = document.getElementById('add-expense-error');
        if (!el) return;
        el.textContent = msg;
        el.classList.remove('d-none');
    }

    function hideError() {
        const el = document.getElementById('add-expense-error');
        if (el) el.classList.add('d-none');
    }

    function setLoading(isLoading) {
        const btn = document.getElementById('add-expense-submit');
        const spinner = document.getElementById('add-expense-spinner');
        if (btn) btn.disabled = isLoading;
        if (spinner) spinner.classList.toggle('d-none', !isLoading);
    }

    // Convert rupees string → integer paise (round half-up)
    function rupeesToPaise(rupeeStr) {
        const rupees = parseFloat(rupeeStr);
        if (isNaN(rupees) || rupees <= 0) return null;
        return Math.round(rupees * 100);
    }

    function formatPaise(paise) {
        if (paise == null) return '₹0.00';
        return new Intl.NumberFormat('en-IN', {
            style: 'currency',
            currency: 'INR',
            minimumFractionDigits: 2,
        }).format(paise / 100);
    }

    function formatRelativeDate(isoString) {
        if (!isoString) return '—';
        const d = new Date(isoString);
        return d.toLocaleString('en-IN', {
            dateStyle: 'medium',
            timeStyle: 'short',
        });
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 1. Expense Details Modal (read-only)
    //    Opens when user clicks anywhere on a row EXCEPT the Delete button.
    // ─────────────────────────────────────────────────────────────────────────

    const expenseDetailsModal = document.getElementById('expenseDetailsModal');
    const bsDetailsModal = expenseDetailsModal
        ? new bootstrap.Modal(expenseDetailsModal)
        : null;

    function openDetailsModal(row) {
        if (!bsDetailsModal) return;

        const desc      = row.dataset.expenseDesc;
        const amount    = row.dataset.expenseAmount;
        const paidBy    = row.dataset.expensePaidBy;
        const isMe      = row.dataset.expenseIsMe === 'true';
        const splitType = row.dataset.expenseSplitType;
        const createdAt = row.dataset.expenseCreatedAt;
        let splits = [];
        try { splits = JSON.parse(row.dataset.expenseSplits || '[]'); } catch (_) {}

        // Populate static fields
        const elDesc = document.getElementById('detail-description');
        if (elDesc) elDesc.textContent = desc;

        const elAmt = document.getElementById('detail-amount');
        if (elAmt) elAmt.textContent = amount;

        const elPaidBy = document.getElementById('detail-paid-by');
        if (elPaidBy) {
            elPaidBy.innerHTML = isMe
                ? `${paidBy} <span class="badge bg-body-secondary text-muted border ms-1 fw-normal small">You</span>`
                : paidBy;
        }

        const elBadge = document.getElementById('detail-split-type-badge');
        if (elBadge) {
            const cls = splitType === 'EQUAL' ? 'text-bg-info' : 'text-bg-warning';
            elBadge.innerHTML = `<span class="badge ${cls} fw-normal">${splitType}</span>`;
        }

        const elDate = document.getElementById('detail-date');
        if (elDate) elDate.textContent = formatRelativeDate(createdAt);

        const elSplitLabel = document.getElementById('detail-split-label');
        if (elSplitLabel) elSplitLabel.textContent = `${splits.length} participant${splits.length !== 1 ? 's' : ''}`;

        // Render splits list
        const elSplits = document.getElementById('detail-splits-list');
        if (elSplits) {
            if (splits.length === 0) {
                elSplits.innerHTML = '<p class="text-muted small mb-0">No split data available.</p>';
            } else {
                elSplits.innerHTML = splits.map(s => `
                    <div class="d-flex justify-content-between align-items-center px-2 py-2 rounded border border-secondary-subtle">
                        <span>${s.name}</span>
                        <span class="fw-semibold">${formatPaise(s.share_paise)}</span>
                    </div>
                `).join('');
            }
        }

        bsDetailsModal.show();
    }

    // Delegate row clicks — stop propagation from the Delete button so it
    // opens its own modal and does NOT also open the details modal.
    const tbody = document.getElementById('expenses-tbody');
    if (tbody) {
        tbody.addEventListener('click', (e) => {
            // If the click originated from or inside the delete button, ignore it
            if (e.target.closest('.delete-expense-btn')) return;

            const row = e.target.closest('.expense-detail-trigger');
            if (row) openDetailsModal(row);
        });
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 2. Client-side search — filter rows by description (case insensitive)
    // ─────────────────────────────────────────────────────────────────────────

    const searchInput = document.getElementById('expense-search');
    const noResults   = document.getElementById('expense-search-no-results');

    if (searchInput && tbody) {
        searchInput.addEventListener('input', () => {
            const term = searchInput.value.trim().toLowerCase();
            let visibleCount = 0;
            tbody.querySelectorAll('.expense-detail-trigger').forEach(row => {
                const desc = (row.dataset.expenseDesc || '').toLowerCase();
                const match = !term || desc.includes(term);
                row.style.display = match ? '' : 'none';
                if (match) visibleCount++;
            });
            if (noResults) {
                noResults.classList.toggle('d-none', visibleCount > 0 || !term);
            }
        });
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 3. Split type toggle: EQUAL ↔ EXACT
    //    EQUAL: show checkboxes, hide exact inputs
    //    EXACT: hide checkboxes, show exact inputs (all participants always included)
    // ─────────────────────────────────────────────────────────────────────────

    const splitTypeSelect = document.getElementById('expense-split-type');
    const exactShareInputs = document.querySelectorAll('.exact-share-input');
    const exactSummary = document.getElementById('exact-split-summary');
    const exactAllocated = document.getElementById('exact-allocated');
    const exactDiffMsg = document.getElementById('exact-diff-msg');
    const amountInput = document.getElementById('expense-amount');
    const participantsHint = document.getElementById('participants-hint');

    function updateExactSummary() {
        if (!exactSummary) return;
        const total = rupeesToPaise(amountInput?.value) ?? 0;
        let allocated = 0;
        let hasInvalid = false;

        document.querySelectorAll('.participant-share').forEach((inp) => {
            // In EXACT mode every participant is always included
            const isNegative = inp.value !== '' && Number(inp.value) < 0;
            if (inp.validity.badInput || isNegative) {
                inp.classList.add('is-invalid');
                hasInvalid = true;
            } else {
                inp.classList.remove('is-invalid');
                allocated += rupeesToPaise(inp.value) ?? 0;
            }
        });

        if (exactAllocated) exactAllocated.textContent = formatPaise(allocated);
        if (exactDiffMsg) {
            if (hasInvalid) {
                exactDiffMsg.textContent = 'Invalid amounts detected';
                exactDiffMsg.className = 'ms-2 text-danger fw-semibold';
            } else {
                const diff = total - allocated;
                if (diff === 0) {
                    exactDiffMsg.textContent = '✓ Balanced';
                    exactDiffMsg.className = 'ms-2 text-success';
                } else if (diff > 0) {
                    exactDiffMsg.textContent = `${formatPaise(diff)} unallocated`;
                    exactDiffMsg.className = 'ms-2 text-warning';
                } else {
                    exactDiffMsg.textContent = `${formatPaise(Math.abs(diff))} over`;
                    exactDiffMsg.className = 'ms-2 text-danger';
                }
            }
        }
    }

    function toggleSplitType() {
        const isExact = splitTypeSelect?.value === 'EXACT';

        // Checkboxes: visible for EQUAL, hidden for EXACT
        document.querySelectorAll('.participant-checkbox').forEach(cb => {
            cb.classList.toggle('d-none', isExact);
            // When EXACT, always treat all participants as checked
            if (isExact) cb.checked = true;
        });
        // Checkbox labels: still show the name, just remove the checkbox visual
        // (they're always included in EXACT so no need to toggle them)

        // Exact share inputs
        exactShareInputs.forEach(el => el.classList.toggle('d-none', !isExact));

        // Summary row
        if (exactSummary) exactSummary.classList.toggle('d-none', !isExact);

        // Hint text
        if (participantsHint) {
            participantsHint.textContent = isExact
                ? 'Enter each person\'s exact share in ₹. All participants are included.'
                : 'Select who shares this expense.';
        }

        if (isExact) updateExactSummary();
    }

    if (splitTypeSelect) {
        splitTypeSelect.addEventListener('change', toggleSplitType);
        // Run once on load so the initial state is correct
        toggleSplitType();
    }

    // Update summary when amounts change
    document.querySelectorAll('.participant-share, #expense-amount').forEach(el => {
        el.addEventListener('input', updateExactSummary);
    });

    // Reset modal on close
    if (addExpenseModal) {
        addExpenseModal.addEventListener('hidden.bs.modal', () => {
            document.getElementById('expense-description').value = '';
            document.getElementById('expense-amount').value = '';
            document.getElementById('expense-split-type').value = 'EQUAL';
            document.querySelectorAll('.participant-checkbox').forEach(cb => { cb.checked = true; });
            document.querySelectorAll('.participant-share').forEach(inp => { inp.value = ''; });
            toggleSplitType(); // reset UI to EQUAL
            hideError();
            setLoading(false);
        });
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 4. Add Expense — Fetch POST
    // ─────────────────────────────────────────────────────────────────────────

    const addExpenseSubmit = document.getElementById('add-expense-submit');
    if (addExpenseSubmit) {
        addExpenseSubmit.addEventListener('click', async () => {
            hideError();

            const description = document.getElementById('expense-description')?.value.trim();
            const splitType = document.getElementById('expense-split-type')?.value;
            const paidBy = Number(document.getElementById('expense-paid-by')?.value);
            const amountPaise = rupeesToPaise(document.getElementById('expense-amount')?.value);

            // Client-side validation
            if (!description) { showError('Description is required.'); return; }
            if (!amountPaise) { showError('Enter a valid amount greater than ₹0.'); return; }

            if (splitType === 'EXACT') {
                const hasInvalid = Array.from(document.querySelectorAll('.participant-share')).some(inp => 
                    inp.validity.badInput || (inp.value !== '' && Number(inp.value) < 0)
                );
                if (hasInvalid) {
                    showError('Please fix invalid or negative amounts for exact shares.');
                    return;
                }
            }

            // Build participants array
            const participants = [];
            document.querySelectorAll('.participant-row').forEach((row) => {
                const userId = Number(row.dataset.userId);
                if (splitType === 'EXACT') {
                    // EXACT: only include participants with > 0 share
                    const shareInput = row.querySelector('.participant-share');
                    const sharePaise = rupeesToPaise(shareInput?.value);
                    if (sharePaise && sharePaise > 0) {
                        participants.push({ userId, sharePaise });
                    }
                } else {
                    // EQUAL: only checked participants
                    const checkbox = row.querySelector('.participant-checkbox');
                    if (!checkbox?.checked) return;
                    participants.push({ userId });
                }
            });

            if (participants.length === 0) {
                showError('Select at least one participant.');
                return;
            }

            // EXACT: validate sum matches total
            if (splitType === 'EXACT') {
                const sum = participants.reduce((s, p) => s + (p.sharePaise || 0), 0);
                if (sum !== amountPaise) {
                    showError(`EXACT shares must sum to ${formatPaise(amountPaise)}. Got ${formatPaise(sum)}.`);
                    return;
                }
            }

            setLoading(true);

            try {
                const res = await fetch(`/groups/${GROUP_ID}/expenses`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Accept': 'application/json',
                    },
                    credentials: 'same-origin',
                    body: JSON.stringify({ description, amountPaise, splitType, paidBy, participants }),
                });

                const data = await res.json();

                if (!res.ok) {
                    showError(data?.error?.message || 'Failed to add expense.');
                    setLoading(false);
                    return;
                }

                bootstrap.Modal.getInstance(addExpenseModal)?.hide();
                sessionStorage.setItem('pendingToast', JSON.stringify({ message: 'Expense added!', type: 'success' }));
                window.location.reload();

            } catch (err) {
                showError('Network error. Please try again.');
                setLoading(false);
            }
        });
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 5. Delete Expense — confirmation modal + Fetch DELETE
    // ─────────────────────────────────────────────────────────────────────────

    const deleteExpenseModal = document.getElementById('deleteExpenseModal');
    const deleteConfirmBtn = document.getElementById('delete-expense-confirm');
    const deleteDescEl = document.getElementById('delete-expense-desc');
    const deleteAmountEl = document.getElementById('delete-expense-amount');
    const deleteSpinner = document.getElementById('delete-expense-spinner');

    let pendingDeleteId = null;

    // Populate delete modal when trash button is clicked
    document.querySelectorAll('.delete-expense-btn').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation(); // prevent details modal from also triggering
            pendingDeleteId = btn.dataset.expenseId;
            if (deleteDescEl) deleteDescEl.textContent = btn.dataset.expenseDesc;
            if (deleteAmountEl) deleteAmountEl.textContent = btn.dataset.expenseAmount;
        });
    });

    if (deleteConfirmBtn) {
        deleteConfirmBtn.addEventListener('click', async () => {
            if (!pendingDeleteId) return;

            deleteConfirmBtn.disabled = true;
            deleteSpinner?.classList.remove('d-none');

            try {
                const res = await fetch(`/groups/${GROUP_ID}/expenses/${pendingDeleteId}`, {
                    method: 'DELETE',
                    headers: { 'Accept': 'application/json' },
                    credentials: 'same-origin',
                });

                if (!res.ok) {
                    const data = await res.json();
                    bootstrap.Modal.getInstance(deleteExpenseModal)?.hide();
                    showToast(data?.error?.message || 'Failed to delete expense.', 'danger');
                    deleteConfirmBtn.disabled = false;
                    deleteSpinner?.classList.add('d-none');
                    return;
                }

                // Fade row out then remove
                const row = document.getElementById(`expense-row-${pendingDeleteId}`);
                if (row) {
                    row.style.transition = 'opacity 0.3s ease';
                    row.style.opacity = '0';
                    setTimeout(() => {
                        row.remove();
                        // Show empty state if no rows left
                        const remainingRows = tbody?.querySelectorAll('tr').length ?? 0;
                        if (remainingRows === 0) {
                            window.location.reload(); // reload for empty state
                        }
                    }, 350);
                }

                bootstrap.Modal.getInstance(deleteExpenseModal)?.hide();
                showToast('Expense deleted.', 'success');

            } catch (err) {
                bootstrap.Modal.getInstance(deleteExpenseModal)?.hide();
                showToast('Network error. Please try again.', 'danger');
                deleteConfirmBtn.disabled = false;
                deleteSpinner?.classList.add('d-none');
            }
        });
    }

    // Reset delete modal state when dismissed
    if (deleteExpenseModal) {
        deleteExpenseModal.addEventListener('hidden.bs.modal', () => {
            pendingDeleteId = null;
            if (deleteConfirmBtn) deleteConfirmBtn.disabled = false;
            deleteSpinner?.classList.add('d-none');
        });
    }

})();
