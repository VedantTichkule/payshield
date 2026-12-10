-- Composite index for fast posted transaction date-range filtering & ordering
CREATE INDEX idx_transactions_status_posted_id
    ON transactions (status, posted_at, id);

-- Composite index for fast account statement scans and window-function partitioning
CREATE INDEX idx_entries_acc_tx_id
    ON ledger_entries (account_id, transaction_id, id);
