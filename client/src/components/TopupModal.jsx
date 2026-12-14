import { useState } from 'react';
import { X, PlusCircle, CheckCircle2, AlertTriangle } from 'lucide-react';
import api from '../api/client.js';

export default function TopupModal({ wallets, initialWalletId, onClose, onSettled }) {
    const activeWallets = wallets.filter((item) => item.wallet.status === 'Active');
    const [walletId, setWalletId] = useState(
        initialWalletId || activeWallets[0]?.wallet?.id || ''
    );
    const [amount, setAmount] = useState('100.00');
    const [idempotencyKey] = useState(() => crypto.randomUUID());
    const [intent, setIntent] = useState(null);
    const [webhookResult, setWebhookResult] = useState(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);

    async function handleCreateIntent(e) {
        e.preventDefault();
        setError('');
        setBusy(true);
        try {
            const res = await api.post(
                '/api/wallets/topup',
                { walletId: Number(walletId), amount },
                { headers: { 'Idempotency-Key': idempotencyKey } }
            );
            setIntent(res.data.data.topupIntent);
            setWebhookResult(null);
        } catch (err) {
            setError(err?.response?.data?.message || 'Failed to initiate top-up');
        } finally {
            setBusy(false);
        }
    }

    async function handleSimulateWebhook(outcome) {
        if (!intent) return;
        setError('');
        setBusy(true);
        try {
            const res = await api.post(`/api/wallets/topups/${intent.referenceId}/simulate`, {
                outcome
            });
            setWebhookResult(res.data.data);
            setIntent((prev) => ({
                ...prev,
                status: res.data.data.topupIntent?.status || outcome
            }));
            if (onSettled) {
                await onSettled();
            }
        } catch (err) {
            setError(err?.response?.data?.message || 'Webhook simulation failed');
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="modal-backdrop" onClick={onClose}>
            <div className="card modal-card" onClick={(e) => e.stopPropagation()}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                    <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <PlusCircle size={18} color="var(--accent-emerald)" />
                        <span>Top Up Wallet (2-Step Webhook Flow)</span>
                    </h3>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
                        <X size={15} />
                    </button>
                </div>

                {error && <div className="alert alert-error">{error}</div>}

                {!intent ? (
                    <form onSubmit={handleCreateIntent}>
                        <div className="field">
                            <label htmlFor="topup-wallet">Target Wallet</label>
                            <select
                                id="topup-wallet"
                                className="input"
                                value={walletId}
                                onChange={(e) => setWalletId(e.target.value)}
                                required
                            >
                                {activeWallets.map((item) => (
                                    <option key={item.wallet.id} value={item.wallet.id}>
                                        {item.wallet.currency} Wallet #{item.wallet.id} — Balance: {item.balance}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div className="field">
                            <label htmlFor="topup-amount">Amount (up to 4 decimals)</label>
                            <input
                                id="topup-amount"
                                className="input mono"
                                type="text"
                                value={amount}
                                onChange={(e) => setAmount(e.target.value)}
                                placeholder="100.00"
                                required
                            />
                        </div>

                        <div className="kpi-box" style={{ marginBottom: '1rem' }}>
                            <div className="kpi-label">Idempotency-Key</div>
                            <div className="mono" style={{ fontSize: '0.78rem', wordBreak: 'break-all' }}>
                                {idempotencyKey}
                            </div>
                        </div>

                        <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={busy}>
                            {busy ? 'Creating Intent...' : 'Step 1: Create Pending Top-Up Intent'}
                        </button>
                    </form>
                ) : (
                    <div>
                        <div className="kpi-box" style={{ marginBottom: '1rem' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
                                <span style={{ color: 'var(--text-secondary)', fontSize: '0.82rem' }}>Reference ID</span>
                                <span
                                    className={`pill ${
                                        intent.status === 'succeeded'
                                            ? 'pill-emerald'
                                            : intent.status === 'failed'
                                              ? 'pill-rose'
                                              : 'pill-amber'
                                    }`}
                                >
                                    {intent.status.toUpperCase()}
                                </span>
                            </div>
                            <div className="mono" style={{ fontSize: '0.8rem', marginBottom: '0.5rem', wordBreak: 'break-all' }}>
                                {intent.referenceId}
                            </div>
                            <div style={{ fontSize: '0.9rem' }}>
                                Amount: <strong className="mono">{intent.amount} {intent.currency}</strong>
                            </div>
                        </div>

                        {intent.status === 'pending' && (
                            <div>
                                <p style={{ color: 'var(--text-secondary)', fontSize: '0.84rem', marginTop: 0 }}>
                                    Funds are not credited until the payment gateway sends an HMAC SHA-256 signed webhook.
                                </p>
                                <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
                                    <button
                                        type="button"
                                        className="btn btn-primary"
                                        style={{ flex: 1 }}
                                        disabled={busy}
                                        onClick={() => handleSimulateWebhook('succeeded')}
                                    >
                                        <CheckCircle2 size={15} />
                                        <span>Simulate payment.succeeded</span>
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-danger"
                                        style={{ flex: 1 }}
                                        disabled={busy}
                                        onClick={() => handleSimulateWebhook('failed')}
                                    >
                                        <AlertTriangle size={15} />
                                        <span>Simulate payment.failed</span>
                                    </button>
                                </div>
                            </div>
                        )}

                        {webhookResult && (
                            <div
                                className={`alert ${
                                    webhookResult.duplicate
                                        ? 'alert-warn'
                                        : webhookResult.topupIntent?.status === 'succeeded'
                                          ? 'alert-success'
                                          : 'alert-error'
                                }`}
                                style={{ marginTop: '1rem' }}
                            >
                                <div>
                                    <strong>
                                        {webhookResult.duplicate
                                            ? 'Duplicate webhook ignored cleanly (no double credit)'
                                            : `Webhook processed: ${webhookResult.eventType}`}
                                    </strong>
                                </div>
                                <div className="mono" style={{ fontSize: '0.78rem', marginTop: '0.3rem' }}>
                                    eventId: {webhookResult.eventId}
                                </div>
                            </div>
                        )}

                        {intent.status !== 'pending' && (
                            <div style={{ display: 'flex', gap: '0.65rem', marginTop: '0.75rem' }}>
                                <button
                                    type="button"
                                    className="btn btn-amber btn-sm"
                                    disabled={busy}
                                    onClick={() => handleSimulateWebhook('succeeded')}
                                >
                                    Test Duplicate Settlement
                                </button>
                                <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
                                    Close
                                </button>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
