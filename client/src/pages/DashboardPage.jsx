import { useEffect, useState } from 'react';
import { Wallet, Plus, Send, PlusCircle, RefreshCw } from 'lucide-react';
import api from '../api/client.js';
import { useAuth } from '../context/useAuth.js';
import TopupModal from '../components/TopupModal.jsx';
import TransferModal from '../components/TransferModal.jsx';
import StatementTable from '../components/StatementTable.jsx';
import AdminAuditPanel from '../components/AdminAuditPanel.jsx';

async function fetchUserWallets() {
    const res = await api.get('/api/ledger/wallets');
    return res.data.data.wallets || [];
}

export default function DashboardPage() {
    const { user } = useAuth();
    const [wallets, setWallets] = useState([]);
    const [selectedAccountId, setSelectedAccountId] = useState(null);
    const [newCurrency, setNewCurrency] = useState('USD');
    const [creating, setCreating] = useState(false);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [modalState, setModalState] = useState({ type: null, walletId: null });
    const [refreshTick, setRefreshTick] = useState(0);

    function applyWalletsList(list, preferredAccountId = null) {
        setWallets(list);
        setSelectedAccountId((prev) => {
            if (preferredAccountId) return preferredAccountId;
            if (prev && list.some((item) => item.account?.id === prev)) return prev;
            return list[0]?.account?.id || null;
        });
    }

    useEffect(() => {
        let cancelled = false;

        async function loadInitialWallets() {
            try {
                const list = await fetchUserWallets();
                if (!cancelled) {
                    setError('');
                    applyWalletsList(list);
                }
            } catch (err) {
                if (!cancelled) {
                    setError(err?.response?.data?.message || 'Failed to load wallets');
                }
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        }

        loadInitialWallets();
        return () => {
            cancelled = true;
        };
    }, []);

    async function handleRefreshAll() {
        setError('');
        try {
            const list = await fetchUserWallets();
            applyWalletsList(list);
            setRefreshTick((tick) => tick + 1);
        } catch (err) {
            setError(err?.response?.data?.message || 'Failed to refresh wallets');
        }
    }

    async function handleCreateWallet(e) {
        e.preventDefault();
        setError('');
        setCreating(true);
        try {
            const res = await api.post('/api/ledger/wallets', { currency: newCurrency });
            const createdAccountId = res.data.data.account?.id || null;
            const list = await fetchUserWallets();
            applyWalletsList(list, createdAccountId);
            setRefreshTick((tick) => tick + 1);
        } catch (err) {
            setError(err?.response?.data?.message || 'Could not create wallet');
        } finally {
            setCreating(false);
        }
    }

    const selectedItem = wallets.find((item) => item.account?.id === selectedAccountId) || wallets[0];
    const isAuditorOrAdmin = user.role === 'ADMIN' || user.role === 'AUDITOR';

    return (
        <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
                <div>
                    <h2 style={{ margin: 0, fontSize: '1.35rem' }}>Wallets &amp; Ledger Overview</h2>
                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                        Balances derived exclusively from immutable double-entry ledger entries
                    </div>
                </div>

                <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
                    <form onSubmit={handleCreateWallet} style={{ display: 'flex', gap: '0.45rem' }}>
                        <select
                            className="input"
                            style={{ width: 'auto', padding: '0.45rem 0.7rem' }}
                            value={newCurrency}
                            onChange={(e) => setNewCurrency(e.target.value)}
                        >
                            <option value="USD">USD</option>
                            <option value="EUR">EUR</option>
                            <option value="INR">INR</option>
                            <option value="GBP">GBP</option>
                        </select>
                        <button type="submit" className="btn btn-secondary" disabled={creating}>
                            <Plus size={15} />
                            <span>{creating ? 'Opening...' : 'Open Wallet'}</span>
                        </button>
                    </form>

                    {wallets.length > 0 && (
                        <>
                            <button
                                type="button"
                                className="btn btn-primary"
                                onClick={() => setModalState({ type: 'topup', walletId: selectedItem?.wallet?.id })}
                            >
                                <PlusCircle size={15} />
                                <span>Top Up</span>
                            </button>
                            <button
                                type="button"
                                className="btn btn-secondary"
                                onClick={() => setModalState({ type: 'transfer', walletId: selectedItem?.wallet?.id })}
                            >
                                <Send size={15} />
                                <span>Transfer</span>
                            </button>
                        </>
                    )}

                    <button type="button" className="btn btn-secondary" onClick={handleRefreshAll}>
                        <RefreshCw size={15} />
                    </button>
                </div>
            </div>

            {error && <div className="alert alert-error">{error}</div>}

            {loading ? (
                <div className="card" style={{ color: 'var(--text-secondary)' }}>Loading wallets...</div>
            ) : wallets.length === 0 ? (
                <div className="card" style={{ textAlign: 'center', padding: '2.25rem' }}>
                    <Wallet size={30} color="var(--accent-emerald)" style={{ marginBottom: '0.5rem' }} />
                    <h3 style={{ margin: '0 0 0.4rem' }}>No Wallets Yet</h3>
                    <p style={{ color: 'var(--text-secondary)', marginTop: 0 }}>
                        Open your first currency wallet above to automatically provision a paired Liability ledger account.
                    </p>
                </div>
            ) : (
                <div className="grid-wallets">
                    {wallets.map((item) => {
                        const isSelected = item.account?.id === selectedItem?.account?.id;
                        return (
                            <div
                                key={item.wallet.id}
                                className={`card wallet-card ${isSelected ? 'selected' : ''}`}
                                onClick={() => setSelectedAccountId(item.account?.id || null)}
                            >
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                                    <span style={{ fontWeight: 700, fontSize: '0.95rem' }}>
                                        {item.wallet.currency} Wallet #{item.wallet.id}
                                    </span>
                                    <span className={`pill ${item.wallet.status === 'Active' ? 'pill-emerald' : 'pill-rose'}`}>
                                        {item.wallet.status}
                                    </span>
                                </div>

                                <div className="mono" style={{ fontSize: '1.65rem', fontWeight: 700, marginBottom: '0.35rem' }}>
                                    {item.balance} <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{item.wallet.currency}</span>
                                </div>

                                <div className="mono" style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.9rem' }}>
                                    {item.account?.accountNumber} · {item.account?.type} · {item.postedEntryCount} entries
                                </div>

                                <div style={{ display: 'flex', gap: '0.5rem' }}>
                                    <button
                                        type="button"
                                        className="btn btn-primary btn-sm"
                                        style={{ flex: 1 }}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setModalState({ type: 'topup', walletId: item.wallet.id });
                                        }}
                                    >
                                        <PlusCircle size={13} />
                                        <span>Top Up</span>
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        style={{ flex: 1 }}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setModalState({ type: 'transfer', walletId: item.wallet.id });
                                        }}
                                    >
                                        <Send size={13} />
                                        <span>Send</span>
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {selectedItem?.account?.id && (
                <StatementTable
                    accountId={selectedItem.account.id}
                    currency={selectedItem.wallet.currency}
                    refreshTrigger={refreshTick}
                />
            )}

            {isAuditorOrAdmin && <AdminAuditPanel refreshTrigger={refreshTick} />}

            {modalState.type === 'topup' && (
                <TopupModal
                    wallets={wallets}
                    initialWalletId={modalState.walletId}
                    onClose={() => setModalState({ type: null, walletId: null })}
                    onSettled={handleRefreshAll}
                />
            )}

            {modalState.type === 'transfer' && (
                <TransferModal
                    wallets={wallets}
                    initialWalletId={modalState.walletId}
                    onClose={() => setModalState({ type: null, walletId: null })}
                    onTransferComplete={handleRefreshAll}
                />
            )}
        </div>
    );
}
