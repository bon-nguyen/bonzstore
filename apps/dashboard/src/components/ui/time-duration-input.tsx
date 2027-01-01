import * as PopoverPrimitive from '@radix-ui/react-popover';
import { Clock, Minus, Plus } from 'lucide-react';
import {
  KeyboardEvent,
  ReactNode,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { Control, Controller, FieldPath, FieldValues } from 'react-hook-form';
import { useI18n } from '../../features/i18n/I18nContext';
import {
  clampSeconds,
  formatSecondsClock,
  parseFlexibleTimeToSeconds,
  splitSecondsToHMS,
} from '../../lib/time-duration';
import { cn } from '../../lib/utils';

const CONTROL_STYLE =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono font-medium text-foreground shadow-sm outline-none transition-all duration-150 placeholder:font-normal placeholder:text-slate-400 hover:border-slate-400 focus:border-teal-600/70 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/15 dark:border-zinc-700 dark:bg-zinc-900/90 dark:placeholder:text-zinc-500 dark:hover:border-zinc-600 dark:focus:border-primary/70 dark:focus:bg-zinc-900 dark:focus:ring-primary/15';

const DISABLED_STYLE =
  'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 hover:border-slate-200 dark:border-zinc-800 dark:bg-zinc-800/60 dark:text-zinc-500 dark:hover:border-zinc-800';

const ERROR_STYLE =
  'border-red-500 focus:border-red-500 focus:ring-red-500/15 dark:border-red-500/80 dark:focus:border-red-500';

export interface TimeDurationInputProps {
  id?: string;
  value: number;
  onChange: (seconds: number) => void;
  onBlur?: () => void;
  minSeconds?: number;
  maxSeconds?: number;
  showHours?: boolean;
  disabled?: boolean;
  error?: boolean;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
}

/**
 * Component chọn mốc thời gian đa chế độ (tái sử dụng toàn hệ thống):
 * - Nhập tay linh hoạt ("1:30", "1.30", "90", "1:05:20") + phím mũi tên Lên/Xuống (+/-1s, Shift +/-10s)
 * - Popover chọn trực quan: thanh kéo timeline (khi có maxSeconds), bộ tăng giảm Giờ/Phút/Giây và nút nhảy nhanh (-30s/-10s/+10s/+30s/+1m/+5m)
 */
export function TimeDurationInput({
  id,
  value,
  onChange,
  onBlur,
  minSeconds = 0,
  maxSeconds,
  showHours,
  disabled = false,
  error = false,
  placeholder,
  className,
  inputClassName,
}: TimeDurationInputProps) {
  const { t } = useI18n();
  const safeValue = clampSeconds(value, minSeconds, maxSeconds);
  const needsHours = Boolean(
    showHours ||
      safeValue >= 3600 ||
      (typeof maxSeconds === 'number' && maxSeconds >= 3600),
  );

  const formattedValue = formatSecondsClock(safeValue, needsHours);
  const [textValue, setTextValue] = useState(formattedValue);
  const [isFocused, setIsFocused] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!isFocused) {
      setTextValue(formattedValue);
    }
  }, [formattedValue, isFocused]);

  const { hours, minutes, seconds } = useMemo(
    () => splitSecondsToHMS(safeValue),
    [safeValue],
  );

  const commitSeconds = (nextSec: number) => {
    const clamped = clampSeconds(nextSec, minSeconds, maxSeconds);
    onChange(clamped);
    setTextValue(formatSecondsClock(clamped, needsHours));
  };

  const commitText = () => {
    const parsed = parseFlexibleTimeToSeconds(textValue);
    commitSeconds(parsed);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      commitText();
      return;
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      const delta = e.key === 'ArrowUp' ? step : -step;
      commitSeconds(safeValue + delta);
    }
  };

  const updatePart = (part: 'h' | 'm' | 's', nextPartVal: number) => {
    const h = part === 'h' ? Math.max(0, nextPartVal) : hours;
    const m = part === 'm' ? Math.max(0, nextPartVal) : minutes;
    const s = part === 's' ? Math.max(0, nextPartVal) : seconds;
    commitSeconds(h * 3600 + m * 60 + s);
  };

  const nudgePresets = [
    { label: '-30s', delta: -30 },
    { label: '-10s', delta: -10 },
    { label: '-5s', delta: -5 },
    { label: '+5s', delta: 5 },
    { label: '+10s', delta: 10 },
    { label: '+30s', delta: 30 },
    { label: '+1m', delta: 60 },
    { label: '+5m', delta: 300 },
  ];

  return (
    <PopoverPrimitive.Root
      open={disabled ? false : open}
      onOpenChange={(next) => !disabled && setOpen(next)}
    >
      <div className={cn('relative flex items-center', className)}>
        <input
          id={id}
          type="text"
          inputMode="numeric"
          value={textValue}
          disabled={disabled}
          placeholder={placeholder || (needsHours ? '00:00:00' : '00:00')}
          onFocus={(e) => {
            setIsFocused(true);
            e.currentTarget.select();
          }}
          onChange={(e) => {
            const raw = e.target.value;
            // Chỉ cho phép nhập số, dấu : hoặc dấu .
            if (/^[\d:.\s]*$/.test(raw)) {
              setTextValue(raw);
            }
          }}
          onBlur={() => {
            setIsFocused(false);
            commitText();
            onBlur?.();
          }}
          onKeyDown={handleKeyDown}
          className={cn(
            CONTROL_STYLE,
            'h-9 pr-9',
            disabled && DISABLED_STYLE,
            error && ERROR_STYLE,
            inputClassName,
          )}
        />

        <PopoverPrimitive.Trigger asChild>
          <button
            type="button"
            disabled={disabled}
            aria-label={t('common.timePickerOpen')}
            title={t('common.timePickerOpen')}
            className={cn(
              'absolute right-1.5 flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
              disabled && 'pointer-events-none opacity-40',
            )}
          >
            <Clock className="h-3.5 w-3.5" />
          </button>
        </PopoverPrimitive.Trigger>
      </div>

      <PopoverPrimitive.Content
        align="start"
        sideOffset={6}
        avoidCollisions
        onOpenAutoFocus={(e) => e.preventDefault()}
        className="z-[90] w-72 rounded-xl border border-border bg-card p-3.5 text-card-foreground shadow-xl outline-none"
      >
        <div className="space-y-3">
          {/* Header + Current formatted time */}
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-bold text-foreground">
              <Clock className="h-3.5 w-3.5 text-teal-600 dark:text-primary" />
              <span>{t('common.timePickerTitle')}</span>
            </span>
            <span className="rounded-md bg-teal-500/15 px-2 py-0.5 font-mono text-xs font-bold text-teal-700 dark:text-primary">
              {formattedValue}
            </span>
          </div>

          {/* Timeline Slider (when video/max duration is known) */}
          {typeof maxSeconds === 'number' && maxSeconds > minSeconds ? (
            <div className="space-y-1">
              <input
                type="range"
                min={minSeconds}
                max={maxSeconds}
                step={1}
                value={safeValue}
                onChange={(e) => commitSeconds(Number(e.target.value))}
                className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-muted accent-teal-600 dark:accent-primary"
              />
              <div className="flex items-center justify-between font-mono text-[10px] text-muted-foreground">
                <button
                  type="button"
                  onClick={() => commitSeconds(minSeconds)}
                  className="hover:text-foreground hover:underline"
                >
                  {t('common.timePickerStart')} ({formatSecondsClock(minSeconds, needsHours)})
                </button>
                <button
                  type="button"
                  onClick={() => commitSeconds(maxSeconds)}
                  className="hover:text-foreground hover:underline"
                >
                  {t('common.timePickerEnd')} ({formatSecondsClock(maxSeconds, needsHours)})
                </button>
              </div>
            </div>
          ) : null}

          {/* H / M / S Steppers */}
          <div
            className={cn(
              'grid gap-2',
              needsHours ? 'grid-cols-3' : 'grid-cols-2',
            )}
          >
            {needsHours ? (
              <TimeUnitSpinner
                label={t('common.timeHours')}
                value={hours}
                onDecrement={() => updatePart('h', hours - 1)}
                onIncrement={() => updatePart('h', hours + 1)}
                onInput={(n) => updatePart('h', n)}
              />
            ) : null}
            <TimeUnitSpinner
              label={t('common.timeMinutes')}
              value={minutes}
              onDecrement={() => commitSeconds(safeValue - 60)}
              onIncrement={() => commitSeconds(safeValue + 60)}
              onInput={(n) => updatePart('m', Math.min(59, n))}
            />
            <TimeUnitSpinner
              label={t('common.timeSeconds')}
              value={seconds}
              onDecrement={() => commitSeconds(safeValue - 1)}
              onIncrement={() => commitSeconds(safeValue + 1)}
              onInput={(n) => updatePart('s', Math.min(59, n))}
            />
          </div>

          {/* Quick nudge chips */}
          <div className="space-y-1.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              {t('common.timeQuickAdjust')}
            </p>
            <div className="grid grid-cols-4 gap-1">
              {nudgePresets.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => commitSeconds(safeValue + preset.delta)}
                  className="rounded-md border border-border bg-muted/40 px-1.5 py-1 font-mono text-[10px] font-semibold text-foreground transition-colors hover:border-teal-600/40 hover:bg-teal-500/10 hover:text-teal-700 dark:hover:border-primary/40 dark:hover:bg-primary/10 dark:hover:text-primary"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <p className="text-[10px] text-muted-foreground">
            {t('common.timeKeyboardHint')}
          </p>
        </div>
      </PopoverPrimitive.Content>
    </PopoverPrimitive.Root>
  );
}

