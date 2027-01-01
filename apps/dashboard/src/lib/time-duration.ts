/**
 * Chuyển chuỗi thời gian linh hoạt sang số giây:
 * - "1:00" hoặc "01:00" -> 60
 * - "1.30" -> 90
 * - "1:38:31" -> 5911
 * - "120" -> 120
 */
export function parseFlexibleTimeToSeconds(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;

  if (/^\d+$/.test(trimmed)) {
    return Math.max(0, Number(trimmed));
  }

  const normalized = trimmed.replace(/\./g, ':');
  const parts = normalized.split(':').map((p) => Number(p.trim()));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) {
    return 0;
  }

  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return 0;
}

export function formatSecondsClock(
  totalSeconds: number,
  forceHours = false,
): string {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0 || forceHours) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function splitSecondsToHMS(totalSeconds: number): {
  hours: number;
  minutes: number;
  seconds: number;
} {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  return {
    hours: Math.floor(safe / 3600),
    minutes: Math.floor((safe % 3600) / 60),
    seconds: safe % 60,
  };
}

export function clampSeconds(
  value: number,
  minSeconds = 0,
  maxSeconds?: number,
): number {
  let next = Math.max(minSeconds, Math.floor(Number.isFinite(value) ? value : 0));
  if (typeof maxSeconds === 'number' && maxSeconds > minSeconds) {
    next = Math.min(maxSeconds, next);
  }
  return next;
}

