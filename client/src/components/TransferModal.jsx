import { useState } from 'react';
import { X, Send, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import api from '../api/client.js';

export default function TransferModal({ wallets, initialWalletId, onClose, onTransferComplete }) {
    const activeWallets = wallets.filter((item) => item.wallet.status === 'Active');
    const [fromWalletId, setFromWalletId] = useState(
        initialWalletId || activeWallets[0]?.wallet?.id || ''
    );
    const [recipientEmail, setRecipientEmail] = useState('');
    const [toWalletId, setToWalletId] = useState('');
    const [recipientInfo, setRecipientInfo] = useState(null);
    const [amount, setAmount] = useState('10.00');
    const [description, setDescription] = useState('Peer-to-peer wallet transfer');
    const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [attempts, setAttempts] = useState([]);

    const selectedWallet = activeWallets.find((w) => String(w.wallet.id) === String(fromWalletId));
    const currency = selectedWallet?.wallet?.currency || 'USD';

    async function handleLookupRecipient() {
        if (!recipientEmail.trim()) return;
        setError('');
        setRecipientInfo(null);
        try {
            const res = await api.get('/api/wallets/lookup', {
                params: { email: recipientEmail.trim(), currency }
            });
            const recipient = res.data.data.recipient;
            setRecipientInfo(recipient);
            setToWalletId(String(recipient.walletId));
        } catch (err) {
            setError(err?.response?.data?.message || 'Recipient lookup failed');
        }
    }

    async function executeTransfer({ overrideAmount, label }) {
        setError('');
        setBusy(true);
        const sentAmount = overrideAmount ?? amount;

        try {
            const res = await api.post(
                '/api/transfers',
                {
                    fromWalletId: Number(fromWalletId),
                    toWalletId: Number(toWalletId),
                    amount: sentAmount,
                    description
                },
                {
                    headers: { 'Idempotency-Key': idempotencyKey }
                }
            );

            const replayed = res.headers['x-idempotency-replayed'] === 'true';
            const transferData = res.data.data;

            setAttempts((prev) => [
                {
                    id: crypto.randomUUID(),
                    label,
                    status: res.status,
                    replayed,
                    key: idempotencyKey,
                    amount: sentAmount,
                    referenceId: transferData.transaction.reference_id,
                    balanceAfter: transferData.transfer.sourceBalanceAfter
                },
                ...prev
            ]);

            if (!replayed && onTransferComplete) {
                await onTransferComplete();
            }
        } catch (err) {
            const status = err?.response?.status || 500;
            const message = err?.response?.data?.message || 'Transfer failed';
            setError(message);

            setAttempts((prev) => [
                {
                    id: crypto.randomUUID(),
                    label,
                    status,
                    replayed: false,
                    key: idempotencyKey,
                    amount: sentAmount,
                    errorMessage: message
                },
                ...prev
            ]);
        } finally {
            setBusy(false);
        }
    }

    function handlePrimarySubmit(e) {
        e.preventDefault();
        executeTransfer({ label: 'Primary Transfer' });
    }

    function handleRotateKey() {
        setIdempotencyKey(crypto.randomUUID());
        setError('');
    }

    return (
        <div className="modal-backdrop" onClick={onClose}>
            <div className="card modal-card" onClick={(e) => e.stopPropagation()}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                    <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <Send size={18} color="var(--accent-blue)" />
                        <span>Send Money &amp; Idempotency Visualizer</span>
                    </h3>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
                        <X size={15} />
                    </button>
                </div>

                {error && <div className="alert alert-error">{error}</div>}

                <form onSubmit={handlePrimarySubmit}>
                    <div className="field">
                        <label htmlFor="from-wallet">From Wallet</label>
                        <select
                            id="from-wallet"
                            className="input"
                            value={fromWalletId}
                            onChange={(e) => setFromWalletId(e.target.value)}
                            required
                        >
                            {activeWallets.map((item) => (
                                <option key={item.wallet.id} value={item.wallet.id}>
                                    {item.wallet.currency} Wallet #{item.wallet.id} — Available: {item.balance}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="field">
                        <label htmlFor="recipient-email">Lookup Recipient by Email ({currency})</label>
                        <div style={{ display: 'flex', gap: '0.5rem' }}>
                            <input
                                id="recipient-email"
                                className="input"
                                type="email"
                                placeholder="bob@payshield.dev"
                                value={recipientEmail}
                                onChange={(e) => setRecipientEmail(e.target.value)}
                            />
                            <button type="button" className="btn btn-secondary" onClick={handleLookupRecipient}>
                                <Search size={15} />
                                <span>Find</span>
                            </button>
                        </div>
                        {recipientInfo && (
                            <div style={{ fontSize: '0.8rem', color: 'var(--accent-emerald)' }}>
                                Found: {recipientInfo.recipientName} (Wallet #{recipientInfo.walletId}, {recipientInfo.currency})
                            </div>
                        )}
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                        <div className="field">
                            <label htmlFor="to-wallet-id">Destination Wallet ID</label>
                            <input
                                id="to-wallet-id"
                                className="input mono"
                                type="number"
                                min="1"
                                placeholder="e.g. 2"
                                value={toWalletId}
                                onChange={(e) => setToWalletId(e.target.value)}
                                required
                            />
                        </div>

                        <div className="field">
                            <label htmlFor="transfer-amount">Amount ({currency})</label>
                            <input
                                id="transfer-amount"
                                className="input mono"
                                type="text"
                                value={amount}
                                onChange={(e) => setAmount(e.target.value)}
                                required
                            />
                        </div>
                    </div>

                    <div className="field">
                        <label htmlFor="transfer-desc">Description</label>
                        <input
                            id="transfer-desc"
                            className="input"
                            type="text"
                            maxLength={255}
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                        />
                    </div>

                    <div className="kpi-box" style={{ marginBottom: '1rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                            <span className="kpi-label" style={{ margin: 0 }}>Active Idempotency-Key Header</span>
                            <button type="button" className="btn btn-secondary btn-sm" onClick={handleRotateKey}>
                                <RefreshCw size={12} />
                                <span>New Key</span>
                            </button>
                        </div>
                        <div className="mono" style={{ fontSize: '0.78rem', wordBreak: 'break-all' }}>
                            {idempotencyKey}
                        </div>
                    </div>

                    <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
                        <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={busy}>
                            <Send size={15} />
                            <span>{busy ? 'Locking & Posting...' : 'Send Transfer'}</span>
                        </button>
                        <button
                            type="button"
                            className="btn btn-amber"
                            disabled={busy || !toWalletId}
                            onClick={() => executeTransfer({ label: 'Network Retry (Same Key)' })}
                        >
                            <RefreshCw size={15} />
                            <span>Retry Same Key</span>
                        </button>
                        <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            disabled={busy || !toWalletId}
                            onClick={() =>
                                executeTransfer({
                                    overrideAmount: String(Number(amount || 10) + 1),
                                    label: 'Tampered Payload (Same Key)'
                                })
                            }
                        >
                            <ShieldAlert size={14} />
                            <span>Test 422 Tamper</span>
                        </button>
                    </div>
                </form>

                {attempts.length > 0 && (
                    <div style={{ marginTop: '1.25rem', borderTop: '1px solid var(--border-subtle)', paddingTop: '1rem' }}>
                        <div style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.6rem', color: 'var(--text-secondary)' }}>
                            Idempotency Execution Log
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                            {attempts.map((attempt) => (
                                <div key={attempt.id} className="kpi-box" style={{ padding: '0.65rem 0.85rem' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.25rem' }}>
                                        <strong style={{ fontSize: '0.82rem' }}>{attempt.label}</strong>
                                        <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                                            <span
                                                className={`pill ${
                                                    attempt.status < 300
                                                        ? attempt.replayed
                                                            ? 'pill-amber'
                                                            : 'pill-emerald'
                                                        : 'pill-rose'
                                                }`}
                                            >
                                                HTTP {attempt.status}
                                                {attempt.replayed ? ' · X-Idempotency-Replayed: true' : ''}
                                            </span>
                                        </div>
                                    </div>
                                    <div className="mono" style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                                        {attempt.errorMessage
                                            ? `Blocked: ${attempt.errorMessage}`
                                            : `Ref: ${attempt.referenceId} | Amount: ${attempt.amount} | Balance After: ${attempt.balanceAfter}`}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