interface TimeUnitSpinnerProps {
  label: string;
  value: number;
  onDecrement: () => void;
  onIncrement: () => void;
  onInput: (num: number) => void;
}

function TimeUnitSpinner({
  label,
  value,
  onDecrement,
  onIncrement,
  onInput,
}: TimeUnitSpinnerProps) {
  return (
    <div className="space-y-1 rounded-lg border border-border bg-muted/25 p-1.5 text-center">
      <span className="block text-[10px] font-semibold text-muted-foreground">
        {label}
      </span>
      <div className="flex items-center justify-between gap-1">
        <button
          type="button"
          onClick={onDecrement}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-border bg-card text-foreground transition-colors hover:bg-muted"
        >
          <Minus className="h-3 w-3" />
        </button>
        <input
          type="number"
          min={0}
          max={99}
          value={String(value).padStart(2, '0')}
          onChange={(e) => {
            const parsed = Number(e.target.value);
            if (!Number.isNaN(parsed) && parsed >= 0) {
              onInput(parsed);
            }
          }}
          className="w-full bg-transparent text-center font-mono text-xs font-bold text-foreground outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        />
        <button
          type="button"
          onClick={onIncrement}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-border bg-card text-foreground transition-colors hover:bg-muted"
        >
          <Plus className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}

export interface RHFTimeDurationInputProps<TFieldValues extends FieldValues> {
  control: Control<TFieldValues>;
  name: FieldPath<TFieldValues>;
  label?: ReactNode;
  required?: boolean;
  hint?: ReactNode;
  className?: string;
  inputClassName?: string;
  minSeconds?: number;
  maxSeconds?: number;
  showHours?: boolean;
  disabled?: boolean;
  placeholder?: string;
  id?: string;
}

/**
 * React Hook Form wrapper cho TimeDurationInput (đồng bộ API với RHFInput / RHFCurrencyInput).
 * Giá trị lưu trong form là số giây (`number`).
 */
export function RHFTimeDurationInput<TFieldValues extends FieldValues>({
  control,
  name,
  label,
  required,
  hint,
  className,
  inputClassName,
  minSeconds = 0,
  maxSeconds,
  showHours,
  disabled,
  placeholder,
  id,
}: RHFTimeDurationInputProps<TFieldValues>) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState: { error } }) => (
        <div className={cn('space-y-1.5', className)}>
          {label ? (
            <label
              htmlFor={id}
              className="block text-xs font-semibold text-foreground"
            >
              {label} {required ? <span className="text-red-500">*</span> : null}
            </label>
          ) : null}

          <TimeDurationInput
            id={id}
            value={Number(field.value ?? 0)}
            onChange={(sec) => field.onChange(sec)}
            onBlur={field.onBlur}
            minSeconds={minSeconds}
            maxSeconds={maxSeconds}
            showHours={showHours}
            disabled={disabled}
            error={Boolean(error)}
            placeholder={placeholder}
            inputClassName={inputClassName}
          />

          {hint && !error ? (
            <p className="text-[11px] text-muted-foreground">{hint}</p>
          ) : null}
          {error?.message ? (
            <p className="text-[11px] font-medium text-red-500">
              {error.message}
            </p>
          ) : null}
        </div>
      )}
    />
  );
}
