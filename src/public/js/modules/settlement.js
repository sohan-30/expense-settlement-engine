// settlement.js — Suggestions tab: Record Payment flow.
//
// Key behaviours:
//   1. UUID generated once on modal open (crypto.randomUUID()) — same UUID for retries.
//   2. X-Idempotency-Key header sent with every POST.
//   3. 201 = new settlement    → toast "Payment recorded!"
//   4. 200 = idempotent replay → toast "Already recorded (idempotent replay)"
//   5. Settle button disabled+spinner during in-flight fetch.
//   6. On success: page reloads so balance cards + suggestion list refresh.

(function () {
    var container = document.getElementById('groupTabContent');
    if (!container) return;

    var GROUP_ID = container.dataset.groupId;
    var recordPaymentModal = document.getElementById('recordPaymentModal');
    if (!recordPaymentModal) return; // Not on suggestions tab

    var modalAmountEl     = document.getElementById('modal-payment-amount');
    var modalToEl         = document.getElementById('modal-payment-to');
    var modalToUserIdEl   = document.getElementById('modal-to-user-id');
    var modalAmountPaiseEl= document.getElementById('modal-amount-paise');
    var errorEl           = document.getElementById('record-payment-error');
    var confirmBtn        = document.getElementById('record-payment-confirm');
    var spinnerEl         = document.getElementById('record-payment-spinner');

    // UUID persisted across retries for the same suggestion (idempotency)
    var currentIdempotencyKey = null;

    function showError(msg) {
        if (!errorEl) return;
        errorEl.textContent = msg;
        errorEl.classList.remove('d-none');
    }
    function hideError() {
        if (errorEl) errorEl.classList.add('d-none');
    }
    function setLoading(on) {
        if (confirmBtn) confirmBtn.disabled = on;
        if (spinnerEl) spinnerEl.classList.toggle('d-none', !on);
    }

    // Populate modal when a "Record Payment" button is clicked
    document.querySelectorAll('.record-payment-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
            if (modalAmountEl)      modalAmountEl.textContent      = btn.dataset.amountFmt;
            if (modalToEl)          modalToEl.textContent          = btn.dataset.toName;
            if (modalToUserIdEl)    modalToUserIdEl.value          = btn.dataset.toUserId;
            if (modalAmountPaiseEl) modalAmountPaiseEl.value       = btn.dataset.amountPaise;

            // Generate fresh UUID each time a different suggestion is opened.
            // Same modal = same key = idempotent replay safe.
            currentIdempotencyKey = crypto.randomUUID();
            hideError();
            setLoading(false);
        });
    });

    // Reset UI on close (but keep key — same key is correct for retries)
    recordPaymentModal.addEventListener('hidden.bs.modal', function () {
        hideError();
        setLoading(false);
    });

    // Confirm Payment
    if (confirmBtn) {
        confirmBtn.addEventListener('click', async function () {
            var toUserId    = Number(modalToUserIdEl    ? modalToUserIdEl.value    : 0);
            var amountPaise = Number(modalAmountPaiseEl ? modalAmountPaiseEl.value : 0);

            if (!toUserId || !amountPaise || !currentIdempotencyKey) {
                showError('Something went wrong. Please close and try again.');
                return;
            }

            setLoading(true);
            hideError();

            try {
                var res = await fetch('/groups/' + GROUP_ID + '/settlements', {
                    method: 'POST',
                    headers: {
                        'Content-Type':    'application/json',
                        'Accept':          'application/json',
                        'X-Idempotency-Key': currentIdempotencyKey,
                    },
                    credentials: 'same-origin',
                    body: JSON.stringify({ toUserId: toUserId, amountPaise: amountPaise }),
                });

                var data = await res.json();

                if (!res.ok) {
                    showError(data && data.error ? data.error.message : 'Failed to record payment.');
                    setLoading(false);
                    return;
                }

                bootstrap.Modal.getInstance(recordPaymentModal).hide();

                // Differentiate new vs replay with distinct toasts
                var toastMsg  = res.status === 201 ? 'Payment recorded!' : 'Already recorded (idempotent replay).';
                var toastType = res.status === 201 ? 'success' : 'info';

                // Store toast so it fires AFTER the page has reloaded (not before)
                sessionStorage.setItem('pendingToast', JSON.stringify({ message: toastMsg, type: toastType }));
                window.location.reload();

            } catch (e) {
                showError('Network error. Please try again.');
                setLoading(false);
            }
        });
    }

})();
