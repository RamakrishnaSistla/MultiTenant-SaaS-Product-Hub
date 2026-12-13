import { NavDirective } from '../../shared/nav.directive';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { firstValueFrom, forkJoin, of, catchError } from 'rxjs';
import { ChartModule } from 'primeng/chart';
import { ButtonModule } from 'primeng/button';
import { ProgressBarModule } from 'primeng/progressbar';
import { IdentityApi, ProductApi, TenantApi, WorkflowApi } from '../../core/api';
import { ProductSummary, TenantInfo } from '../../core/models';
import { AuthService } from '../../core/auth.service';
import { NotificationService } from '../../core/notification.service';
import { KpiCardComponent } from '../../shared/kpi-card.component';
import { PageHeaderComponent } from '../../shared/page-header.component';
import { StatusTagComponent } from '../../shared/status-tag.component';
import { barOptions, doughnutOptions, palette } from '../../shared/chart-helpers';

@Component({
  selector: 'app-tenant-dashboard',
  imports: [NavDirective, ChartModule, ButtonModule, ProgressBarModule, RouterLink, CurrencyPipe, DatePipe, KpiCardComponent, PageHeaderComponent, StatusTagComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header [title]="tenant()?.configuration?.displayName ?? 'Dashboard'" [subtitle]="'Tenant ' + (tenant()?.code ?? '') + ' · ' + (tenant()?.country ?? '')">
      <p-button label="Add product" icon="pi pi-plus" appNav="/products/new" />
    </app-page-header>

    <div class="grid sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
      <app-kpi-card label="Products" [value]="summary()?.total ?? 0" icon="pi pi-box" tint="#6366f1" [hint]="'Limit ' + (summary()?.maxProducts ?? '—')" [loading]="loading()" />
      <app-kpi-card label="Active products" [value]="statusCount('Active')" icon="pi pi-check-circle" tint="#10b981" [loading]="loading()" />
      <app-kpi-card label="Inventory value" [value]="((summary()?.inventoryValue ?? 0) | currency: 'USD' : 'symbol' : '1.0-0') ?? ''" icon="pi pi-wallet" tint="#0ea5e9" hint="Active products" [loading]="loading()" />
      <app-kpi-card label="Users" [value]="userCount()" icon="pi pi-users" tint="#f59e0b" [hint]="'Limit ' + (tenant()?.subscription?.maxUsers ?? '—')" [loading]="loading()" />
    </div>

    <div class="grid lg:grid-cols-3 gap-4 mb-6">
      <div class="card p-5"><div class="font-semibold mb-3">Products by status</div><p-chart type="doughnut" [data]="statusChart()" [options]="donut" height="15rem" /></div>
      <div class="card p-5 lg:col-span-2"><div class="font-semibold mb-3">Products by category</div><p-chart type="bar" [data]="categoryChart()" [options]="bar" height="15rem" /></div>
    </div>

    <div class="grid lg:grid-cols-3 gap-4">
      <div class="card p-5 lg:col-span-2">
        <div class="flex justify-between mb-3"><div class="font-semibold">Recently added</div><a routerLink="/products" class="text-sm text-primary">View all</a></div>
        @for (p of summary()?.recent ?? []; track p.id) {
          <a [routerLink]="['/products', p.id]" class="flex items-center justify-between py-2.5 border-b last:border-0 border-[var(--p-content-border-color)] no-underline" style="color: inherit">
            <div><div class="text-sm font-medium">{{ p.name }}</div><div class="text-xs muted">{{ p.sku }} · {{ p.createdAt | date: 'mediumDate' }}</div></div>
            <app-status-tag [value]="p.status" />
          </a>
        } @empty { <div class="muted text-sm text-center py-8">No products yet. Create your first one.</div> }
      </div>
      <div class="card p-5">
        <div class="font-semibold mb-3">Plan: <app-status-tag [value]="tenant()?.subscription?.planCode" /></div>
        <div class="text-sm mb-1 flex justify-between"><span>Products</span><span class="muted">{{ summary()?.total ?? 0 }} / {{ summary()?.maxProducts ?? 0 }}</span></div>
        <p-progressbar [value]="pct(summary()?.total, summary()?.maxProducts)" [showValue]="false" styleClass="!h-2 mb-4" />
        <div class="text-sm mb-1 flex justify-between"><span>Users</span><span class="muted">{{ userCount() }} / {{ tenant()?.subscription?.maxUsers ?? 0 }}</span></div>
        <p-progressbar [value]="pct(userCount(), tenant()?.subscription?.maxUsers)" [showValue]="false" styleClass="!h-2 mb-5" />
        <p-button label="Manage subscription" icon="pi pi-credit-card" severity="secondary" [outlined]="true" styleClass="w-full" appNav="/tenant/subscription" />
        @if (pending() > 0) { <p-button class="block mt-2" [label]="pending() + ' approval(s) waiting'" icon="pi pi-inbox" [text]="true" styleClass="w-full" appNav="/workflow/inbox" /> }
      </div>
    </div>
  `
})
export class TenantDashboardComponent implements OnInit {
  private readonly tenantApi = inject(TenantApi);
  private readonly productApi = inject(ProductApi);
  private readonly identity = inject(IdentityApi);
  private readonly workflow = inject(WorkflowApi);
  private readonly notify = inject(NotificationService);
  protected readonly auth = inject(AuthService);

  protected readonly loading = signal(true);
  protected readonly tenant = signal<TenantInfo | null>(null);
  protected readonly summary = signal<ProductSummary | null>(null);
  protected readonly userCount = signal(0);
  protected readonly pending = signal(0);
  protected readonly bar = barOptions();
  protected readonly donut = doughnutOptions();

  protected readonly statusChart = computed(() => {
    const s = this.summary()?.byStatus ?? [];
    const colors: Record<string, string> = { Active: '#10b981', Draft: '#94a3b8', Archived: '#f59e0b' };
    return { labels: s.map((x) => x.status), datasets: [{ data: s.map((x) => x.count), backgroundColor: s.map((x) => colors[x.status] ?? '#6366f1'), borderWidth: 0 }] };
  });
  protected readonly categoryChart = computed(() => {
    const s = this.summary()?.byCategory ?? [];
    return { labels: s.map((x) => x.category), datasets: [{ data: s.map((x) => x.count), backgroundColor: palette(s.length), borderRadius: 8, maxBarThickness: 40 }] };
  });

  protected statusCount(s: string) { return this.summary()?.byStatus.find((x) => x.status === s)?.count ?? 0; }
  protected pct(v?: number, max?: number) { return max ? Math.min(100, Math.round(((v ?? 0) / max) * 100)) : 0; }

  async ngOnInit() {
    try {
      const r = await firstValueFrom(forkJoin({
        t: this.tenantApi.me(), s: this.productApi.summary(),
        u: this.identity.users().pipe(catchError(() => of([]))),
        w: this.workflow.stats().pipe(catchError(() => of({ byStatus: [], pendingForMe: 0 })))
      }));
      this.tenant.set(r.t); this.summary.set(r.s); this.userCount.set(r.u.length); this.pending.set(r.w.pendingForMe);
    } catch (e) { this.notify.error(e, 'Could not load the dashboard'); }
    finally { this.loading.set(false); }
  }
}


