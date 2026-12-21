import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { api } from '../services/api.js';

const AuthContext = createContext(null);
const KEY = 'krikbuzz.session';

// sessionStorage (not localStorage): the token disappears when the tab closes. The backend remains the source of truth.
const load = () => { try { return JSON.parse(sessionStorage.getItem(KEY)) || null; } catch { return null; } };

export function AuthProvider({ children }) {
  const [session, setSession] = useState(load);
  const save = useCallback((s) => { sessionStorage.setItem(KEY, JSON.stringify(s)); setSession(s); }, []);

  const value = useMemo(() => ({
    user: session?.user ?? null,
    token: session?.token ?? null,
    login: async (email, password) => save(await api('/auth/login', { method: 'POST', body: { email, password } })),
    signup: async (name, email, password) => save(await api('/auth/signup', { method: 'POST', body: { name, email, password } })),
    logout: () => { sessionStorage.removeItem(KEY); setSession(null); },
  }), [session, save]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export const useAuth = () => useContext(AuthContext);
