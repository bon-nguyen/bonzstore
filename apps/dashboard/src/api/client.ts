import axios, { type InternalAxiosRequestConfig } from 'axios';
import { env } from '../config/env';
import {
  getCurrentLocale,
  translateBackendMessage,
  translateStatic,
  type TranslationKey,
} from '../features/i18n/I18nContext';
import type { AuthResponse, LoginSecurityStatus } from './types/auth.types';

export const AUTH_TOKEN_KEY = 'bonzstore_admin_token';
export const REFRESH_TOKEN_KEY = 'bonzstore_admin_refresh_token';
export const SESSION_LAST_ACTIVE_KEY = 'bonzstore_admin_last_active_at';
export const SESSION_EXPIRES_AT_KEY = 'bonzstore_admin_session_expires_at';
export const SESSION_REFRESHED_AT_KEY = 'bonzstore_admin_session_refreshed_at';
export const SESSION_EXPIRED_EVENT = 'bonzstore:session-expired';

// 7 ngày không đăng nhập / không hoạt động liên tục sẽ tự hết phiên và yêu cầu nhập lại mật khẩu
export const SESSION_IDLE_DAYS = 7;
export const SESSION_IDLE_MS = SESSION_IDLE_DAYS * 24 * 60 * 60 * 1000;
export const PROACTIVE_REFRESH_INTERVAL_MS = 12 * 60 * 60 * 1000;

interface RetryableRequestConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

export class ApiError extends Error {
  statusCode?: number;
  code?: string;
  rawMessage?: string;
  translationKey?: TranslationKey;
  security?: LoginSecurityStatus;

  constructor(
    message: string,
    options?: {
      statusCode?: number;
      code?: string;
      rawMessage?: string;
      translationKey?: TranslationKey;
      security?: LoginSecurityStatus;
    },
  ) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = options?.statusCode;
    this.code = options?.code;
    this.rawMessage = options?.rawMessage;
    this.translationKey = options?.translationKey;
    this.security = options?.security;
  }
}

export function saveAuthSession(response: AuthResponse): void {
  const now = Date.now();
  const expiresAtIso =
    response.sessionExpiresAt || new Date(now + SESSION_IDLE_MS).toISOString();

  localStorage.setItem(AUTH_TOKEN_KEY, response.accessToken);
  localStorage.setItem(REFRESH_TOKEN_KEY, response.refreshToken);
  localStorage.setItem(SESSION_EXPIRES_AT_KEY, expiresAtIso);
  localStorage.setItem(SESSION_LAST_ACTIVE_KEY, String(now));
  localStorage.setItem(SESSION_REFRESHED_AT_KEY, String(now));
}

export function clearAuthSession(): void {
  localStorage.removeItem(AUTH_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  localStorage.removeItem(SESSION_EXPIRES_AT_KEY);
  localStorage.removeItem(SESSION_LAST_ACTIVE_KEY);
  localStorage.removeItem(SESSION_REFRESHED_AT_KEY);
}

export function touchSessionActivity(): void {
  if (!localStorage.getItem(AUTH_TOKEN_KEY)) return;
  localStorage.setItem(SESSION_LAST_ACTIVE_KEY, String(Date.now()));
}

export function isSessionIdleExpired(): boolean {
  const now = Date.now();
  const lastActiveRaw = localStorage.getItem(SESSION_LAST_ACTIVE_KEY);
  if (lastActiveRaw) {
    const lastActive = Number(lastActiveRaw);
    if (Number.isFinite(lastActive) && now - lastActive > SESSION_IDLE_MS) {
      return true;
    }
  }

  const expiresAtRaw = localStorage.getItem(SESSION_EXPIRES_AT_KEY);
  if (expiresAtRaw) {
    const expiresAtMs = new Date(expiresAtRaw).getTime();
    if (Number.isFinite(expiresAtMs) && now > expiresAtMs) {
      return true;
    }
  }

  return false;
}

export function shouldProactivelyRefreshSession(): boolean {
  if (!localStorage.getItem(REFRESH_TOKEN_KEY)) return false;
  if (!localStorage.getItem(AUTH_TOKEN_KEY)) return true;

  const refreshedRaw = localStorage.getItem(SESSION_REFRESHED_AT_KEY);
  if (!refreshedRaw) return true;

  const refreshedAt = Number(refreshedRaw);
  return (
    !Number.isFinite(refreshedAt) ||
    Date.now() - refreshedAt > PROACTIVE_REFRESH_INTERVAL_MS
  );
}

// Single-flight promise đảm bảo chỉ gửi 1 request /auth/refresh tại một thời điểm (tránh false Refresh Token Reuse)
let activeRefreshPromise: Promise<AuthResponse> | null = null;

export async function refreshSessionSingleFlight(): Promise<AuthResponse> {
  if (activeRefreshPromise) {
    return activeRefreshPromise;
  }

  const refreshToken = localStorage.getItem(REFRESH_TOKEN_KEY);
  if (!refreshToken || isSessionIdleExpired()) {
    clearAuthSession();
    throw new ApiError(translateStatic('api.sessionExpired'), {
      statusCode: 401,
      code: 'SESSION_EXPIRED',
      translationKey: 'api.sessionExpired',
    });
  }

  activeRefreshPromise = (async () => {
    try {
      const locale = getCurrentLocale();
      const res = await axios.post<AuthResponse>(
        `${env.API_URL}/auth/refresh`,
        { refreshToken },
        {
          timeout: 15000,
          headers: {
            'Content-Type': 'application/json',
            'Accept-Language': locale,
            'x-lang': locale,
          },
        },
      );
      saveAuthSession(res.data);
      return res.data;
    } catch (err) {
      clearAuthSession();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT));
      }
      throw err;
    } finally {
      activeRefreshPromise = null;
    }
  })();

  return activeRefreshPromise;
}

