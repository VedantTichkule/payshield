import { useState } from 'react';
import { ShieldCheck, ArrowRight } from 'lucide-react';
import { useAuth } from '../context/useAuth.js';

export default function AuthPage() {
    const { login, register } = useAuth();
    const [mode, setMode] = useState('login');
    const [fullName, setFullName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [submitting, setSubmitting] = useState(false);

    async function handleSubmit(e) {
        e.preventDefault();
        setError('');
        setSubmitting(true);

        try {
            if (mode === 'register') {
                await register({ fullName, email, password });
            } else {
                await login({ email, password });
            }
        } catch (err) {
            setError(err?.response?.data?.message || 'Authentication failed. Check server connection.');
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <div className="auth-wrapper">
            <div className="card auth-card">
                <div className="brand" style={{ marginBottom: '0.4rem' }}>
                    <span className="brand-badge">
                        <ShieldCheck size={20} />
                    </span>
                    <span>PayShield</span>
                </div>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', marginTop: 0, marginBottom: '1.25rem' }}>
                    Double-Entry Ledger &amp; Idempotent Payment Engine
                </p>

                <div className="tab-row">
                    <button
                        type="button"
                        className={`tab-btn ${mode === 'login' ? 'active' : ''}`}
                        onClick={() => { setMode('login'); setError(''); }}
                    >
                        Sign In
                    </button>
                    <button
                        type="button"
                        className={`tab-btn ${mode === 'register' ? 'active' : ''}`}
                        onClick={() => { setMode('register'); setError(''); }}
                    >
                        Create Account
                    </button>
                </div>

                {error && <div className="alert alert-error">{error}</div>}

                <form onSubmit={handleSubmit}>
                    {mode === 'register' && (
                        <div className="field">
                            <label htmlFor="fullName">Full Name</label>
                            <input
                                id="fullName"
                                className="input"
                                type="text"
                                placeholder="Alice Johnson"
                                value={fullName}
                                onChange={(e) => setFullName(e.target.value)}
                                required
                            />
                        </div>
                    )}

                    <div className="field">
                        <label htmlFor="email">Email Address</label>
                        <input
                            id="email"
                            className="input"
                            type="email"
                            placeholder="alice@payshield.dev"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            required
                        />
                    </div>

                    <div className="field">
                        <label htmlFor="password">Password</label>
                        <input
                            id="password"
                            className="input"
                            type="password"
                            placeholder="Minimum 8 characters"
                            minLength={8}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            required
                        />
                    </div>

                    <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={submitting}>
                        <span>{submitting ? 'Authenticating...' : mode === 'login' ? 'Sign In' : 'Create Account'}</span>
                        <ArrowRight size={16} />
                    </button>
                </form>
            </div>
        </div>
    );
}