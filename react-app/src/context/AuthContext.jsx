import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  clearAuthToken,
  getAuthToken,
  setAuthToken,
  setUnauthorizedHandler,
} from '../lib/apiClient';
import {
  fetchCurrentUserProfile,
  loginWithCredentials,
  logoutSession,
  registerCitizenAccount,
} from '../services/authService';

export const ROLE_DASHBOARD_ROUTES = Object.freeze({
  CITIZEN: '/dashboard/citizen',
  COLLECTION_PARTNER: '/dashboard/partner',
  RECYCLER: '/dashboard/recycler',
  ADMIN: '/dashboard/admin',
});

export const ROLE_LABELS = Object.freeze({
  CITIZEN: 'Citizen',
  COLLECTION_PARTNER: 'Collection Partner',
  RECYCLER: 'Recycler',
  ADMIN: 'Administrator',
});

export function getDashboardPathForRole(role) {
  return ROLE_DASHBOARD_ROUTES[role] || '/login';
}

export const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const [sessionNotice, setSessionNotice] = useState(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleUnauthorized = useCallback((error) => {
    clearAuthToken();
    if (!mountedRef.current) return;
    setUser(null);
    setSessionNotice(
      error?.message || 'Your session expired or is no longer valid. Please sign in again.'
    );
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(handleUnauthorized);
    return () => setUnauthorizedHandler(null);
  }, [handleUnauthorized]);

  // Hydrate database-authoritative user profile on initial mount / page refresh.
  // Never trusts any role cached in localStorage; always verifies against GET /api/v1/auth/me.
  const refreshUser = useCallback(async ({ signal } = {}) => {
    const token = getAuthToken();
    if (!token) {
      if (mountedRef.current) {
        setUser(null);
      }
      return null;
    }

    try {
      const response = await fetchCurrentUserProfile({ signal });
      const authoritativeUser = response?.user || null;
      if (!authoritativeUser || !authoritativeUser.isActive) {
        clearAuthToken();
        if (mountedRef.current) {
          setUser(null);
        }
        return null;
      }
      if (mountedRef.current) {
        setUser(authoritativeUser);
      }
      return authoritativeUser;
    } catch (error) {
      if (error?.name === 'AbortError') {
        return null;
      }
      if (error?.status === 401 || error?.status === 403 || error?.status === 404) {
        clearAuthToken();
        if (mountedRef.current) {
          setUser(null);
          if (error.status === 403) {
            setSessionNotice(error.message);
          }
        }
      }
      return null;
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function initAuth() {
      await refreshUser({ signal: controller.signal });
      if (active && mountedRef.current) {
        setIsInitializing(false);
      }
    }

    initAuth();

    return () => {
      active = false;
      controller.abort();
    };
  }, [refreshUser]);

  const login = useCallback(async ({ email, password }) => {
    setSessionNotice(null);
    const data = await loginWithCredentials({ email, password });
    if (!data?.token) {
      throw new Error('Authentication succeeded without a valid session token.');
    }

    setAuthToken(data.token);

    // Fetch authoritative profile from /api/v1/auth/me right after login
    try {
      const profileRes = await fetchCurrentUserProfile();
      const verifiedUser = profileRes?.user || data.user;
      if (mountedRef.current) {
        setUser(verifiedUser);
      }
      return verifiedUser;
    } catch {
      const fallbackUser = data.user || null;
      if (mountedRef.current) {
        setUser(fallbackUser);
      }
      return fallbackUser;
    }
  }, []);

  const register = useCallback(async (payload) => {
    setSessionNotice(null);
    return registerCitizenAccount(payload);
  }, []);

  const logout = useCallback(async () => {
    const token = getAuthToken();
    try {
      if (token) {
        await logoutSession();
      }
    } catch {
      // Stateless JWT logout: always clear local token even if server is unreachable
    } finally {
      clearAuthToken();
      if (mountedRef.current) {
        setUser(null);
        setSessionNotice(null);
      }
    }
  }, []);

  const clearSessionNotice = useCallback(() => {
    setSessionNotice(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      isAuthenticated: Boolean(user),
      isInitializing,
      sessionNotice,
      clearSessionNotice,
      login,
      register,
      logout,
      refreshUser,
      getDashboardPathForRole,
    }),
    [
      user,
      isInitializing,
      sessionNotice,
      clearSessionNotice,
      login,
      register,
      logout,
      refreshUser,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
