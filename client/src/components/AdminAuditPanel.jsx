import { useEffect, useState } from 'react';
import { Scale, CheckCircle2, AlertCircle } from 'lucide-react';
import api from '../api/client.js';

export default function AdminAuditPanel({ refreshTrigger }) {
    const [trialBalance, setTrialBalance] = useState(null);
    const [platformSummary, setPlatformSummary] = useState(null);
    const [error, setError] = useState('');

    useEffect(() => {
        let cancelled = false;

        async function fetchAudit() {
            try {
                const [tbRes, platRes] = await Promise.all([
                    api.get('/api/ledger/trial-balance'),
                    api.get('/api/analytics/platform-summary')
                ]);
                if (!cancelled) {
                    setError('');
                    setTrialBalance(tbRes.data.data);
                    setPlatformSummary(platRes.data.data);
                }
            } catch (err) {
                if (!cancelled) {
                    setError(err?.response?.data?.message || 'Failed to load audit metrics');
                }
            }
        }

        fetchAudit();
        return () => {
            cancelled = true;
        };
    }, [refreshTrigger]);

    return (
        <div className="card" style={{ marginTop: '1.25rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <Scale size={18} color="var(--accent-amber)" />
                    <span>Platform Trial Balance &amp; Accounting Audit</span>
                </h3>
                {trialBalance && (
                    <span className={`pill ${trialBalance.isBalanced ? 'pill-emerald' : 'pill-rose'}`}>
                        {trialBalance.isBalanced ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />}
                        <span>
                            {trialBalance.isBalanced
                                ? 'INVARIANT VERIFIED: Σ Debits ≡ Σ Credits'
                                : 'IMBALANCE DETECTED'}
                        </span>
                    </span>
                )}
            </div>

            {error && <div className="alert alert-error">{error}</div>}

            {trialBalance && (
                <div className="kpi-grid">
                    <div className="kpi-box">
                        <div className="kpi-label">Grand Total Debits</div>
                        <div className="kpi-value mono">{trialBalance.grandTotalDebits}</div>
                    </div>
                    <div className="kpi-box">
                        <div className="kpi-label">Grand Total Credits</div>
                        <div className="kpi-value mono">{trialBalance.grandTotalCredits}</div>
                    </div>
                    <div className="kpi-box">
                        <div className="kpi-label">Imbalanced Posted Tx</div>
                        <div className="kpi-value mono">{trialBalance.imbalancedTransactionCount}</div>
                    </div>
                    <div className="kpi-box">
                        <div className="kpi-label">Chart of Accounts</div>
                        <div className="kpi-value mono">{trialBalance.accounts.length}</div>
                    </div>
                </div>
            )}

            {platformSummary?.summaryByAccountType && (
                <div className="table-wrap">
                    <table>
                        <thead>
                            <tr>
                                <th>Account Type</th>
                                <th style={{ textAlign: 'right' }}>Accounts</th>
                                <th style={{ textAlign: 'right' }}>Posted Entries</th>
                                <th style={{ textAlign: 'right' }}>Total Debits</th>
                                <th style={{ textAlign: 'right' }}>Total Credits</th>
                                <th style={{ textAlign: 'right' }}>Normal Net Balance</th>
                            </tr>
                        </thead>
                        <tbody>
                            {platformSummary.summaryByAccountType.map((row) => (
                                <tr key={row.accountType}>
                                    <td><strong>{row.accountType}</strong></td>
                                    <td className="mono" style={{ textAlign: 'right' }}>{row.accountCount}</td>
                                    <td className="mono" style={{ textAlign: 'right' }}>{row.postedEntryCount}</td>
                                    <td className="mono" style={{ textAlign: 'right' }}>{row.totalDebits}</td>
                                    <td className="mono" style={{ textAlign: 'right' }}>{row.totalCredits}</td>
                                    <td className="mono" style={{ textAlign: 'right', fontWeight: 600 }}>
                                        {row.netNormalBalance}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}
