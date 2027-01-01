import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useI18n } from '../../features/i18n/I18nContext';
import { cn } from '../../lib/utils';
import { Select } from './select';

export const DEFAULT_PAGINATION_LIMIT_OPTIONS = [10, 20, 50] as const;

export interface PaginationProps {
  page: number;
  totalPages: number;
  total: number;
  limit: number;
  onPageChange: (nextPage: number) => void;
  onLimitChange?: (nextLimit: number) => void;
  limitOptions?: readonly number[];
  embedded?: boolean;
  className?: string;
}

function buildCompactPageTokens(
  currentPage: number,
  totalPages: number,
): Array<number | 'ellipsis-left' | 'ellipsis-right'> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const tokens: Array<number | 'ellipsis-left' | 'ellipsis-right'> = [1];
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);

  if (start > 2) tokens.push('ellipsis-left');
  for (let p = start; p <= end; p++) {
    tokens.push(p);
  }
  if (end < totalPages - 1) tokens.push('ellipsis-right');

  tokens.push(totalPages);
  return tokens;
}

export function Pagination({
  page,
  totalPages,
  total,
  limit,
  onPageChange,
  onLimitChange,
  limitOptions = DEFAULT_PAGINATION_LIMIT_OPTIONS,
  embedded = false,
  className,
}: PaginationProps) {
  const { t } = useI18n();
  const safeTotalPages = Math.max(totalPages, 1);
  const pageTokens = buildCompactPageTokens(page, safeTotalPages);

  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 text-xs',
        !embedded &&
          'rounded-xl border border-border bg-card px-4 py-3 shadow-sm',
        className,
      )}
    >
      <span className="font-medium text-muted-foreground">
        {t('products.totalRows', { total })}
      </span>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            aria-label={t('app.prev')}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-background text-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          {pageTokens.map((token) => {
            if (typeof token !== 'number') {
              return (
                <span
                  key={token}
                  className="inline-flex h-8 min-w-[24px] items-center justify-center px-1 font-mono text-xs text-muted-foreground"
                >
                  …
                </span>
              );
            }

            const active = token === page;
            return (
              <button
                key={token}
                type="button"
                onClick={() => onPageChange(token)}
                className={cn(
                  'inline-flex h-8 min-w-[32px] items-center justify-center rounded-md border px-2 font-mono text-xs font-bold transition',
                  active
                    ? 'border-foreground bg-primary text-primary-foreground'
                    : 'border-border bg-background text-foreground hover:bg-muted',
                )}
              >
                {token}
              </button>
            );
          })}

          <button
            type="button"
            disabled={page >= safeTotalPages}
            onClick={() => onPageChange(page + 1)}
            aria-label={t('app.next')}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-background text-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        {onLimitChange ? (
          <Select
            value={String(limit)}
            onChange={(e) => onLimitChange(Number(e.target.value))}
            options={limitOptions.map((opt) => ({
              value: String(opt),
              label: t('products.perPage', { limit: opt }),
            }))}
            className="h-8 w-28 bg-background text-xs"
          />
        ) : null}
      </div>
    </div>
  );
}
