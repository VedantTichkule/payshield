ALTER TABLE wallets
ADD CONSTRAINT uq_wallets_user_currency UNIQUE (user_id, currency);

ALTER TABLE ledger_entries
ADD CONSTRAINT chk_ledger_entries_amount_positive CHECK (amount>0);

CREATE INDEX  idx_entries_acc_dir ON ledger_entries (account_id, direction);
CREATE INDEX idx_entries_tx_dir ON ledger_entries (transaction_id, direction);

DROP TRIGGER IF EXISTS trg_ledger_entries_no_update;
CREATE TRIGGER trg_ledger_entries_no_update
BEFORE UPDATE ON ledger_entries
FOR EACH ROW
BEGIN
    SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Ledger entries are immutable and cannot be updated';
END;

DROP TRIGGER IF EXISTS trg_ledger_entries_no_delete;
CREATE TRIGGER trg_ledger_entries_no_delete
BEFORE DELETE ON ledger_entries
FOR EACH ROW
BEGIN
    SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Ledger entries are immutable and cannot be deleted';
END;