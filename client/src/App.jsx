import { ShieldCheck, LogOut } from 'lucide-react';
import { AuthProvider } from './context/AuthContext.jsx';
import { useAuth } from './context/useAuth.js';
import AuthPage from './pages/AuthPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';

function AppContent() {
    const { user, loading, logout } = useAuth();

    if (loading) {
        return (
            <div className="auth-wrapper">
                <div style={{ color: 'var(--text-secondary)' }}>Restoring encrypted session...</div>
            </div>
        );
    }

    if (!user) {
        return <AuthPage />;
    }

    return (
        <div className="app-container">
            <header className="topbar">
                <div className="brand">
                    <span className="brand-badge">
                        <ShieldCheck size={20} />
                    </span>
                    <div>
                        <div>PayShield</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 400 }}>
                            {user.fullName} · {user.email} ({user.role})
                        </div>
                    </div>
                </div>

                <button type="button" className="btn btn-secondary" onClick={logout}>
                    <LogOut size={15} />
                    <span>Logout</span>
                </button>
            </header>

            <DashboardPage />
        </div>
    );
}

export default function App() {
    return (
        <AuthProvider>
            <AppContent />
        </AuthProvider>
    );
}
