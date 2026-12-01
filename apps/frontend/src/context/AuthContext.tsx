'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  clearStoredTokens,
  deleteMe,
  getMe,
  getSettings,
  getStoredTokens,
  loginUser,
  logoutUser,
  onSessionExpired,
  registerUser,
  updateMe,
} from '@/lib/api';
import type { ThemeMode, UserProfileDto, UserSettingsDto } from '@/lib/types';

export interface AuthContextValue {
  user: UserProfileDto | null;
  settings: UserSettingsDto | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  theme: ThemeMode;
  login: (payload: { email: string; password: string }) => Promise<UserProfileDto>;
  register: (payload: {
    email: string;
    username: string;
    password: string;
    displayName?: string;
    timeZone?: string;
  }) => Promise<UserProfileDto>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
  refreshSettings: () => Promise<UserSettingsDto | null>;
  setSettingsState: (next: UserSettingsDto | null) => void;
  updateProfile: (payload: {
    username?: string;
    displayName?: string | null;
    timeZone?: string;
    avatarUrl?: string | null;
    coverUrl?: string | null;
    coverPositionX?: number;
    coverPositionY?: number;
  }) => Promise<UserProfileDto>;
  deleteAccount: () => Promise<void>;
  applyTheme: (theme: ThemeMode) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function applyDocumentTheme(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', theme.toLowerCase());
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfileDto | null>(null);
  const [settings, setSettings] = useState<UserSettingsDto | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [theme, setTheme] = useState<ThemeMode>('DARK');

  const applyTheme = useCallback((nextTheme: ThemeMode) => {
    setTheme(nextTheme);
    applyDocumentTheme(nextTheme);
  }, []);

  const setSettingsState = useCallback(
    (next: UserSettingsDto | null) => {
      setSettings(next);
      if (next?.theme) {
        applyTheme(next.theme);
      }
    },
    [applyTheme],
  );

  const refreshSettings = useCallback(async (): Promise<UserSettingsDto | null> => {
    try {
      const loaded = await getSettings();
      setSettings(loaded);
      if (loaded?.theme) {
        applyTheme(loaded.theme);
      }
      return loaded;
    } catch {
      return null;
    }
  }, [applyTheme]);

  const refreshSession = useCallback(async () => {
    const { accessToken, refreshToken } = getStoredTokens();
    if (!accessToken && !refreshToken) {
      setUser(null);
      setSettings(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      const [me, loadedSettings] = await Promise.all([
        getMe(),
        getSettings().catch(() => null),
      ]);
      setUser(me);
      setSettings(loadedSettings);
      if (loadedSettings?.theme) {
        applyTheme(loadedSettings.theme);
      }
    } catch {
      clearStoredTokens();
      setUser(null);
      setSettings(null);
    } finally {
      setIsLoading(false);
    }
  }, [applyTheme]);

  useEffect(() => {
    applyDocumentTheme(theme);
  }, [theme]);

  useEffect(() => {
    void refreshSession();
    const unsubscribe = onSessionExpired(() => {
      setUser(null);
      setSettings(null);
    });
    return unsubscribe;
  }, [refreshSession]);

  const login = useCallback(
    async (payload: { email: string; password: string }) => {
      const res = await loginUser(payload);
      setUser(res.user);
      const loadedSettings = await getSettings().catch(() => null);
      setSettings(loadedSettings);
      if (loadedSettings?.theme) {
        applyTheme(loadedSettings.theme);
      }
      return res.user;
    },
    [applyTheme],
  );

  const register = useCallback(
    async (payload: {
      email: string;
      username: string;
      password: string;
      displayName?: string;
      timeZone?: string;
    }) => {
      const res = await registerUser(payload);
      setUser(res.user);
      const loadedSettings = await getSettings().catch(() => null);
      setSettings(loadedSettings);
      if (loadedSettings?.theme) {
        applyTheme(loadedSettings.theme);
      }
      return res.user;
    },
    [applyTheme],
  );

  const logout = useCallback(async () => {
    await logoutUser();
    setUser(null);
    setSettings(null);
  }, []);

  const updateProfile = useCallback(
    async (payload: {
      username?: string;
      displayName?: string | null;
      timeZone?: string;
      avatarUrl?: string | null;
      coverUrl?: string | null;
      coverPositionX?: number;
      coverPositionY?: number;
    }) => {
      const updated = await updateMe(payload);
      setUser(updated);
      return updated;
    },
    [],
  );

  const deleteAccount = useCallback(async () => {
    await deleteMe();
    setUser(null);
    setSettings(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      settings,
      isLoading,
      isAuthenticated: Boolean(user),
      theme,
      login,
      register,
      logout,
      refreshSession,
      refreshSettings,
      setSettingsState,
      updateProfile,
      deleteAccount,
      applyTheme,
    }),
    [
      user,
      settings,
      isLoading,
      theme,
      login,
      register,
      logout,
      refreshSession,
      refreshSettings,
      setSettingsState,
      updateProfile,
      deleteAccount,
      applyTheme,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

const FALLBACK_AUTH: AuthContextValue = {
  user: null,
  settings: null,
  isLoading: false,
  isAuthenticated: false,
  theme: 'DARK',
  login: async (payload) => (await loginUser(payload)).user,
  register: async (payload) => (await registerUser(payload)).user,
  logout: logoutUser,
  refreshSession: async () => undefined,
  refreshSettings: async () => null,
  setSettingsState: () => undefined,
  updateProfile: updateMe,
  deleteAccount: deleteMe,
  applyTheme: applyDocumentTheme,
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  return ctx ?? FALLBACK_AUTH;
}
