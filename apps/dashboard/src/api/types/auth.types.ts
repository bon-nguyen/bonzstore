export type UserStatus = 'ACTIVE' | 'INACTIVE' | 'LOCKED';

export interface RoleSummary {
  id: string;
  code: string;
  name: string;
  isAdminPanel: boolean;
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  phone?: string | null;
  avatarUrl?: string | null;
  status: UserStatus;
  lastLoginAt?: string | null;
  role: RoleSummary;
  permissions: string[];
}

export interface LoginSecurityStatus {
  requiresCaptcha: boolean;
  failedAttempts: number;
  maxAttempts: number;
  remainingAttempts: number;
  captchaThreshold: number;
  lockoutRemainingSeconds: number;
  retryAfterSeconds?: number;
}

export interface CaptchaChallenge {
  captchaId: string;
  imageDataUrl: string;
  expiresInSeconds: number;
}

export interface LoginPayload {
  email: string;
  password: string;
  captchaId?: string;
  captchaAnswer?: string;
  website?: string;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
  sessionExpiresAt?: string;
  sessionIdleDays?: number;
  user: AuthUser;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
}
