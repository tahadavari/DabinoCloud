'use client';

import { useLocale } from '../lib/locale';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, CheckCircle2, ChevronLeft, ChevronRight, Inbox, LoaderCircle, X, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, type FormEvent, type ReactNode } from 'react';
import { get, mutate } from '../lib/api';

export function useRead<T>(path: string, refresh?: number, enabled = true) {
  return useQuery({ queryKey: [path], queryFn: ({ signal }) => get<T>(path, signal), refetchInterval: refresh, enabled });
}

export function useAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ path, method = 'POST', body, key }: { path: string; method?: 'POST' | 'PUT' | 'DELETE'; body?: unknown; key?: string }) =>
      mutate<{ id?: string; posted?: number; processed?: number } | undefined>(path, method, body, key),
    onSuccess: () => {
      void client.invalidateQueries({ predicate: query => !String(query.queryKey[0]).startsWith('/auth/') });
    },
  });
}

export function PageHeading({ title, description, actions, back, status }: {
  title: string; description?: ReactNode; actions?: ReactNode; back?: { href: string; label: string }; status?: ReactNode;
}) {
  return <header className="page-heading">
    {back && <Link href={back.href} className="back-link"><ArrowLeft size={16} />{back.label}</Link>}
    <div className="heading-row">
      <div><div className="heading-title"><h1>{title}</h1>{status}</div>{description && <p>{description}</p>}</div>
      {actions && <div className="heading-actions">{actions}</div>}
    </div>
  </header>;
}

export function Panel({ title, description, actions, children, className = '' }: {
  title: string; description?: string; actions?: ReactNode; children: ReactNode; className?: string;
}) {
  const heading = useId();
  return <section className={`panel ${className}`} aria-labelledby={heading}>
    <header className="panel-heading">
      <div><h2 id={heading}>{title}</h2>{description && <p>{description}</p>}</div>
      {actions && <div className="heading-actions">{actions}</div>}
    </header>
    {children}
  </section>;
}

export function IconTile({ icon: Icon, tone = 'neutral' }: { icon: LucideIcon; tone?: string }) {
  return <span className="icon-tile" data-tone={tone} aria-hidden="true"><Icon size={19} strokeWidth={1.8} /></span>;
}

export function Status({ value }: { value: string }) {
  const { t } = useLocale();
  return <span className="status" data-status={value}>{t(value.replaceAll('_', ' '))}</span>;
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  const { t } = useLocale();
  return <div className="state" role="status" aria-live="polite"><LoaderCircle className="spin" size={24} aria-hidden="true" /><strong>{t(label)}</strong></div>;
}

export function Empty({ title, description }: { title: string; description?: string }) {
  return <div className="state"><IconTile icon={Inbox} /><strong>{title}</strong>{description && <p>{description}</p>}</div>;
}

export function ErrorState({ error, retry, title = 'Something went wrong' }: { error: Error; retry: () => unknown; title?: string }) {
  const { t } = useLocale();
  return <div className="state" role="alert">
    <IconTile icon={AlertCircle} tone="danger" /><strong>{t(title)}</strong><p dir="auto">{t(error.message)}</p>
    <button className="button secondary" onClick={() => retry()}>{t("Retry")}</button>
  </div>;
}

export function Result<T>({ query, children, loading }: {
  query: { isPending: boolean; error: Error | null; data?: T; refetch: () => unknown };
  children: (data: T) => ReactNode;
  loading?: string;
}) {
  const { t } = useLocale();
  if (query.isPending) return <Loading label={loading} />;
  if (query.error && query.data === undefined) return <ErrorState error={query.error} retry={query.refetch} />;
  if (query.data === undefined) return null;
  return <>
    {query.error && <div className="feedback error refresh-warning" role="alert">
      <AlertCircle size={18} aria-hidden="true" /><span>{t("Refresh failed. Showing the last loaded data.")}</span>
      <button className="button secondary" onClick={() => query.refetch()}>{t("Retry")}</button>
    </div>}
    {children(query.data)}
  </>;
}

