import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeftRight, Bell, Boxes, ClipboardCheck, Cpu, FileChartColumn, FolderKanban, GraduationCap, House, LogOut, Menu, Moon, Package,
  PackageMinus, PackagePlus, ScanLine, ScrollText, Sun, UserRound, UsersRound, WifiOff, type LucideIcon,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import { useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Emblem } from '@/components/emblem';
import { Circuit, SignalBar } from '@/components/iot';
import { UpdatePrompt } from '@/components/pwa';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { api } from '@/lib/api';
import { useAuth, useMe } from '@/lib/auth';
import { roleName } from '@/lib/format';
import { useOnline } from '@/lib/hooks';
import type { Notification, Page, Role } from '@/lib/types';
import { cn } from '@/lib/utils';

type Item = [to: string, label: string, icon: LucideIcon];
const home: Item = ['/', 'Dashboard', House];
const scan: Item = ['/scan', 'Scan', ScanLine];
const issue: Item = ['/issue', 'Issue', PackageMinus];
const returns: Item = ['/returns', 'Returns', PackagePlus];

function sections(role: Role): [string, Item[]][] {
  if (role === 'STUDENT') return [['', [['/', 'My components', House], ['/notifications', 'Notifications', Bell], ['/account', 'Account', UserRound]]]];
  return [
    ['', [home, scan, issue, returns]],
    ['Inventory', [['/packets', 'Packets', Package], ['/components', 'Components', Cpu], ['/storage', 'Boxes and categories', Boxes], ['/transactions', 'Transactions', ArrowLeftRight], ['/adjustments', 'Adjustments', ClipboardCheck]]],
    ['Lab', [['/students', 'Students', GraduationCap], ['/projects', 'Projects', FolderKanban], ['/reports', 'Reports', FileChartColumn]]],
    ...(role === 'SUPER_ADMIN' ? [['Admin', [['/users', 'Users', UsersRound], ['/audit-log', 'Audit log', ScrollText]]] as [string, Item[]]] : []),
  ];
}

