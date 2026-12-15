import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { apiRequest } from '@/lib/api';

const TV_TOKEN_KEY = 'claquet_tv_token';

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
  refreshUser: () => Promise<void>;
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

  const refreshUser = useCallback(async () => {
    let token: string | null = null;
    try {
      token = window.localStorage.getItem(TV_TOKEN_KEY);
    } catch {
      token = null;
    }
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await apiRequest<TVAuthUser>('/auth/me');
      if (me?.id) {
        setUser(me);
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
    const onAuthChanged = () => {
      void refreshUser();
    };
    window.addEventListener('claquet-tv-auth-changed', onAuthChanged);
    return () => {
      window.removeEventListener('claquet-tv-auth-changed', onAuthChanged);
    };
  }, [refreshUser]);

  const logout = useCallback(async () => {
    try {
      window.localStorage.removeItem(TV_TOKEN_KEY);
    } catch {
      // ignore storage errors
    }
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