export function Grid({ headers, rows, empty, hint }: { headers: string[]; rows: ReactNode[][]; empty: string; hint?: string }) {
  if (rows.length === 0) return <Empty title={empty} description={hint} />;
  return <div className="data-grid"><table role="table">
    <thead role="rowgroup"><tr role="row">{headers.map(header => <th key={header} scope="col" role="columnheader">{header}</th>)}</tr></thead>
    <tbody role="rowgroup">{rows.map((row, index) => <tr key={index} role="row">{row.map((cell, column) =>
      <td key={column} role="cell"><span className="cell-label" aria-hidden="true">{headers[column]}</span><div className="cell-content">{cell}</div></td>
    )}</tr>)}</tbody>
  </table></div>;
}

export function Pagination({ page, limit, total, onPage }: { page: number; limit: number; total: number; onPage: (page: number) => void }) {
  const { t } = useLocale();
  const from = (page - 1) * limit + 1;
  return <nav className="pagination" aria-label={t("Result pages")}>
    <span>{from <= total ? t('{from}–{to} of {total} results', {
      from: from.toLocaleString(), to: Math.min(page * limit, total).toLocaleString(), total: total.toLocaleString(),
    }) : t('{count} results', { count: total.toLocaleString() })}</span>
    <div className="pagination-controls">
      <button className="button secondary icon-button" aria-label={t("Previous page")} disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft size={17} /></button>
      <span>{t("Page")} {page}</span>
      <button className="button secondary icon-button" aria-label={t("Next page")} disabled={page * limit >= total} onClick={() => onPage(page + 1)}><ChevronRight size={17} /></button>
    </div>
  </nav>;
}

export function Dialog({ title, description, close, children, busy = false }: {
  title: string; description?: ReactNode; close: () => void; children: ReactNode; busy?: boolean;
}) {
  const { t } = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const details = useId();
  useEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);
  return <dialog ref={dialog} className="dialog" aria-labelledby={heading} aria-describedby={description ? details : undefined}
    onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
    <header className="dialog-heading"><div><h2 id={heading}>{title}</h2>{description && <p id={details}>{description}</p>}</div>
      <button autoFocus className="button ghost icon-button" aria-label={t("Close dialog")} disabled={busy} onClick={close}><X size={20} /></button>
    </header>
    {children}
  </dialog>;
}

export function ActionButton({ busy, children, className = 'button primary', ...props }: React.ComponentProps<'button'> & { busy?: boolean }) {
  return <button className={className} {...props} disabled={busy || props.disabled} aria-busy={busy || undefined}>
    {busy && <LoaderCircle aria-hidden="true" className="spin" size={16} />}{children}
  </button>;
}

export function timestamp(value?: string | null) {
  return value ? new Date(value).toISOString().slice(0, 16).replace('T', ' ') : '—';
}

export function minor(value: string) {
  const cents = BigInt(value);
  const absolute = cents < BigInt(0) ? -cents : cents;
  return `${cents < BigInt(0) ? '−' : ''}$${(absolute / BigInt(100)).toLocaleString('en-US')}.${String(absolute % BigInt(100)).padStart(2, '0')}`;
}

export function submitForm(event: FormEvent<HTMLFormElement>, fn: (data: FormData) => void) {
  event.preventDefault();
  fn(new FormData(event.currentTarget));
}

export function Feedback({ action, success = 'Saved.' }: { action: ReturnType<typeof useAction>; success?: string }) {
  const { t } = useLocale();
  if (action.isError) return <p role="alert" className="feedback error"><AlertCircle size={18} /><span dir="auto">{t(action.error.message)}</span></p>;
  return action.isSuccess ? <p role="status" className="feedback success"><CheckCircle2 size={18} />{t(success)}</p> : null;
}
