'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useAuth as useClerkAuth, useClerk, useUser as useClerkUser } from '@clerk/nextjs';
import {
  clearAccessTokenCache,
  deleteMe,
  getMe,
  getSettings,
  setAccessTokenProvider,
  updateMe,
  updateSettings,
} from '@/lib/api';
import {
  applyPureBlackToDom,
  extractUiPrefsFromSettings,
  loadLocalUiPrefs,
  saveLocalUiPrefs,
} from '@/lib/preferences';
import type {
  ThemeMode,
  UserProfileDto,
  UserSettingsDto,
  UserSocialLinksDto,
} from '@/lib/types';

export const CLERK_LOGIN_URL = '/login';
export const CLERK_SIGNUP_URL = '/cadastro';
const THEME_STORAGE_KEY = 'cinematch:theme';

export interface UpdateProfilePayload {
  username?: string;
  displayName?: string | null;
  bio?: string | null;
  socialLinks?: UserSocialLinksDto | null;
  isPrivateProfile?: boolean;
  shareActivity?: boolean;
  timeZone?: string;
  avatarUrl?: string | null;
  coverUrl?: string | null;
  coverPositionX?: number;
  coverPositionY?: number;
  emailNotificationsEnabled?: boolean;
}

export interface AuthContextValue {
  user: UserProfileDto | null;
  settings: UserSettingsDto | null;
  loading: boolean;
  isLoading: boolean;
  isAuthenticated: boolean;
  authError: string | null;
  theme: ThemeMode;
  resolvedTheme?: 'dark' | 'light';
  loginUrl: string;
  signupUrl: string;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
  refreshSession: () => Promise<void>;
  refreshSettings: () => Promise<UserSettingsDto | null>;
  clearAuthError: () => void;
  setUserState: (next: UserProfileDto | null) => void;
  setSettingsState: (next: UserSettingsDto | null) => void;
  updateProfile: (payload: UpdateProfilePayload) => Promise<UserProfileDto>;
  deleteAccount: () => Promise<void>;
  applyTheme: (theme: ThemeMode) => void;
  toggleTheme?: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function resolveEffectiveTheme(theme: ThemeMode): 'dark' | 'light' {
  if (theme === 'LIGHT') return 'light';
  if (theme === 'DARK') return 'dark';
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return 'dark';
}

export function applyDocumentTheme(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', theme.toLowerCase());
}

export function applyDocumentPreferences(settings: UserSettingsDto | null): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute(
    'data-reduced-motion',
    settings?.reducedMotion ? 'true' : 'false',
  );
  document.documentElement.setAttribute(
    'data-density',
    settings?.collectionDensity === 'COMPACT' ? 'compact' : 'comfortable',
  );
  const uiPrefs = settings ? extractUiPrefsFromSettings(settings) : loadLocalUiPrefs();
  if (settings) {
    saveLocalUiPrefs(uiPrefs);
  }
  applyPureBlackToDom(Boolean(uiPrefs.pureBlack));
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn, userId: clerkUserId, getToken } = useClerkAuth();
  const { user: clerkUser } = useClerkUser();
  const { signOut } = useClerk();

  const [user, setUser] = useState<UserProfileDto | null>(null);
  const [settings, setSettings] = useState<UserSettingsDto | null>(null);
  const [isHydrating, setIsHydrating] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeMode>('DARK');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'DARK' || saved === 'LIGHT' || saved === 'SYSTEM') {
        setTheme(saved);
        applyDocumentTheme(saved);
      }
    } catch {
      // Ignora indisponibilidade de localStorage
    }
  }, []);

  const getTokenRef = useRef(getToken);
  getTokenRef.current = getToken;

  useEffect(() => {
    if (!isLoaded) {
      return;
    }
    if (!isSignedIn) {
      setAccessTokenProvider(null);
      return;
    }
    setAccessTokenProvider(async (forceRefresh = false) => {
      try {
        return await getTokenRef.current({ skipCache: forceRefresh });
      } catch {
        return null;
      }
    });
  }, [isLoaded, isSignedIn]);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const applyTheme = useCallback((nextTheme: ThemeMode) => {
    setTheme(nextTheme);
    applyDocumentTheme(nextTheme);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
      } catch {
        // Ignora indisponibilidade de localStorage
      }
    }
  }, []);

  const setUserState = useCallback((next: UserProfileDto | null) => {
    setUser(next);
  }, []);

  const setSettingsState = useCallback(
    (next: UserSettingsDto | null) => {
      setSettings(next);
      applyDocumentPreferences(next);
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
      applyDocumentPreferences(loaded);
      if (loaded?.theme) {
        applyTheme(loaded.theme);
      }
      return loaded;
    } catch {
      return null;
    }
  }, [applyTheme]);

  const refreshMe = useCallback(async () => {
    setIsHydrating(true);
    setAuthError(null);
    if (isSignedIn) {
      setAccessTokenProvider(async (forceRefresh = false) => {
        try {
          return await getTokenRef.current({ skipCache: forceRefresh });
        } catch {
          return null;
        }
      });
    }
    try {
      const [me, loadedSettings] = await Promise.all([
        getMe(),
        getSettings().catch(() => null),
      ]);
      setUser(me);
      setSettings(loadedSettings);
      applyDocumentPreferences(loadedSettings);
      if (loadedSettings?.theme) {
        applyTheme(loadedSettings.theme);
      }
    } catch (err) {
      const message =
        err instanceof Error && err.message.trim().length > 0
          ? err.message
          : 'Não foi possível validar sua sessão no Claquet.';
      console.error('[AuthContext] Falha ao sincronizar sessão Clerk com o backend:', err);
      clearAccessTokenCache();
      setUser(null);
      setSettings(null);
      applyDocumentPreferences(null);
      setAuthError(message);
    } finally {
      setIsHydrating(false);
    }
  }, [applyTheme, isSignedIn]);

  useEffect(() => {
    applyDocumentTheme(theme);
  }, [theme]);

  const clerkIdentity = isSignedIn ? clerkUserId ?? clerkUser?.id ?? 'authenticated' : null;

  useEffect(() => {
    if (!isLoaded) {
      setIsHydrating(true);
      return;
    }
    if (!clerkIdentity) {
      setAccessTokenProvider(null);
      clearAccessTokenCache();
      setUser(null);
      setSettings(null);
      applyDocumentPreferences(null);
      setAuthError(null);
      setIsHydrating(false);
      return;
    }
    void refreshMe();
  }, [isLoaded, clerkIdentity, refreshMe]);

  const logout = useCallback(async () => {
    setAccessTokenProvider(null);
    clearAccessTokenCache();
    setUser(null);
    setSettings(null);
    applyDocumentPreferences(null);
    setAuthError(null);
    try {
      await signOut({ redirectUrl: '/' });
    } catch {
      if (typeof window !== 'undefined') {
        window.location.assign('/');
      }
    }
  }, [signOut]);

  const updateProfile = useCallback(async (payload: UpdateProfilePayload) => {
    const updated = await updateMe(payload);
    setUser(updated);
    return updated;
  }, []);

  const deleteAccount = useCallback(async () => {
    await deleteMe();
    await logout();
  }, [logout]);

  const toggleTheme = useCallback(async () => {
    const currentEffective = resolveEffectiveTheme(theme);
    const nextTheme: ThemeMode = currentEffective === 'dark' ? 'LIGHT' : 'DARK';
    applyTheme(nextTheme);
    if (user) {
      try {
        const updated = await updateSettings({ theme: nextTheme });
        setSettingsState(updated);
      } catch {
        // Mantém alternância local mesmo em falha transitória
      }
    }
  }, [applyTheme, setSettingsState, theme, user]);

  const isLoading = !isLoaded || isHydrating;
  const resolvedTheme = resolveEffectiveTheme(theme);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      settings,
      loading: isLoading,
      isLoading,
      isAuthenticated: Boolean(user),
      authError,
      theme,
      resolvedTheme,
      loginUrl: CLERK_LOGIN_URL,
      signupUrl: CLERK_SIGNUP_URL,
      logout,
      refreshMe,
      refreshSession: refreshMe,
      refreshSettings,
      clearAuthError,
      setUserState,
      setSettingsState,
      updateProfile,
      deleteAccount,
      applyTheme,
      toggleTheme,
    }),
    [
      user,
      settings,
      isLoading,
      authError,
      theme,
      resolvedTheme,
      logout,
      refreshMe,
      refreshSettings,
      clearAuthError,
      setUserState,
      setSettingsState,
      updateProfile,
      deleteAccount,
      applyTheme,
      toggleTheme,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth deve ser utilizado dentro de AuthProvider.');
  }
  return ctx;
}
