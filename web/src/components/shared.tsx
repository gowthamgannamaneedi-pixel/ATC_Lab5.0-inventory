import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Check, ChevronLeft, ChevronRight, ChevronsUpDown, ImageIcon, Loader2, Search, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useState, type ComponentProps, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, fileUrl, type Params } from '@/lib/api';
import type { StatusValue, Tone } from '@/lib/format';
import { useDebounced, useListParams } from '@/lib/hooks';
import type { Page } from '@/lib/types';
import { cn } from '@/lib/utils';
import { quipFor } from '@/lib/quips';
import { CountUp, Robot } from './iot';

export function PageHeader({ title, description, back, children }: { title: ReactNode; description?: ReactNode; back?: string; children?: ReactNode }) {
  const navigate = useNavigate();
  return (
    <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-2">
        {back && (
          <Button variant="ghost" size="icon" className="-ml-2" aria-label="Back" onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate(back))}>
            <ChevronLeft />
          </Button>
        )}
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-balance sm:text-2xl">{title}</h1>
          {description && <div className="mt-1 text-sm text-muted-foreground">{description}</div>}
        </div>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

const tones: Record<Tone, string> = {
  neutral: 'bg-stone-400', good: 'bg-emerald-600 dark:bg-emerald-500', info: 'bg-sky-600 dark:bg-sky-400',
  warn: 'bg-amber-500', bad: 'bg-red-600 dark:bg-red-500',
};
/** A status light beside plain text: readable in print, in both themes, and without colour vision. */
export function Status({ value: [label, tone, live] }: { value: StatusValue }) {
  return <span className="inline-flex items-center gap-1.5 text-sm whitespace-nowrap"><span className={cn('led size-2 shrink-0', live && 'led-live', tones[tone])} aria-hidden />{label}</span>;
}

/** Packet and record IDs are set in mono so they match what is printed on the label. */
export function Code({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('font-mono text-[0.93em] tracking-tight whitespace-nowrap', className)}>{children}</span>;
}

