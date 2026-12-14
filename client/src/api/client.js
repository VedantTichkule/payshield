import axios from 'axios';

let accessToken = null;
let refreshPromise = null;

export function setAccessToken(token) {
    accessToken = token;
}

export function getAccessToken() {
    return accessToken;
}

export const api = axios.create({
    baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000',
    withCredentials: true,
    headers: {
        'Content-Type': 'application/json'
    }
});

export async function refreshSession() {
    if (!refreshPromise) {
        refreshPromise = api.post('/api/auth/refresh')
            .then((res) => {
                const { user, accessToken: nextToken } = res.data.data;
                setAccessToken(nextToken);
                return {
                    user, accessToken: nextToken
                };
            })
            .catch((err) => {
                setAccessToken(null);
                throw err;
            })
            .finally(() => {
                refreshPromise = null;
            });
    }
    return refreshPromise;
}

api.interceptors.request.use((config) => {
    if (accessToken) {
        config.headers.Authorization = `Bearer ${accessToken}`;
    }
    return config;
});

api.interceptors.response.use(
    (response) => response,
    async (error) => {
        const originalRequest = error.config;
        const isAuthRoute = originalRequest?.url?.includes('/api/auth/');

        if (error.response?.status === 401 && !originalRequest?._retry && !isAuthRoute) {
            originalRequest._retry = true;
            try {
                const { accessToken: nextToken } = await refreshSession();
                originalRequest.headers.Authorization = `Bearer ${nextToken}`;
                return api(originalRequest);
            } catch (refreshError) {
                return Promise.reject(refreshError);
            }
        }
        return Promise.reject(error);
    }
);
export default api;