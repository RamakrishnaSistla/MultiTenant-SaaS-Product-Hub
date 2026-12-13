import { NavDirective } from '../../shared/nav.directive';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { forkJoin, firstValueFrom, of, catchError } from 'rxjs';
import { ChartModule } from 'primeng/chart';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { IdentityApi, ProductApi, TenantApi } from '../../core/api';
import { PlatformDashboard, RegistrationRow, TenantRow } from '../../core/models';
import { NotificationService } from '../../core/notification.service';
import { KpiCardComponent } from '../../shared/kpi-card.component';
import { PageHeaderComponent } from '../../shared/page-header.component';
import { StatusTagComponent } from '../../shared/status-tag.component';
import { barOptions, doughnutOptions, palette } from '../../shared/chart-helpers';

@Component({
  selector: 'app-platform-dashboard',
  imports: [NavDirective, ChartModule, TableModule, ButtonModule, RouterLink, DatePipe, KpiCardComponent, PageHeaderComponent, StatusTagComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header title="Platform dashboard" subtitle="Health of the whole SaaS platform at a glance">
      <p-button label="Review approvals" icon="pi pi-verified" appNav="/platform/approvals" [badge]="pending() ? '' + pending() : ''" />
    </app-page-header>

    <div class="grid sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
      <app-kpi-card label="Total tenants" [value]="totalTenants()" icon="pi pi-building" tint="#6366f1" [loading]="loading()" />
      <app-kpi-card label="Active tenants" [value]="count('tenants', 'Active')" icon="pi pi-check-circle" tint="#10b981" [loading]="loading()" />
      <app-kpi-card label="Awaiting approval" [value]="pending()" icon="pi pi-clock" tint="#f59e0b" hint="Registrations under review" [loading]="loading()" />
      <app-kpi-card label="Suspended" [value]="count('tenants', 'Suspended')" icon="pi pi-ban" tint="#ef4444" [loading]="loading()" />
    </div>

    <div class="grid lg:grid-cols-3 gap-4 mb-6">
      <div class="card p-5 lg:col-span-2"><div class="font-semibold mb-3">Registrations per month</div>
        <div class="h-64"><p-chart type="bar" [data]="monthly()" [options]="bar" height="16rem" /></div></div>
      <div class="card p-5"><div class="font-semibold mb-3">Tenants by plan</div>
        <div class="h-64"><p-chart type="doughnut" [data]="byPlan()" [options]="donut" height="16rem" /></div></div>
    </div>

    <div class="grid xl:grid-cols-5 gap-4">
      <div class="card p-5 xl:col-span-3">
        <div class="flex items-center justify-between mb-3"><div class="font-semibold">Tenant usage overview</div><a routerLink="/platform/tenants" class="text-sm text-primary">All tenants</a></div>
        <p-table [value]="tenants()" [rows]="6" [paginator]="tenants().length > 6" size="small" styleClass="text-sm">
          <ng-template #header><tr><th>Tenant</th><th>Plan</th><th class="text-right">Users</th><th class="text-right">Products</th><th>Status</th></tr></ng-template>
          <ng-template #body let-t>
            <tr><td><div class="font-medium">{{ t.name }}</div><div class="text-xs muted">{{ t.code }}</div></td>
              <td><app-status-tag [value]="t.planCode" /></td>
              <td class="text-right">{{ users()[t.id] ?? 0 }}</td><td class="text-right">{{ products()[t.id] ?? 0 }}</td>
              <td><app-status-tag [value]="t.status" /></td></tr>
          </ng-template>
          <ng-template #emptymessage><tr><td colspan="5" class="text-center muted py-6">No tenants yet.</td></tr></ng-template>
        </p-table>
      </div>
      <div class="card p-5 xl:col-span-2">
        <div class="font-semibold mb-3">Latest registrations</div>
        @for (r of recent(); track r.id) {
          <div class="flex items-center justify-between py-2.5 border-b last:border-0 border-[var(--p-content-border-color)]">
            <div class="min-w-0"><div class="text-sm font-medium truncate">{{ r.organizationName }}</div><div class="text-xs muted">{{ r.submittedAt | date: 'medium' }}</div></div>
            <app-status-tag [value]="r.status" />
          </div>
        } @empty { <div class="muted text-sm py-6 text-center">No registrations yet.</div> }
      </div>
    </div>
  `
})
export class PlatformDashboardComponent implements OnInit {
  private readonly tenantApi = inject(TenantApi);
  private readonly identity = inject(IdentityApi);
  private readonly productApi = inject(ProductApi);
  private readonly notify = inject(NotificationService);

  protected readonly loading = signal(true);
  protected readonly data = signal<PlatformDashboard | null>(null);
  protected readonly tenants = signal<TenantRow[]>([]);
  protected readonly recent = signal<RegistrationRow[]>([]);
  protected readonly users = signal<Record<string, number | undefined>>({});
  protected readonly products = signal<Record<string, number | undefined>>({});
  protected readonly bar = barOptions();
  protected readonly donut = doughnutOptions();

  protected readonly pending = computed(() => this.count('registrations', 'UnderReview'));
  protected readonly totalTenants = computed(() => (this.data()?.tenants ?? []).reduce((a, b) => a + b.count, 0));
  protected readonly monthly = computed(() => {
    const m = this.data()?.registrationsPerMonth ?? [];
    return { labels: m.map((x) => x.month), datasets: [{ data: m.map((x) => x.count), backgroundColor: '#6366f1', borderRadius: 8, maxBarThickness: 36 }] };
  });
  protected readonly byPlan = computed(() => {
    const p = this.data()?.plans ?? [];
    return { labels: p.map((x) => x.plan), datasets: [{ data: p.map((x) => x.count), backgroundColor: palette(p.length), borderWidth: 0 }] };
  });

  protected count(kind: 'tenants' | 'registrations', status: string): number {
    return this.data()?.[kind].find((x) => x.status === status)?.count ?? 0;
  }

  async ngOnInit() {
    try {
            const r = await firstValueFrom(forkJoin({
        d: this.tenantApi.dashboard(),
        t: this.tenantApi.tenants({ pageSize: 100 }),
        reg: this.tenantApi.registrations(),
        u: this.identity.usage().pipe(catchError(() => of([] as { tenantId: string; users: number }[]))),
        p: this.productApi.usage().pipe(catchError(() => of([] as { tenantId: string; products: number }[])))
      }));
      this.data.set(r.d); this.tenants.set(r.t.items); this.recent.set(r.reg.slice(0, 6));
      this.users.set(Object.fromEntries(r.u.map((x) => [x.tenantId, x.users])));
      this.products.set(Object.fromEntries(r.p.map((x) => [x.tenantId, x.products])));
    } catch (e) { this.notify.error(e, 'Could not load the dashboard'); }
    finally { this.loading.set(false); }
  }
}






