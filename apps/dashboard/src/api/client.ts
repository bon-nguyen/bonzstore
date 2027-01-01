import axios from 'axios';
import { env } from '../config/env';
import {
  getCurrentLocale,
  translateBackendMessage,
  translateStatic,
} from '../features/i18n/I18nContext';
import type { LoginSecurityStatus } from './types/auth.types';

export const AUTH_TOKEN_KEY = 'bonzstore_admin_token';
export const REFRESH_TOKEN_KEY = 'bonzstore_admin_refresh_token';

export class ApiError extends Error {
  statusCode?: number;
  code?: string;
  security?: LoginSecurityStatus;

  constructor(
    message: string,
    options?: {
      statusCode?: number;
      code?: string;
      security?: LoginSecurityStatus;
    },
  ) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = options?.statusCode;
    this.code = options?.code;
    this.security = options?.security;
  }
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
  (response) => response.data,
  (error) => {
    const status = error.response?.status;
    if (status === 401) {
      localStorage.removeItem(AUTH_TOKEN_KEY);
      localStorage.removeItem(REFRESH_TOKEN_KEY);
    }
    const responseData = error.response?.data;
    const rawMessage =
      responseData?.message ||
      error.message ||
      translateStatic('api.networkError');
    const joinedMessage = Array.isArray(rawMessage)
      ? rawMessage.join(', ')
      : String(rawMessage);

    return Promise.reject(
      new ApiError(translateBackendMessage(joinedMessage), {
        statusCode: status,
        code: typeof responseData?.code === 'string' ? responseData.code : undefined,
        security:
          responseData?.security && typeof responseData.security === 'object'
            ? (responseData.security as LoginSecurityStatus)
            : undefined,
      }),
    );
  },
);