export function Empty({ icon: Icon, title, children, action }: { icon: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  const quip = quipFor(title);
  return (
    <div className="flex flex-col items-center px-6 py-9 text-center">
      {quip ? <Robot mood={quip[1]} className="mb-4" /> : <span className="empty-ping relative mb-4 grid size-10 place-items-center rounded-full"><Icon className="size-6 text-muted-foreground" aria-hidden /></span>}
      {quip && <p className="max-w-xs text-lg leading-snug font-semibold text-balance">{quip[0]}</p>}
      <p className={quip ? 'mt-1.5 text-sm' : 'font-medium'}>{title}</p>
      {children && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function LoadError({ error, retry }: { error: Error; retry: () => void }) {
  return <Empty icon={TriangleAlert} title="This could not be loaded" action={<Button variant="outline" onClick={retry}>Try again</Button>}>{error.message}</Empty>;
}

/** Nothing for a quick load, then the robot, then an honest note when the sleeping server has to start. */
export function Waiting({ className }: { className?: string }) {
  const [stage, setStage] = useState(0);
  useEffect(() => {
    const t = [300, 4000].map((ms, i) => setTimeout(() => setStage(i + 1), ms));
    return () => t.forEach(clearTimeout);
  }, []);
  return (
    <div role="status" className={cn('flex min-h-64 flex-col items-center justify-center px-6 py-9 text-center', className)}>
      <span className="sr-only">Loading</span>
      {stage > 0 && (
        <div className="page-in flex flex-col items-center">
          <Robot mood={stage > 1 ? 'shy' : 'idle'} className="mb-4" />
          <p className="text-lg font-semibold">{stage > 1 ? 'Lab server was napping. Waking it up.' : 'Pinging the lab…'}</p>
          {stage > 1 && <p className="mt-1 text-sm text-muted-foreground">The first visit after a quiet spell can take up to a minute.</p>}
        </div>
      )}
    </div>
  );
}

/** Renders the first successful load; afterwards keeps showing data while it refreshes. */
export function Loaded<T>({ query, children }: { query: { data: T | undefined; error: Error | null; refetch: () => unknown }; children: (data: T) => ReactNode }) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.error) return <LoadError error={query.error} retry={() => void query.refetch()} />;
  return <Waiting />;
}

export function Panel({ title, action, className, children }: { title?: ReactNode; action?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={cn('min-w-0 rounded-md border bg-card', className)}>
      {title && <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b px-4 py-2"><h2 className="text-sm font-medium">{title}</h2>{action}</div>}
      {children}
    </section>
  );
}

/** Related figures in one ruled strip. */
export function Figures({ items }: { items: [label: string, value: ReactNode][] }) {
  return (
    <dl className="flex flex-wrap gap-px overflow-hidden rounded-md border bg-border">
      {items.map(([label, value]) => (
        <div key={label} className="min-w-24 flex-1 bg-card px-4 py-3"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-0.5 text-lg font-semibold">{typeof value === 'string' && /^[\d,]+$/.test(value) ? <CountUp value={Number(value.replaceAll(',', ''))} /> : value}</dd></div>
      ))}
    </dl>
  );
}

export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="divide-y">
      {items.map(([k, v]) => (
        <div key={k} className="flex items-start justify-between gap-4 px-4 py-2.5 text-sm">
          <dt className="shrink-0 text-muted-foreground">{k}</dt>
          <dd className="min-w-0 text-right break-words">{v ?? '–'}</dd>
        </div>
      ))}
    </dl>
  );
}

// --- Tables: real tables on wide screens, stacked rows on phones -----------
export interface Col<T> { header: string; cell: (row: T) => ReactNode; sort?: string; right?: boolean; desktopOnly?: boolean }

export function DataTable<T extends { id: string }>({ cols, query, rows, empty, onRow, sort, selection }: {
  cols: Col<T>[];
  query?: { data: Page<T> | undefined; error: Error | null; isPending: boolean; refetch: () => unknown };
  rows?: T[];
  empty: ReactNode;
  onRow?: (row: T) => void;
  sort?: { key: string; dir: string; onSort: (key: string, dir: 'asc' | 'desc') => void };
  selection?: { has: (id: string) => boolean; toggle: (id: string) => void; all: (ids: string[], on: boolean) => void };
}) {
  const items = rows ?? query?.data?.items;
  if (!items && query?.error) return <LoadError error={query.error} retry={() => void query.refetch()} />;
  if (!items) return <Waiting />;
  if (!items.length) return <>{empty}</>;
  const [first, ...rest] = cols;
  const allOn = !!selection && items.every((r) => selection.has(r.id));
  const box = (checked: boolean, label: string, change: () => void) => (
    <input type="checkbox" className="size-4 accent-foreground" checked={checked} aria-label={label} onChange={change} onClick={(e) => e.stopPropagation()} />
  );
  // Links and buttons inside a row keep their own behaviour.
  const open = (r: T) => (e: React.MouseEvent) => { if (!(e.target as HTMLElement).closest('a,button,input')) onRow?.(r); };

  return (
    <>
      <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              {selection && <TableHead className="w-10 pl-4">{box(allOn, 'Select all on this page', () => selection.all(items.map((r) => r.id), !allOn))}</TableHead>}
              {cols.map((c) => {
                const on = sort?.key === c.sort && !!c.sort;
                return (
                  <TableHead key={c.header} className={cn('px-4', c.right && 'text-right')} aria-sort={on ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                    {c.sort && sort ? (
                      <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => sort.onSort(c.sort!, on && sort.dir === 'asc' ? 'desc' : 'asc')}>
                        {c.header}{on && (sort.dir === 'asc' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
                      </button>
                    ) : c.header}
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((r) => (
              <TableRow key={r.id} className={cn(onRow && 'cursor-pointer')} onClick={open(r)}>
                {selection && <TableCell className="pl-4">{box(selection.has(r.id), 'Select row', () => selection.toggle(r.id))}</TableCell>}
                {cols.map((c) => <TableCell key={c.header} className={cn('max-w-72 px-4 py-2.5 whitespace-normal', c.right && 'text-right tabular-nums')}>{c.cell(r)}</TableCell>)}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul className="divide-y md:hidden">
        {items.map((r) => (
          <li key={r.id} className={cn('flex gap-3 px-4 py-3', onRow && 'active:bg-muted')} onClick={open(r)}>
            {selection && <div className="pt-0.5">{box(selection.has(r.id), 'Select', () => selection.toggle(r.id))}</div>}
            <div className="min-w-0 flex-1">
              <div className="font-medium">{first!.cell(r)}</div>
              <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                {rest.filter((c) => !c.desktopOnly).map((c) => (
                  <div key={c.header} className="contents"><dt className="text-muted-foreground">{c.header}</dt><dd className="min-w-0 text-right break-words">{c.cell(r)}</dd></div>
                ))}
              </dl>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

export function Pager({ total, pageSize = 20 }: { total: number | undefined; pageSize?: number }) {
  const { page, set } = useListParams();
  if (!total) return null;
  const pages = Math.ceil(total / pageSize);
  return (
    <nav className="flex items-center justify-between border-t px-4 py-2 text-sm text-muted-foreground" aria-label="Pages">
      <span className="tabular-nums">{(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}</span>
      {pages > 1 && (
        <div className="flex gap-1">
          <Button variant="outline" size="icon" aria-label="Previous page" disabled={page <= 1} onClick={() => set({ page: page - 1 })}><ChevronLeft /></Button>
          <Button variant="outline" size="icon" aria-label="Next page" disabled={page >= pages} onClick={() => set({ page: page + 1 })}><ChevronRight /></Button>
        </div>
      )}
    </nav>
  );
}

export function SearchBox({ placeholder, param = 'search' }: { placeholder: string; param?: string }) {
  const { get, set } = useListParams();
  const current = get(param);
  const [text, setText] = useState(current);
  const settled = useDebounced(text);
  useEffect(() => { if (settled !== get(param)) set({ [param]: settled }); }, [settled]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setText((t) => (current === t.trim() ? t : current)), [current]);
  return (
    <div className="relative min-w-0 flex-1 basis-56">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input type="search" className="pl-8" placeholder={placeholder} aria-label={placeholder} value={text} onChange={(e) => setText(e.target.value)} />
    </div>
  );
}

type Option = readonly [value: string, label: string];
export function Choice({ value, onChange, options, label, id, all, className }: {
  value: string; onChange: (v: string) => void; options: readonly Option[]; label?: string; id?: string; /** Adds an "any" entry that yields ''. */ all?: string; className?: string;
}) {
  return (
    <Select value={value || (all ? 'all' : undefined)} onValueChange={(v) => onChange(v === 'all' ? '' : v)}>
      <SelectTrigger id={id} aria-label={label} className={cn('w-full', className)}><SelectValue placeholder="Choose…" /></SelectTrigger>
      <SelectContent position="popper">
        {all && <SelectItem value="all">{all}</SelectItem>}
        {options.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

// --- Forms -----------------------------------------------------------------
export function Field({ label, hint, className, children }: { label: string; hint?: ReactNode; className?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className={cn('min-w-0 space-y-1.5', className)}>
      <Label htmlFor={id}>{label}</Label>
      {children(id)}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function TextField({ label, hint, className, ...props }: { label: string; hint?: ReactNode } & ComponentProps<'input'>) {
  return <Field label={label} hint={hint} className={className}>{(id) => <Input id={id} {...props} />}</Field>;
}

export function Busy({ busy, children, ...props }: { busy: boolean } & ComponentProps<typeof Button>) {
  return <Button {...props} disabled={busy || props.disabled}>{busy && <Loader2 className="animate-spin" />}{children}</Button>;
}

export function FormDialog({ open, onOpenChange, title, description, submit, busy, disabled, onSubmit, wide, children }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: ReactNode; submit: string; busy: boolean; disabled?: boolean;
  onSubmit: () => void; wide?: boolean; children: ReactNode;
}) {
  const handle = (e: FormEvent) => { e.preventDefault(); e.stopPropagation(); if (!busy && !disabled) onSubmit(); };
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className={cn('max-h-[calc(100dvh-2rem)] overflow-y-auto', wide ? 'sm:max-w-xl' : 'sm:max-w-md')}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className={description ? undefined : 'sr-only'}>{description ?? title}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handle} className="space-y-4">
          {children}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>Cancel</Button>
            <Busy type="submit" busy={busy} disabled={disabled}>{submit}</Busy>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function Confirm({ open, onOpenChange, title, children, action, busy, destructive, onConfirm }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; children: ReactNode; action: string; busy: boolean; destructive?: boolean; onConfirm: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild><div>{children}</div></AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <Busy busy={busy} variant={destructive ? 'destructive' : 'default'} onClick={onConfirm}>{action}</Busy>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Searches the server as you type and returns the chosen record. */
export function Picker<T extends { id: string }>({ id, path, params, value, onChange, label, detail, placeholder, clearable }: {
  id?: string; path: string; params?: Params; value: T | null; onChange: (v: T | null) => void; label: (v: T) => string; detail?: (v: T) => string; placeholder: string; clearable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const search = useDebounced(text, 200);
  const q = useQuery({ queryKey: [path, 'pick', params, search], queryFn: () => api.get<Page<T>>(path, { ...params, search, pageSize: 20 }), enabled: open });
  return (
    <div className="flex gap-1">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button id={id} type="button" variant="outline" role="combobox" aria-expanded={open} className={cn('min-w-0 flex-1 justify-between font-normal', !value && 'text-muted-foreground')}>
            <span className="truncate">{value ? label(value) : placeholder}</span><ChevronsUpDown className="opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-(--radix-popover-trigger-width) min-w-64 p-0" align="start">
          <Command shouldFilter={false}>
            <CommandInput placeholder={placeholder} value={text} onValueChange={setText} />
            <CommandList>
              {q.error ? <p className="p-4 text-sm text-destructive">{q.error.message}</p>
                : q.isPending ? <p className="p-4 text-sm text-muted-foreground" role="status">Scanning…</p>
                : <CommandEmpty>No matches. Try another name or ID.</CommandEmpty>}
              {q.data?.items.map((item) => (
                <CommandItem key={item.id} value={item.id} onSelect={() => { onChange(item); setOpen(false); setText(''); }}>
                  <div className="min-w-0 flex-1"><p className="truncate">{label(item)}</p>{detail && <p className="truncate text-xs text-muted-foreground">{detail(item)}</p>}</div>
                  {value?.id === item.id && <Check className="size-4" />}
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {clearable && value && <Button type="button" variant="ghost" size="icon" aria-label="Clear" onClick={() => onChange(null)}><X /></Button>}
    </div>
  );
}

export function Thumb({ imageId, alt = '', className }: { imageId: string | null; alt?: string; className?: string }) {
  const box = cn('size-9 shrink-0 rounded-md border bg-muted', className);
  return imageId ? <img src={fileUrl(imageId)} alt={alt} loading="lazy" className={cn(box, 'object-cover')} />
    : <div className={cn(box, 'grid place-items-center text-muted-foreground')} aria-hidden><ImageIcon className="size-4" /></div>;
}
