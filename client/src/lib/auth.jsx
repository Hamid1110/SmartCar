import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { api, getToken, setToken, startLive, stopLive, useLive } from './api.js';

const AuthCtx = createContext(null);
const MetaCtx = createContext(null);
const BrandCtx = createContext({});

// ---------- branding: apply the company colour to the whole UI ------------
const hexToRgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const mix = (rgb, to, t) => rgb.map((c, i) => Math.round(c + (to[i] - c) * t));
export function applyBrandColor(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return;
  const base = hexToRgb(hex), W = [255, 255, 255], K = [0, 0, 0];
  const set = (k, v) => document.documentElement.style.setProperty(`--brand-${k}`, v.join(' '));
  set(50, mix(base, W, 0.93)); set(100, mix(base, W, 0.84)); set(500, mix(base, W, 0.18)); set(600, base); set(700, mix(base, K, 0.18));
}
export function BrandProvider({ children }) {
  const [brand, setBrand] = useState({});
  const load = useCallback(() => api('/branding').then((b) => { setBrand(b); applyBrandColor(b.primary_color); }).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  useLive(['branding'], load);
  return <BrandCtx.Provider value={{ ...brand, reload: load }}>{children}</BrandCtx.Provider>;
}
export const useBrand = () => useContext(BrandCtx);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: !!getToken(), user: null, permissions: {}, features: {}, meta: null });

  const refresh = useCallback(async () => {
    if (!getToken()) return setState({ loading: false, user: null, permissions: {}, features: {}, meta: null });
    try {
      const [me, meta] = await Promise.all([api('/auth/me'), api('/meta')]);
      setState({ loading: false, user: me.user, permissions: me.permissions, features: me.features || {}, dbMode: me.dbMode, meta });
      startLive();
    } catch {
      setToken(null);
      setState({ loading: false, user: null, permissions: {}, features: {}, meta: null });
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  // permission changes made by an admin apply live, without re-login
  useLive(['security'], () => { if (getToken()) api('/auth/me').then((me) => setState((s) => ({ ...s, permissions: me.permissions, features: me.features || {} }))).catch(() => {}); });
  useEffect(() => {
    const out = () => { stopLive(); setState({ loading: false, user: null, permissions: {}, features: {}, meta: null }); };
    window.addEventListener('scm:logout', out);
    return () => window.removeEventListener('scm:logout', out);
  }, []);

  const login = async (email, password) => {
    const { token } = await api('/auth/login', { method: 'POST', body: { email, password } });
    setToken(token);
    await refresh();
  };
  const logout = async () => {
    try { await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
    setToken(null); stopLive();
    setState({ loading: false, user: null, permissions: {}, features: {}, meta: null });
  };
  /** can('crm') / can('crm','update') → module access;  can('crm.bookings.deliver') → individual feature switch */
  const can = useCallback((module, action = 'read') => {
    if (!state.user) return false;
    if (module.includes('.')) return state.features[module] !== false && (state.features[module] === true || state.user.role_code === 'admin');
    if (state.permissions === 'all') return true;
    return !!state.permissions?.[module]?.[action];
  }, [state.user, state.features, state.permissions]);
  return (
    <AuthCtx.Provider value={{ ...state, login, logout, can, refresh }}>
      <MetaCtx.Provider value={state.meta}>{children}</MetaCtx.Provider>
    </AuthCtx.Provider>
  );
}

export const useAuth = () => useContext(AuthCtx);
export const useCan = () => useContext(AuthCtx)?.can || (() => true);
export const useMeta = () => useContext(MetaCtx) || { branches: [], models: [], consultants: [], enums: {}, banks: [], templates: [], mechanics: [] };
