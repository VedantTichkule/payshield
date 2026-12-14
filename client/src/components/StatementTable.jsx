import { useEffect, useState } from 'react';
import { FileSpreadsheet, RefreshCw } from 'lucide-react';
import api from '../api/client.js';

async function fetchStatementPayload({ accountId, fromDate, toDate }) {
    const params = { limit: 25, offset: 0 };
    if (fromDate) params.from = fromDate;
    if (toDate) params.to = toDate;

    const [stmtRes, dailyRes] = await Promise.all([
        api.get(`/api/analytics/accounts/${accountId}/statement`, { params }),
        api.get(`/api/analytics/accounts/${accountId}/daily-summary`, { params: { days: 14 } })
    ]);

    return {
        statement: stmtRes.data.data,
        days: dailyRes.data.data.days || []
    };
}

export default function StatementTable({ accountId, currency, refreshTrigger }) {
    const [fromDate, setFromDate] = useState('');
    const [toDate, setToDate] = useState('');
    const [statement, setStatement] = useState(null);
    const [dailyDays, setDailyDays] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        if (!accountId) return undefined;
        let cancelled = false;

        async function loadInitialStatement() {
            try {
                const payload = await fetchStatementPayload({ accountId, fromDate, toDate });
                if (!cancelled) {
                    setError('');
                    setStatement(payload.statement);
                    setDailyDays(payload.days);
                }
            } catch (err) {
                if (!cancelled) {
                    setError(err?.response?.data?.message || 'Failed to load statement');
                }
            }
        }

        loadInitialStatement();
        return () => {
            cancelled = true;
        };
    }, [accountId, fromDate, toDate, refreshTrigger]);

    async function handleManualRefresh() {
        if (!accountId) return;
        setLoading(true);
        setError('');
        try {
            const payload = await fetchStatementPayload({ accountId, fromDate, toDate });
            setStatement(payload.statement);
            setDailyDays(payload.days);
        } catch (err) {
            setError(err?.response?.data?.message || 'Failed to load statement');
        } finally {
            setLoading(false);
        }
    }

    if (!accountId) {
        return null;
    }

    return (
        <div className="card" style={{ marginTop: '1.25rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
                <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <FileSpreadsheet size={18} color="var(--accent-emerald)" />
                    <span>Account Statement (SQL CTE &amp; Running Balance Window Function)</span>
                </h3>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <input
                        type="date"
                        className="input"
                        style={{ width: 'auto', padding: '0.4rem 0.6rem' }}
                        value={fromDate}
                        onChange={(e) => setFromDate(e.target.value)}
                    />
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>to</span>
                    <input
                        type="date"
                        className="input"
                        style={{ width: 'auto', padding: '0.4rem 0.6rem' }}
                        value={toDate}
                        onChange={(e) => setToDate(e.target.value)}
                    />
                    <button type="button" className="btn btn-secondary btn-sm" onClick={handleManualRefresh} disabled={loading}>
                        <RefreshCw size={14} />
                        <span>Refresh</span>
                    </button>
                </div>
            </div>

            {error && <div className="alert alert-error">{error}</div>}

            {statement && (
                <>
                    <div className="kpi-grid">
                        <div className="kpi-box">
                            <div className="kpi-label">Opening Balance</div>
                            <div className="kpi-value mono">{statement.period.openingBalance} {currency}</div>
                        </div>
                        <div className="kpi-box">
                            <div className="kpi-label">Period Credits</div>
                            <div className="kpi-value mono" style={{ color: 'var(--accent-emerald)' }}>
                                +{statement.period.periodCredits}
                            </div>
                        </div>
                        <div className="kpi-box">
                            <div className="kpi-label">Period Debits</div>
                            <div className="kpi-value mono" style={{ color: 'var(--accent-rose)' }}>
                                -{statement.period.periodDebits}
                            </div>
                        </div>
                        <div className="kpi-box">
                            <div className="kpi-label">Closing Balance</div>
                            <div className="kpi-value mono">{statement.period.closingBalance} {currency}</div>
                        </div>
                    </div>

                    <div className="table-wrap">
                        <table>
                            <thead>
                                <tr>
                                    <th>Posted At</th>
                                    <th>Reference</th>
                                    <th>Description</th>
                                    <th>Leg</th>
                                    <th style={{ textAlign: 'right' }}>Amount</th>
                                    <th style={{ textAlign: 'right' }}>Running Balance</th>
                                </tr>
                            </thead>
                            <tbody>
                                {statement.entries.length === 0 ? (
                                    <tr>
                                        <td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '1.5rem' }}>
                                            No posted ledger entries for this account yet.
                                        </td>
                                    </tr>
                                ) : (
                                    statement.entries.map((entry) => (
                                        <tr key={entry.entryId}>
                                            <td style={{ color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                                                {new Date(entry.postedAt).toLocaleString()}
                                            </td>
                                            <td className="mono" style={{ fontSize: '0.78rem' }}>{entry.referenceId}</td>
                                            <td>{entry.description}</td>
                                            <td>
                                                <span className={`pill ${entry.direction === 'credit' ? 'pill-emerald' : 'pill-rose'}`}>
                                                    {entry.direction.toUpperCase()}
                                                </span>
                                            </td>
                                            <td
                                                className="mono"
                                                style={{
                                                    textAlign: 'right',
                                                    color: entry.direction === 'credit' ? 'var(--accent-emerald)' : 'var(--accent-rose)'
                                                }}
                                            >
                                                {entry.direction === 'credit' ? '+' : '-'}{entry.amount}
                                            </td>
                                            <td className="mono" style={{ textAlign: 'right', fontWeight: 600 }}>
                                                {entry.runningBalance}
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>

                    {dailyDays.length > 0 && (
                        <div style={{ marginTop: '1.35rem' }}>
                            <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.6rem' }}>
                                Daily Cashflow Summary (End-of-Day Cumulative Balance)
                            </div>
                            <div className="table-wrap">
                                <table>
                                    <thead>
                                        <tr>
                                            <th>Date</th>
                                            <th style={{ textAlign: 'right' }}>Entries</th>
                                            <th style={{ textAlign: 'right' }}>Credits</th>
                                            <th style={{ textAlign: 'right' }}>Debits</th>
                                            <th style={{ textAlign: 'right' }}>Net Change</th>
                                            <th style={{ textAlign: 'right' }}>EOD Balance</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {dailyDays.map((day) => (
                                            <tr key={day.date}>
                                                <td className="mono">{day.date}</td>
                                                <td className="mono" style={{ textAlign: 'right' }}>{day.transactionCount}</td>
                                                <td className="mono" style={{ textAlign: 'right', color: 'var(--accent-emerald)' }}>
                                                    +{day.totalCredits}
                                                </td>
                                                <td className="mono" style={{ textAlign: 'right', color: 'var(--accent-rose)' }}>
                                                    -{day.totalDebits}
                                                </td>
                                                <td className="mono" style={{ textAlign: 'right' }}>{day.netChange}</td>
                                                <td className="mono" style={{ textAlign: 'right', fontWeight: 600 }}>
                                                    {day.endOfDayBalance}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
