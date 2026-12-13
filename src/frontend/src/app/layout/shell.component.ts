import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { DatePipe } from '@angular/common';
import { BreadcrumbModule } from 'primeng/breadcrumb';
import { ButtonModule } from 'primeng/button';
import { MenuModule } from 'primeng/menu';
import { PopoverModule } from 'primeng/popover';
import { AvatarModule } from 'primeng/avatar';
import { BadgeModule } from 'primeng/badge';
import { TooltipModule } from 'primeng/tooltip';
import { MenuItem } from 'primeng/api';
import { filter, interval, startWith, switchMap, catchError, of } from 'rxjs';
import { AuthService } from '../core/auth.service';
import { Role } from '../core/models';
import { WorkflowApi } from '../core/api';
import { ThemeService } from '../core/theme.service';
import { NotificationService } from '../core/notification.service';
import { LogoComponent } from '../shared/logo.component';

interface NavItem { label: string; icon: string; route: string; roles: Role[]; badge?: boolean }
interface NavSection { title: string; items: NavItem[] }

const ALL: Role[] = ['PlatformAdmin', 'TenantAdmin', 'TenantUser'];

const NAV: NavSection[] = [
  {
    title: 'Platform',
    items: [
      { label: 'Dashboard', icon: 'pi pi-objects-column', route: '/platform/dashboard', roles: ['PlatformAdmin'] },
      { label: 'Approvals', icon: 'pi pi-verified', route: '/platform/approvals', roles: ['PlatformAdmin'], badge: true },
      { label: 'Tenants', icon: 'pi pi-building', route: '/platform/tenants', roles: ['PlatformAdmin'] },
      { label: 'Plans', icon: 'pi pi-credit-card', route: '/platform/plans', roles: ['PlatformAdmin'] },
      { label: 'Audit history', icon: 'pi pi-history', route: '/platform/audit', roles: ['PlatformAdmin'] }
    ]
  },
  {
    title: 'Workspace',
    items: [
      { label: 'Dashboard', icon: 'pi pi-objects-column', route: '/tenant/dashboard', roles: ['TenantAdmin'] },
      { label: 'Products', icon: 'pi pi-box', route: '/products', roles: ['TenantAdmin', 'TenantUser'] },
      { label: 'Workflow inbox', icon: 'pi pi-inbox', route: '/workflow/inbox', roles: ['PlatformAdmin', 'TenantAdmin'], badge: true }
    ]
  },
  {
    title: 'Administration',
    items: [
      { label: 'Users', icon: 'pi pi-users', route: '/tenant/users', roles: ['TenantAdmin'] },
      { label: 'Subscription', icon: 'pi pi-credit-card', route: '/tenant/subscription', roles: ['TenantAdmin'] },
      { label: 'Settings', icon: 'pi pi-cog', route: '/tenant/settings', roles: ['TenantAdmin'] },
      { label: 'Audit history', icon: 'pi pi-history', route: '/tenant/audit', roles: ['TenantAdmin'] }
    ]
  }
];

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, BreadcrumbModule, ButtonModule, MenuModule, PopoverModule, AvatarModule, BadgeModule, TooltipModule, LogoComponent, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="min-h-screen flex">
      <!-- mobile backdrop -->
      @if (mobileOpen()) { <div class="fixed inset-0 bg-black/40 z-30 lg:hidden" (click)="mobileOpen.set(false)"></div> }

      <!-- sidebar -->
      <aside class="fixed lg:sticky top-0 z-40 h-screen flex flex-col border-r transition-all duration-200 bg-[var(--p-content-background)] border-[var(--p-content-border-color)]"
             [class.w-64]="!collapsed()" [class.w-[4.5rem]]="collapsed()"
             [class.-translate-x-full]="!mobileOpen()" [class.lg:translate-x-0]="true" [class.translate-x-0]="mobileOpen()">
        <div class="h-16 px-4 flex items-center border-b border-[var(--p-content-border-color)]"><app-logo [compact]="collapsed()" /></div>
        <nav class="flex-1 overflow-y-auto py-3 px-3 space-y-5" aria-label="Main navigation">
          @for (s of sections(); track s.title) {
            <div>
              @if (!collapsed()) { <div class="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-wider muted">{{ s.title }}</div> }
              @for (i of s.items; track i.route) {
                <a [routerLink]="i.route" routerLinkActive="nav-active" (click)="mobileOpen.set(false)"
                   class="nav-link flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium no-underline mb-0.5"
                   [pTooltip]="collapsed() ? i.label : ''" tooltipPosition="right">
                  <i [class]="i.icon + ' text-base w-5 text-center'"></i>
                  @if (!collapsed()) {
                    <span class="flex-1 truncate">{{ i.label }}</span>
                    @if (i.badge && pending() > 0) { <span class="bg-primary text-primary-contrast text-[11px] rounded-full px-1.5 min-w-5 text-center">{{ pending() }}</span> }
                  }
                </a>
              }
            </div>
          }
        </nav>
        <div class="p-3 border-t border-[var(--p-content-border-color)] hidden lg:block">
          <button type="button" class="nav-link w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm cursor-pointer bg-transparent border-0" (click)="toggleCollapsed()" [attr.aria-label]="collapsed() ? 'Expand sidebar' : 'Collapse sidebar'">
            <i [class]="collapsed() ? 'pi pi-angle-double-right' : 'pi pi-angle-double-left'"></i>
            @if (!collapsed()) { <span>Collapse</span> }
          </button>
        </div>
      </aside>

      <!-- main -->
      <div class="flex-1 min-w-0 flex flex-col">
        <header class="sticky top-0 z-20 h-16 px-4 md:px-6 flex items-center gap-3 border-b backdrop-blur bg-[color-mix(in_srgb,var(--p-content-background)_85%,transparent)] border-[var(--p-content-border-color)]">
          <p-button icon="pi pi-bars" [text]="true" severity="secondary" class="lg:hidden" (onClick)="mobileOpen.set(true)" ariaLabel="Open menu" />
          <p-breadcrumb [model]="crumbs()" [home]="home" styleClass="!bg-transparent !p-0 hidden sm:flex" />
          <div class="flex-1"></div>

          <!-- tenant context indicator -->
          @if (auth.user(); as u) {
            <div class="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-full border border-[var(--p-content-border-color)] text-sm" data-testid="tenant-indicator">
              @if (u.role === 'PlatformAdmin') {
                <i class="pi pi-globe text-red-500"></i><span class="font-medium">Platform</span>
              } @else {
                <i class="pi pi-building text-primary"></i><span class="font-medium">{{ u.tenantCode }}</span>
              }
            </div>
          }

          <p-button [icon]="theme.dark() ? 'pi pi-sun' : 'pi pi-moon'" [text]="true" [rounded]="true" severity="secondary" (onClick)="theme.toggle()" [ariaLabel]="theme.dark() ? 'Switch to light theme' : 'Switch to dark theme'" />

          <p-button icon="pi pi-bell" [text]="true" [rounded]="true" severity="secondary" (onClick)="bell.toggle($event); notify.markAllRead()" ariaLabel="Notifications"
                    [badge]="unread() ? '' + unread() : ''" badgeSeverity="danger" />
          <p-popover #bell>
            <div class="w-80 max-w-[85vw]">
              <div class="font-semibold mb-2">Notifications</div>
              @for (n of notify.items(); track n.id) {
                <div class="flex gap-3 py-2 border-b border-[var(--p-content-border-color)] last:border-0">
                  <i class="mt-0.5" [class]="n.severity === 'error' ? 'pi pi-times-circle text-red-500' : n.severity === 'success' ? 'pi pi-check-circle text-green-500' : n.severity === 'warn' ? 'pi pi-exclamation-triangle text-amber-500' : 'pi pi-info-circle text-sky-500'"></i>
                  <div class="min-w-0"><div class="text-sm font-medium">{{ n.title }}</div>
                    @if (n.detail) { <div class="text-xs muted break-words">{{ n.detail }}</div> }
                    <div class="text-[11px] muted">{{ n.at | date: 'shortTime' }}</div></div>
                </div>
              } @empty { <div class="muted text-sm py-4 text-center">You are all caught up.</div> }
            </div>
          </p-popover>

          <button type="button" class="flex items-center gap-2 bg-transparent border-0 cursor-pointer rounded-full pl-1 pr-2 py-1 hover:bg-[var(--p-content-hover-background)]" (click)="menu.toggle($event)" aria-label="Profile menu">
            <p-avatar [label]="initials()" shape="circle" styleClass="!bg-primary !text-primary-contrast" />
            <span class="hidden md:block text-left leading-tight"><span class="block text-sm font-medium">{{ auth.user()?.name }}</span><span class="block text-[11px] muted">{{ auth.user()?.email }}</span></span>
          </button>
          <p-menu #menu [model]="profileMenu" [popup]="true" />
        </header>

        <main class="flex-1 p-4 md:p-6 max-w-[1400px] w-full mx-auto"><router-outlet /></main>
      </div>
    </div>
  `,
  styles: `
    .nav-link { color: var(--p-text-muted-color); transition: background .15s, color .15s; }
    .nav-link:hover { background: var(--p-content-hover-background); color: var(--p-text-color); }
    .nav-active { background: color-mix(in srgb, var(--p-primary-color) 12%, transparent); color: var(--p-primary-color) !important; }
  `
})
export class ShellComponent {
  protected readonly auth = inject(AuthService);
  protected readonly theme = inject(ThemeService);
  protected readonly notify = inject(NotificationService);
  private readonly router = inject(Router);
  private readonly workflow = inject(WorkflowApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly collapsed = signal(localStorage.getItem('ph.sidebar') === '1');
  protected readonly mobileOpen = signal(false);
  protected readonly pending = signal(0);
  protected readonly crumbs = signal<MenuItem[]>([]);
  protected readonly home: MenuItem = { icon: 'pi pi-home', routerLink: '/' };

  protected readonly sections = computed(() => {
    const role = this.auth.role();
    return NAV.map((s) => ({ ...s, items: s.items.filter((i) => role && i.roles.includes(role)) })).filter((s) => s.items.length);
  });
  protected readonly unread = computed(() => this.notify.items().filter((n) => !n.read).length);
  protected readonly initials = computed(() => (this.auth.user()?.name ?? '?').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase());

  protected readonly profileMenu: MenuItem[] = [
    { label: 'Account', items: [
      { label: 'Tenant settings', icon: 'pi pi-cog', command: () => this.router.navigate(['/tenant/settings']), visible: false },
      { label: 'Sign out', icon: 'pi pi-sign-out', command: () => this.auth.logout() }
    ] }
  ];

  constructor() {
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd), startWith(null), takeUntilDestroyed()).subscribe(() => this.buildCrumbs());
    // Poll the number of workflow items waiting for the current role (drives the badge).
    interval(30_000).pipe(startWith(0), switchMap(() => this.workflow.stats().pipe(catchError(() => of(null)))), takeUntilDestroyed(this.destroyRef))
      .subscribe((s) => { if (s) this.pending.set(s.pendingForMe); });
    if (this.auth.isTenantAdmin()) (this.profileMenu[0].items![0] as MenuItem).visible = true;
  }

  protected toggleCollapsed() {
    this.collapsed.update((c) => !c);
    localStorage.setItem('ph.sidebar', this.collapsed() ? '1' : '0');
  }

  private buildCrumbs() {
    const items: MenuItem[] = [];
    let route = this.router.routerState.snapshot.root;
    let url = '';
    while (route.firstChild) {
      route = route.firstChild;
      url += '/' + route.url.map((s) => s.path).join('/');
      const label = route.data['breadcrumb'] as string | undefined;
      // empty-path children inherit their parent's data; skip them to avoid duplicate crumbs
      if (label && route.url.length && items.at(-1)?.label !== label) items.push({ label, routerLink: url });
    }
    this.crumbs.set(items);
  }
}




