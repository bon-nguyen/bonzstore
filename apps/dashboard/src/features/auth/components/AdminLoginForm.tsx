import {
  AlertCircle,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../../../api/client';
import { authApi } from '../../../api/endpoints/auth.api';
import {
  CaptchaChallenge,
  LoginSecurityStatus,
} from '../../../api/types/auth.types';
import { Button } from '../../../components/ui/button';
import { FormField } from '../../../components/ui/form-field';
import { Input } from '../../../components/ui/input';
import { getErrorMessage } from '../../../lib/utils';
import {
  LanguageToggle,
  translateBackendMessage,
  type TranslationKey,
  useI18n,
} from '../../i18n/I18nContext';
import { ThemeToggle } from '../../theme/ThemeContext';
import { useAdminLogin } from '../hooks/useAuth';

interface LoginErrorState {
  translationKey?: TranslationKey;
  rawBackendMessage?: string;
  fallbackText?: string;
}

const DEV_SEED_ACCOUNTS = [
  {
    labelKey: 'login.devAdmin' as const,
    email: 'admin@bonzstore.com',
    pass: 'Admin@123',
    destructive: false,
  },
  {
    labelKey: 'login.devManager' as const,
    email: 'manager@bonzstore.com',
    pass: 'Manager@123',
    destructive: false,
  },
  {
    labelKey: 'login.devStaff' as const,
    email: 'staff@bonzstore.com',
    pass: 'Staff@123',
    destructive: false,
  },
  {
    labelKey: 'login.devCustomer' as const,
    email: 'customer@bonzstore.com',
    pass: 'Customer@123',
    destructive: true,
  },
];

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function AdminLoginForm() {
  const navigate = useNavigate();
  const loginMutation = useAdminLogin();
  const { t, locale } = useI18n();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [honeypotWebsite, setHoneypotWebsite] = useState('');

  const [errorState, setErrorState] = useState<LoginErrorState | null>(null);
  const [securityStatus, setSecurityStatus] =
    useState<LoginSecurityStatus | null>(null);
  const [lockoutSeconds, setLockoutSeconds] = useState(0);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  const [captcha, setCaptcha] = useState<CaptchaChallenge | null>(null);
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [captchaLoading, setCaptchaLoading] = useState(false);

  const captchaInputRef = useRef<HTMLInputElement | null>(null);
  const requiresCaptcha = Boolean(securityStatus?.requiresCaptcha);

  const loadCaptcha = useCallback(async (focusInput = false) => {
    setCaptchaLoading(true);
    try {
      const challenge = await authApi.getCaptcha();
      setCaptcha(challenge);
      setCaptchaAnswer('');
      if (focusInput) {
        setTimeout(() => captchaInputRef.current?.focus(), 0);
      }
    } catch {
      setCaptcha(null);
    } finally {
      setCaptchaLoading(false);
    }
  }, []);

  // Kiểm tra trạng thái bảo vệ đăng nhập theo IP khi mở trang (giữ CAPTCHA / khóa kể cả khi F5)
  useEffect(() => {
    let mounted = true;
    authApi
      .getLoginSecurityStatus()
      .then((status) => {
        if (!mounted) return;
        setSecurityStatus(status);
        if (status.lockoutRemainingSeconds > 0) {
          setLockoutSeconds(status.lockoutRemainingSeconds);
        }
        if (status.requiresCaptcha && status.lockoutRemainingSeconds === 0) {
          void loadCaptcha(false);
        }
      })
      .catch(() => {
        // Bỏ qua nếu API tạm chưa sẵn sàng lúc vừa tải trang
      });

    return () => {
      mounted = false;
    };
  }, [loadCaptcha]);

  // Đếm ngược thời gian khóa Brute-Force và đồng bộ lại trạng thái khi hết khóa
  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setLockoutSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          void authApi
            .getLoginSecurityStatus()
            .then((status) => {
              setSecurityStatus(status);
              if (status.requiresCaptcha && status.lockoutRemainingSeconds === 0) {
                void loadCaptcha(false);
              }
            })
            .catch(() => {
              setSecurityStatus(null);
            });
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutSeconds, loadCaptcha]);

  // Đếm ngược cooldown chống spam submit liên tục
  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  const isLocked = lockoutSeconds > 0;
  const isSubmitDisabled =
    loginMutation.isPending || isLocked || cooldownSeconds > 0;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitDisabled) return;

    setErrorState(null);

    if (requiresCaptcha && !captchaAnswer.trim()) {
      setErrorState({ translationKey: 'login.captchaRequiredError' });
      captchaInputRef.current?.focus();
      return;
    }

    try {
      await loginMutation.mutateAsync({
        email: email.trim(),
        password,
        ...(requiresCaptcha && captcha
          ? {
              captchaId: captcha.captchaId,
              captchaAnswer: captchaAnswer.trim(),
            }
          : {}),
        ...(honeypotWebsite ? { website: honeypotWebsite } : {}),
      });
      navigate('/', { replace: true });
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        setErrorState({
          translationKey: err.translationKey,
          rawBackendMessage: err.rawMessage,
          fallbackText: err.message,
        });
      } else {
        setErrorState({
          fallbackText: getErrorMessage(err, t('api.loginError')),
        });
      }
      // Xóa mật khẩu ngay sau khi nhập sai để tránh lộ/tái sử dụng ngoài ý muốn
      setPassword('');
      setCaptchaAnswer('');

      let nextRequiresCaptcha = requiresCaptcha;
      let nextLockout = 0;
      let nextCooldown = 2;

      if (err instanceof ApiError && err.security) {
        setSecurityStatus(err.security);
        nextRequiresCaptcha = err.security.requiresCaptcha;
        nextLockout = err.security.lockoutRemainingSeconds || 0;
        if (
          err.code === 'RATE_LIMIT_EXCEEDED' &&
          err.security.retryAfterSeconds
        ) {
          nextCooldown = Math.min(err.security.retryAfterSeconds, 60);
        }
      }

      if (nextLockout > 0) {
        setLockoutSeconds(nextLockout);
        setCooldownSeconds(0);
      } else {
        setCooldownSeconds(nextCooldown);
        if (nextRequiresCaptcha) {
          void loadCaptcha(false);
        }
      }
    }
  };

  const handleFillDevAccount = (seedEmail: string, seedPass: string) => {
    if (!import.meta.env.DEV) return;
    setEmail(seedEmail);
    setPassword(seedPass);
    setErrorState(null);
  };

  const resolvedErrorMessage = errorState
    ? errorState.translationKey
      ? t(errorState.translationKey)
      : errorState.rawBackendMessage
        ? translateBackendMessage(errorState.rawBackendMessage, locale)
        : errorState.fallbackText || t('api.loginError')
    : null;

  const showAttemptsWarning =
    !isLocked &&
    securityStatus !== null &&
    securityStatus.failedAttempts > 0 &&
    securityStatus.remainingAttempts > 0;

  return (
    <div className="stat-card w-full p-6 hover:translate-y-0 sm:p-8">
      {/* Top Bar: Portal Badge + Language / Theme Toggles */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <span className="page-subtitle whitespace-nowrap">
          {t('login.subtitle')}
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          <LanguageToggle />
          <ThemeToggle />
        </div>
      </div>

      {/* Title & Shield */}
      <div className="mb-5 flex items-center gap-3">
        <div className="stat-card-icon shrink-0">
          <ShieldCheck className="h-6 w-6" />
        </div>
        <div className="min-w-0">
          <h1 className="font-display text-xl font-bold tracking-tight text-foreground">
            {t('login.title')}
          </h1>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            {t('login.description')}
          </p>
        </div>
      </div>

      {/* Lockout Alert */}
      {isLocked ? (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-600 dark:text-rose-300"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="space-y-1">
            <p className="font-semibold">{t('login.lockedTitle')}</p>
            <p>
              {t('login.lockedDesc', {
                time: formatCountdown(lockoutSeconds),
              })}
            </p>
          </div>
        </div>
      ) : null}

      {/* General Error Banner */}
      {resolvedErrorMessage && !isLocked ? (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-300"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{resolvedErrorMessage}</span>
        </div>
      ) : null}

      {/* Remaining Attempts Warning */}
      {showAttemptsWarning ? (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-700 dark:text-amber-300">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {t('login.attemptsWarning', {
              remaining: securityStatus.remainingAttempts,
              max: securityStatus.maxAttempts,
            })}
          </span>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-4" autoComplete="off">
        {/* Honeypot anti-bot field (invisible to real users) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-[9999px] h-0 w-0 overflow-hidden opacity-0"
        >
          <label htmlFor="login-website-trap">Website</label>
          <input
            id="login-website-trap"
            name="website"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={honeypotWebsite}
            onChange={(e) => setHoneypotWebsite(e.target.value)}
          />
        </div>

        <FormField label={t('login.email')} htmlFor="login-email" required>
          <Input
            id="login-email"
            name="admin_email"
            type="email"
            required
            disabled={isLocked}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            data-lpignore="true"
            data-1p-ignore="true"
            maxLength={128}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t('login.emailPlaceholder')}
            leftIcon={<Mail className="h-4 w-4" />}
          />
        </FormField>

        <FormField
          label={t('login.password')}
          htmlFor="login-password"
          required
        >
          <Input
            id="login-password"
            name="admin_passphrase"
            type={showPassword ? 'text' : 'password'}
            required
            disabled={isLocked}
            autoComplete="new-password"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            data-lpignore="true"
            data-1p-ignore="true"
            maxLength={128}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t('login.passwordPlaceholder')}
            leftIcon={<Lock className="h-4 w-4" />}
            rightAddon={
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                disabled={isLocked}
                aria-label={
                  showPassword
                    ? t('login.hidePassword')
                    : t('login.showPassword')
                }
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            }
          />
        </FormField>

        {/* Adaptive Server-Verified CAPTCHA (shown after multiple failed attempts) */}
        {requiresCaptcha && !isLocked ? (
          <div className="space-y-3 rounded-xl border border-amber-500/35 bg-muted/40 p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-foreground">
                  {t('login.captchaTitle')}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {t('login.captchaDesc')}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadCaptcha(true)}
                disabled={captchaLoading}
                className="h-7 shrink-0 px-2.5 text-[11px]"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${captchaLoading ? 'animate-spin' : ''}`}
                />
                <span>{t('login.captchaRefresh')}</span>
              </Button>
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <div className="flex h-14 min-w-[188px] items-center justify-center overflow-hidden rounded-lg border border-border bg-white shadow-2xs">
                {captcha && !captchaLoading ? (
                  <img
                    src={captcha.imageDataUrl}
                    alt={t('login.captchaLabel')}
                    draggable={false}
                    className="h-14 w-[188px] select-none object-contain"
                  />
                ) : (
                  <span className="px-3 text-[11px] text-slate-500">
                    {t('login.captchaLoading')}
                  </span>
                )}
              </div>

              <div className="flex-1">
                <Input
                  ref={captchaInputRef}
                  id="login-captcha"
                  name="captcha_answer"
                  type="text"
                  required
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={8}
                  value={captchaAnswer}
                  onChange={(e) =>
                    setCaptchaAnswer(
                      e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase(),
                    )
                  }
                  placeholder={t('login.captchaPlaceholder')}
                  aria-label={t('login.captchaLabel')}
                  className="h-11 font-mono text-center text-base font-bold tracking-[0.25em] uppercase"
                />
              </div>
            </div>
          </div>
        ) : null}

        {cooldownSeconds > 0 && !isLocked ? (
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Clock className="h-3.5 w-3.5 shrink-0" />
            <span>
              {t('login.cooldownHint', { seconds: cooldownSeconds })}
            </span>
          </div>
        ) : null}

        <Button
          type="submit"
          isLoading={loginMutation.isPending}
          loadingText={t('login.submitting')}
          disabled={isSubmitDisabled}
          leftIcon={<KeyRound className="h-4 w-4" />}
          className="h-10 w-full"
        >
          {t('login.submit')}
        </Button>
      </form>

      {/* DEV-only RBAC Seed Accounts (automatically stripped from production builds via import.meta.env.DEV) */}
      {import.meta.env.DEV ? (
        <div className="mt-5 space-y-2.5 border-t border-border pt-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-foreground">
              {t('login.devAccountsTitle')}
            </p>
            <span className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-700 dark:text-amber-300">
              DEV ONLY
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {DEV_SEED_ACCOUNTS.map((acc) => (
              <Button
                key={acc.email}
                type="button"
                variant="outline"
                size="sm"
                disabled={isLocked}
                onClick={() => handleFillDevAccount(acc.email, acc.pass)}
                className={
                  acc.destructive
                    ? 'text-xs text-rose-600 dark:text-rose-400'
                    : 'text-xs'
                }
              >
                {t(acc.labelKey)}
              </Button>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground">
            {t('login.devOnlyNote')}
          </p>
        </div>
      ) : null}

      {/* Security Footer */}
      <div className="mt-6 space-y-2.5 border-t border-border pt-4">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <ShieldCheck className="h-4 w-4 text-teal-600 dark:text-primary" />
          <span>{t('login.securityFooterTitle')}</span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <span className="inline-flex items-center rounded-md border border-border bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
            {t('login.securityBadgeRbac')}
          </span>
          <span className="inline-flex items-center rounded-md border border-border bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
            {t('login.securityBadgeBruteForce')}
          </span>
          <span className="inline-flex items-center rounded-md border border-border bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
            {t('login.securityBadgeCaptcha')}
          </span>
          <span className="inline-flex items-center rounded-md border border-border bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
            {t('login.securityBadgeSession')}
          </span>
        </div>

        <p className="text-[11px] leading-relaxed text-muted-foreground">
          {t('login.noQuickLoginNote')}
        </p>
      </div>
    </div>
  );
}
