import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  AUTH_TOKEN_KEY,
  clearAuthSession,
  isSessionIdleExpired,
  REFRESH_TOKEN_KEY,
  refreshSessionSingleFlight,
  saveAuthSession,
  SESSION_EXPIRED_EVENT,
  shouldProactivelyRefreshSession,
  touchSessionActivity,
} from '../../../api/client';
import { authApi } from '../../../api/endpoints/auth.api';
import {
  AuthResponse,
  AuthUser,
  LoginPayload,
} from '../../../api/types/auth.types';
import { ROLES } from '../../../constants/rbac.constants';

interface AuthContextValue {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (payload: LoginPayload) => Promise<AuthResponse>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  hasPermission: (permissionCode: string) => boolean;
  hasAnyPermission: (permissionCodes: string[]) => boolean;
  hasRole: (roleCode: string) => boolean;
  hasAnyRole: (roleCodes: string[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const refreshProfile = useCallback(async () => {
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    const refreshToken = localStorage.getItem(REFRESH_TOKEN_KEY);

    if (!token && !refreshToken) {
      setUser(null);
      setIsLoading(false);
      return;
    }

    // Nếu không đăng nhập / không hoạt động quá 7 ngày liên tục -> hủy phiên, buộc đăng nhập lại bằng mật khẩu
    if (isSessionIdleExpired()) {
      clearAuthSession();
      setUser(null);
      setIsLoading(false);
      return;
    }

    try {
      // Chủ động xoay vòng Refresh Token khi quay lại trong vòng 7 ngày để gia hạn thêm 7 ngày trượt
      if (refreshToken && shouldProactivelyRefreshSession()) {
        const refreshed = await refreshSessionSingleFlight();
        if (refreshed.user) {
          setUser(refreshed.user);
          return;
        }
      }

      const profile = await authApi.getMe();
      touchSessionActivity();
      setUser(profile);
    } catch {
      clearAuthSession();
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  // Đồng bộ trạng thái hết phiên, quay lại tab (gia hạn 7 ngày trượt) & đăng xuất đa tab
  useEffect(() => {
    const handleSessionExpired = () => {
      clearAuthSession();
      setUser(null);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      if (!localStorage.getItem(REFRESH_TOKEN_KEY)) return;

      if (isSessionIdleExpired()) {
        handleSessionExpired();
        return;
      }

      touchSessionActivity();
      if (shouldProactivelyRefreshSession()) {
        void refreshSessionSingleFlight()
          .then((res) => {
            if (res.user) setUser(res.user);
          })
          .catch(() => {
            handleSessionExpired();
          });
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === AUTH_TOKEN_KEY && !event.newValue) {
        setUser(null);
      }
    };

    window.addEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('storage', handleStorage);

    return () => {
      window.removeEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const login = useCallback(async (payload: LoginPayload) => {
    const response = await authApi.adminLogin(payload);
    saveAuthSession(response);
    setUser(response.user);
    return response;
  }, []);

  const logout = useCallback(async () => {
    const refreshToken = localStorage.getItem(REFRESH_TOKEN_KEY) || undefined;
    try {
      await authApi.logout(refreshToken);
    } catch {
      // Ignore network error on logout
    } finally {
      clearAuthSession();
      setUser(null);
    }
  }, []);

  const hasPermission = useCallback(
    (permissionCode: string) => {
      if (!user) return false;
      if (user.role?.code === ROLES.SUPER_ADMIN) return true;
      return user.permissions?.includes(permissionCode) ?? false;
    },
    [user],
  );

  const hasAnyPermission = useCallback(
    (permissionCodes: string[]) => {
      if (!user) return false;
      if (user.role?.code === ROLES.SUPER_ADMIN) return true;
      return permissionCodes.some((code) => user.permissions?.includes(code));
    },
    [user],
  );

  const hasRole = useCallback(
    (roleCode: string) => {
      if (!user) return false;
      if (user.role?.code === ROLES.SUPER_ADMIN) return true;
      return user.role?.code === roleCode;
    },
    [user],
  );

  const hasAnyRole = useCallback(
    (roleCodes: string[]) => {
      if (!user || !user.role?.code) return false;
      if (user.role.code === ROLES.SUPER_ADMIN) return true;
      return roleCodes.includes(user.role.code);
    },
    [user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: Boolean(user),
      isLoading,
      login,
      logout,
      refreshProfile,
      hasPermission,
      hasAnyPermission,
      hasRole,
      hasAnyRole,
    }),
    [
      user,
      isLoading,
      login,
      logout,
      refreshProfile,
      hasPermission,
      hasAnyPermission,
      hasRole,
      hasAnyRole,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuthContext() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuthContext must be used inside <AuthProvider>');
  }
  return ctx;
}