function isAuthEndpoint(url?: string): boolean {
  if (!url) return false;
  return (
    url.includes('/auth/admin/login') ||
    url.includes('/auth/login') ||
    url.includes('/auth/refresh') ||
    url.includes('/auth/logout')
  );
}

export const apiClient = axios.create({
  baseURL: env.API_URL,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem(AUTH_TOKEN_KEY);
  const locale = getCurrentLocale();
  if (config.headers) {
    config.headers['Accept-Language'] = locale;
    config.headers['x-lang'] = locale;
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => {
    touchSessionActivity();
    return response.data;
  },
  async (error) => {
    const status = error.response?.status;
    const originalRequest = error.config as RetryableRequestConfig | undefined;

    // Tự động gia hạn phiên trượt 7 ngày khi Access Token hết hạn (401) nhưng Refresh Token vẫn còn hạn
    if (
      status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !isAuthEndpoint(originalRequest.url)
    ) {
      const hasRefresh = Boolean(localStorage.getItem(REFRESH_TOKEN_KEY));
      if (hasRefresh && !isSessionIdleExpired()) {
        originalRequest._retry = true;
        try {
          const refreshed = await refreshSessionSingleFlight();
          if (originalRequest.headers) {
            originalRequest.headers.Authorization = `Bearer ${refreshed.accessToken}`;
          }
          return apiClient(originalRequest);
        } catch {
          // refreshSessionSingleFlight đã dọn phiên và phát sự kiện SESSION_EXPIRED_EVENT
        }
      } else {
        clearAuthSession();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT));
        }
      }
    }

    // Xử lý lỗi mạng / timeout từ Axios (không có HTTP response từ server)
    if (!error.response) {
      const isTimeout =
        error.code === 'ECONNABORTED' ||
        /timeout/i.test(String(error.message || ''));
      const translationKey: TranslationKey = isTimeout
        ? 'api.timeoutError'
        : 'api.networkError';
      return Promise.reject(
        new ApiError(translateStatic(translationKey), {
          code: isTimeout ? 'TIMEOUT_ERROR' : 'NETWORK_ERROR',
          translationKey,
        }),
      );
    }

    const responseData = error.response?.data;
    const rawMessage =
      responseData?.message || translateStatic('api.networkError');
    const joinedMessage = Array.isArray(rawMessage)
      ? rawMessage.join(', ')
      : String(rawMessage);

    return Promise.reject(
      new ApiError(translateBackendMessage(joinedMessage), {
        statusCode: status,
        code:
          typeof responseData?.code === 'string'
            ? responseData.code
            : undefined,
        rawMessage: joinedMessage,
        security:
          responseData?.security && typeof responseData.security === 'object'
            ? (responseData.security as LoginSecurityStatus)
            : undefined,
      }),
    );
  },
);