function Nav({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Main" className="space-y-5 text-brand-ink">
      {sections(useMe().role).map(([title, items]) => (
        <div key={title}>
          {title && <p className="mb-1 px-5 text-xs text-brand-ink/60">{title}</p>}
          {items.map(([to, label, Icon]) => (
            <NavLink key={to} to={to} end={to === '/'} onClick={onNavigate}
              className={({ isActive }) => cn('relative flex items-center gap-3 px-5 py-2.5 text-sm outline-none focus-visible:bg-white/15 md:py-[7px]',
                isActive ? 'bg-black/25 font-medium' : 'text-brand-ink/85 hover:bg-white/6')}>
              {({ isActive }) => <>{isActive && <span className="nav-live absolute inset-y-0 left-0 w-[3px] bg-brand-red" aria-hidden />}<Icon className="size-4" strokeWidth={1.75} aria-hidden />{label}</>}
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  );
}

/** Below about 40px the ring lettering is unreadable, so small placements use the shield alone. */
export const Mark = ({ className }: { className?: string }) => <img src="/mark.svg" alt="" className={cn('size-8 rounded-[5px]', className)} />;

function Alerts() {
  const q = useQuery({
    queryKey: ['/notifications', 'bell'], refetchInterval: 60_000,
    queryFn: () => api.get<Page<Notification> & { unread: number }>('/notifications', { pageSize: 1 }),
  });
  const unread = q.data?.unread ?? 0;
  return (
    <Button variant="ghost" size="icon" asChild className="relative">
      <Link to="/notifications" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}>
        <Bell />
        {unread > 0 && <span className="absolute top-0.5 right-0 grid h-4 min-w-4 place-items-center rounded-full bg-brand-red px-1 text-[10px] font-medium text-white">{unread > 99 ? '99+' : unread}</span>}
      </Link>
    </Button>
  );
}

function AccountMenu() {
  const { signOut } = useAuth();
  const me = useMe();
  const { resolvedTheme, setTheme } = useTheme();
  const dark = resolvedTheme === 'dark';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" aria-label="Account menu"><UserRound /><span className="hidden max-w-40 truncate font-normal md:inline">{me.fullName}</span></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel><span className="block text-sm font-medium text-foreground">{me.fullName}</span>{roleName[me.role]}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild><Link to="/account"><UserRound />Account</Link></DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setTheme(dark ? 'light' : 'dark')}>{dark ? <Sun /> : <Moon />}{dark ? 'Light theme' : 'Dark theme'}</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOut()}><LogOut />Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const [menu, setMenu] = useState(false);
  const online = useOnline();
  const path = useLocation().pathname;
  const staff = useMe().role !== 'STUDENT';
  const tab = 'flex flex-1 flex-col items-center gap-0.5 border-t-2 pt-2 pb-1.5 text-xs';
  return (
    <div className="min-h-dvh md:pl-60">
      <a href="#main" className="sr-only z-50 rounded bg-card p-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2">Skip to content</a>
      <aside className="fixed inset-y-0 left-0 hidden w-60 overflow-y-auto bg-brand md:block">
        <div className="relative min-h-full pb-6"><Circuit className="opacity-70 [&_.iot-drift]:[stroke-opacity:.25]" />
        <Link to="/" className="relative flex items-center gap-3 px-5 pt-5 pb-6 text-brand-ink">
          <Emblem mode="idle" className="w-16 shrink-0" />
          <span className="leading-tight"><span className="block text-base font-semibold">5.0 Lab</span><span className="block text-xs text-brand-ink/75">NIAT x CDU</span></span>
        </Link>
        <div className="relative"><Nav /></div></div>
      </aside>

      <header className="sticky top-0 z-30 flex h-[calc(3.25rem+env(safe-area-inset-top))] items-center justify-between border-b bg-background px-4 pt-[env(safe-area-inset-top)] md:justify-end md:px-8">
        <Link to="/" className="flex items-center gap-2.5 font-semibold md:hidden"><Mark />5.0 Lab</Link>
        <div className="flex items-center gap-1"><Alerts /><AccountMenu /></div>
        <SignalBar />
      </header>
      {!online && (
        <p role="status" className="flex items-center justify-center gap-2 bg-amber-100 px-4 py-2 text-center text-sm text-amber-950">
          <WifiOff className="size-4 shrink-0" aria-hidden />You are offline. Figures may be out of date, and changes cannot be saved.
        </p>
      )}
      <UpdatePrompt />

      <main id="main" className="mx-auto max-w-6xl px-4 pt-5 pb-28 md:px-8 md:pb-12"><div key={path} className="page-in">{children}</div></main>

      {staff && (
        <div className="fixed inset-x-0 bottom-0 z-30 flex border-t bg-card pb-[env(safe-area-inset-bottom)] md:hidden">
          {[home, issue, scan, returns].map(([to, label, Icon]) => (
            <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => cn(tab, isActive ? 'border-brand-red font-medium' : 'border-transparent text-muted-foreground')}>
              <Icon className="size-5" aria-hidden />{to === '/' ? 'Home' : label}
            </NavLink>
          ))}
          <Sheet open={menu} onOpenChange={setMenu}>
            <SheetTrigger className={cn(tab, 'border-transparent text-muted-foreground')}><Menu className="size-5" aria-hidden />More</SheetTrigger>
            <SheetContent side="right" className="w-72 gap-2 overflow-y-auto border-0 bg-brand text-brand-ink">
              <SheetHeader className="px-5 pt-5"><Emblem mode="idle" className="mb-1 w-20" /><SheetTitle className="text-brand-ink">5.0 Lab</SheetTitle><SheetDescription className="sr-only">All sections</SheetDescription></SheetHeader>
              <div className="pb-8"><Nav onNavigate={() => setMenu(false)} /></div>
            </SheetContent>
          </Sheet>
        </div>
      )}
    </div>
  );
}
