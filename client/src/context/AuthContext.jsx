import { useEffect, useState } from 'react';
import { api, refreshSession, setAccessToken } from '../api/client.js';
import { AuthContext } from './authContextInstance.js';

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let cancelled = false;

        async function bootstrapSession() {
            try {
                const { user: restoredUser } = await refreshSession();
                if (!cancelled) {
                    setUser(restoredUser);
                }
            } catch {
                if (!cancelled) {
                    setUser(null);
                }
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        }

        bootstrapSession();
        return () => {
            cancelled = true;
        };
    }, []);

    async function register({ fullName, email, password }) {
        const res = await api.post('/api/auth/register', { fullName, email, password });
        const { user: createdUser, accessToken } = res.data.data;
        setAccessToken(accessToken);
        setUser(createdUser);
        return createdUser;
    }

    async function login({ email, password }) {
        const res = await api.post('/api/auth/login', { email, password });
        const { user: loggedInUser, accessToken } = res.data.data;
        setAccessToken(accessToken);
        setUser(loggedInUser);
        return loggedInUser;
    }

    async function logout() {
        try {
            await api.post('/api/auth/logout');
        } finally {
            setAccessToken(null);
            setUser(null);
        }
    }

    return (
        <AuthContext.Provider value={{ user, loading, register, login, logout }}>
            {children}
        </AuthContext.Provider>
    );
}
