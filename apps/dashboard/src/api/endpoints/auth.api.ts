import { apiClient } from '../client';
import {
  AuthResponse,
  AuthUser,
  CaptchaChallenge,
  LoginPayload,
  LoginSecurityStatus,
} from '../types/auth.types';

export const authApi = {
  adminLogin: (payload: LoginPayload): Promise<AuthResponse> =>
    apiClient.post('/auth/admin/login', payload),

  refresh: (refreshToken: string): Promise<AuthResponse> =>
    apiClient.post('/auth/refresh', { refreshToken }),

  getCaptcha: (): Promise<CaptchaChallenge> => apiClient.get('/auth/captcha'),

  getLoginSecurityStatus: (): Promise<LoginSecurityStatus> =>
    apiClient.get('/auth/login-security-status'),

  getMe: (): Promise<AuthUser> => apiClient.get('/auth/me'),

  logout: (refreshToken?: string): Promise<{ message: string }> =>
    apiClient.post('/auth/logout', { refreshToken }),
};
