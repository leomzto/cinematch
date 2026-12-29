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
import {
  apiRequest,
  clearApiResponseCache,
  getTvSessionToken,
  setTvSessionToken,
} from '@/lib/api';
import { invalidateTitleStreamsCache } from '@/lib/tv-stream-prefetch';

export interface TVAuthUser {
  id: string;
  email: string;
  displayName?: string | null;
  avatarUrl?: string | null;
}

interface AuthContextValue {
  user: TVAuthUser | null;
  loading: boolean;
  logout: () => Promise<void>;
  refreshUser: (optimisticUser?: TVAuthUser | null) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: false,
  logout: async () => {},
  refreshUser: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<TVAuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const authGenerationRef = useRef(0);
  const inFlightRefreshRef = useRef<Promise<void> | null>(null);

  const refreshUser = useCallback(async (optimisticUser?: TVAuthUser | null) => {
    if (inFlightRefreshRef.current && !optimisticUser?.id) {
      return inFlightRefreshRef.current;
    }

    const gen = authGenerationRef.current;
    const token = getTvSessionToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    if (optimisticUser?.id) {
      setUser(optimisticUser);
    }

    const task = (async () => {
      try {
        const me = await apiRequest<TVAuthUser>('/auth/me', { cache: 'no-store' });
        if (gen !== authGenerationRef.current) return;
        if (me?.id) {
          setUser(me);
        }
      } catch (err) {
        if (gen !== authGenerationRef.current) return;
        const statusCode = (err as { statusCode?: number } | null)?.statusCode;
        if (statusCode === 401) {
          setTvSessionToken(null);
          clearApiResponseCache();
          invalidateTitleStreamsCache();
          setUser(null);
          setLoading(false);
          return;
        }
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timeoutId = controller ? setTimeout(() => controller.abort(), 8000) : null;
        try {
          const directRes = await fetch('https://cinematch-azure.vercel.app/api/v1/auth/me', {
            method: 'GET',
            cache: 'no-store',
            headers: { 'X-Claquet-Tv-Token': token },
            signal: controller?.signal,
          });
          if (gen !== authGenerationRef.current) return;
          if (directRes.status === 401) {
            setTvSessionToken(null);
            clearApiResponseCache();
            invalidateTitleStreamsCache();
            setUser(null);
          } else if (directRes.ok) {
            const me = (await directRes.json()) as TVAuthUser;
            if (gen !== authGenerationRef.current) return;
            if (me?.id) {
              setUser(me);
            }
          }
        } catch {
          // Preserva o usuário atual/otimista em erros transitórios de rede
        } finally {
          if (timeoutId !== null) {
            clearTimeout(timeoutId);
          }
        }
      } finally {
        if (inFlightRefreshRef.current === task) {
          inFlightRefreshRef.current = null;
        }
        setLoading(false);
      }
    })();

    inFlightRefreshRef.current = task;
    return task;
  }, []);

  useEffect(() => {
    void refreshUser();
    const onAuthChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ token?: string; user?: TVAuthUser | null }>)?.detail;
      if (detail?.token) {
        setTvSessionToken(detail.token);
      }
      void refreshUser(detail?.user ?? null);
    };
    const onOnline = () => {
      if (getTvSessionToken()) {
        void refreshUser();
      }
    };
    const onVisibilityChange = () => {
      const hidden =
        document.visibilityState === 'hidden' ||
        Boolean((document as Document & { webkitHidden?: boolean }).webkitHidden);
      if (!hidden && getTvSessionToken()) {
        void refreshUser();
      }
    };
    window.addEventListener('claquet-tv-auth-changed', onAuthChanged);
    window.addEventListener('online', onOnline);
    window.addEventListener('pageshow', onOnline);
    window.addEventListener('claquet:tv-relaunch', onOnline);
    window.addEventListener('claquet:tv-visible', onOnline);
    window.addEventListener('claquet:network-restored', onOnline);
    document.addEventListener('visibilitychange', onVisibilityChange);
    document.addEventListener('webkitvisibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('claquet-tv-auth-changed', onAuthChanged);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pageshow', onOnline);
      window.removeEventListener('claquet:tv-relaunch', onOnline);
      window.removeEventListener('claquet:tv-visible', onOnline);
      window.removeEventListener('claquet:network-restored', onOnline);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('webkitvisibilitychange', onVisibilityChange);
    };
  }, [refreshUser]);

  const logout = useCallback(async () => {
    authGenerationRef.current += 1;
    inFlightRefreshRef.current = null;
    setTvSessionToken(null);
    clearApiResponseCache();
    invalidateTitleStreamsCache();
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({ user, loading, logout, refreshUser }),
    [user, loading, logout, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
