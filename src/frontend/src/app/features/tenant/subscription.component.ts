import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { firstValueFrom, forkJoin, of, catchError } from 'rxjs';
import { ConfirmationService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { ProgressBarModule } from 'primeng/progressbar';
import { TableModule } from 'primeng/table';
import { IdentityApi, ProductApi, TenantApi } from '../../core/api';
import { Plan, TenantInfo } from '../../core/models';
import { NotificationService } from '../../core/notification.service';
import { PageHeaderComponent } from '../../shared/page-header.component';
import { StatusTagComponent } from '../../shared/status-tag.component';

@Component({
  selector: 'app-subscription',
  imports: [CurrencyPipe, DatePipe, ButtonModule, ProgressBarModule, TableModule, PageHeaderComponent, StatusTagComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header title="Subscription" subtitle="Plan changes are simulated: no payment is processed in this prototype" />

    @if (tenant()?.subscription; as s) {
      <div class="card p-6 mb-6 grid md:grid-cols-3 gap-6 items-center">
        <div><div class="text-sm muted">Current plan</div><div class="text-3xl font-bold mt-1">{{ s.planName }}</div>
          <div class="muted text-sm">{{ s.price | currency: 'USD' }} / month · since {{ s.startedAt | date: 'mediumDate' }}</div>
          <div class="mt-2"><app-status-tag [value]="s.status" /></div></div>
        <div>
          <div class="text-sm flex justify-between mb-1"><span>Products</span><span class="muted">{{ products() }} / {{ s.maxProducts }}</span></div>
          <p-progressbar [value]="pct(products(), s.maxProducts)" [showValue]="false" styleClass="!h-2" />
          <div class="text-sm flex justify-between mt-4 mb-1"><span>Users</span><span class="muted">{{ users() }} / {{ s.maxUsers }}</span></div>
          <p-progressbar [value]="pct(users(), s.maxUsers)" [showValue]="false" styleClass="!h-2" />
        </div>
        <div><div class="text-sm font-medium mb-2">Included features</div>
          <div class="flex flex-wrap gap-1.5">@for (f of s.features; track f) { <span class="text-xs px-2.5 py-1 rounded-full bg-primary-50 dark:bg-primary-950 text-primary"><i class="pi pi-check text-[10px] mr-1"></i>{{ f }}</span> }</div></div>
      </div>
    }

    <h2 class="text-lg font-semibold mt-0 mb-3">Available plans</h2>
    <div class="grid md:grid-cols-3 gap-4 mb-8">
      @for (p of plans(); track p.code) {
        <div class="card p-5 flex flex-col" [class.ring-2]="p.code === tenant()?.subscription?.planCode" [class.ring-primary]="p.code === tenant()?.subscription?.planCode">
          <div class="flex justify-between items-center"><div class="font-semibold text-lg">{{ p.name }}</div>@if (p.code === tenant()?.subscription?.planCode) { <span class="text-xs px-2 py-0.5 rounded-full bg-primary text-primary-contrast">Current</span> }</div>
          <div class="text-3xl font-bold mt-2">{{ p.monthlyPrice | currency: 'USD' : 'symbol' : '1.0-0' }}<span class="text-sm muted font-normal"> /mo</span></div>
          <ul class="list-none p-0 my-4 text-sm space-y-1.5 flex-1">
            <li><i class="pi pi-check text-green-500 mr-2"></i>{{ p.maxUsers }} users</li><li><i class="pi pi-check text-green-500 mr-2"></i>{{ p.maxProducts }} products</li>
            @for (f of p.features; track f) { <li><i class="pi pi-check text-green-500 mr-2"></i>{{ f }}</li> }
          </ul>
          <p-button [label]="p.code === tenant()?.subscription?.planCode ? 'Current plan' : 'Switch to ' + p.name" [disabled]="p.code === tenant()?.subscription?.planCode" [outlined]="true" styleClass="w-full" (onClick)="switchTo(p)" />
        </div>
      }
    </div>

    <h2 class="text-lg font-semibold mt-0 mb-3">History</h2>
    <div class="card p-4">
      <p-table [value]="history()" size="small" styleClass="text-sm">
        <ng-template #header><tr><th>Plan</th><th>Status</th><th>Started</th><th>Ended</th></tr></ng-template>
        <ng-template #body let-h><tr><td>{{ h.planName }}</td><td><app-status-tag [value]="h.status" /></td><td>{{ h.startedAt | date: 'medium' }}</td><td>{{ h.endedAt ? (h.endedAt | date: 'medium') : '—' }}</td></tr></ng-template>
      </p-table>
    </div>
  `
})
export class SubscriptionComponent implements OnInit {
  private readonly tenantApi = inject(TenantApi);
  private readonly productApi = inject(ProductApi);
  private readonly identity = inject(IdentityApi);
  private readonly notify = inject(NotificationService);
  private readonly confirm = inject(ConfirmationService);

  protected readonly tenant = signal<TenantInfo | null>(null);
  protected readonly plans = signal<Plan[]>([]);
  protected readonly history = signal<{ planName: string; status: string; startedAt: string; endedAt?: string }[]>([]);
  protected readonly products = signal(0);
  protected readonly users = signal(0);

  protected pct(v: number, max: number) { return max ? Math.min(100, Math.round((v / max) * 100)) : 0; }

  ngOnInit() { void this.load(); }

  private async load() {
    try {
      const r = await firstValueFrom(forkJoin({
        t: this.tenantApi.me(), p: this.tenantApi.plans(), h: this.tenantApi.subscriptionHistory(),
        s: this.productApi.summary().pipe(catchError(() => of(null))), u: this.identity.users().pipe(catchError(() => of([])))
      }));
      this.tenant.set(r.t); this.plans.set(r.p); this.history.set(r.h); this.products.set(r.s?.total ?? 0); this.users.set(r.u.length);
    } catch (e) { this.notify.error(e, 'Could not load subscription'); }
  }

  protected switchTo(p: Plan) {
    this.confirm.confirm({
      header: 'Change subscription', icon: 'pi pi-credit-card', acceptLabel: 'Activate plan',
      message: `Switch to the ${p.name} plan? Activation is simulated and no payment is taken.`,
      accept: async () => {
        try { await firstValueFrom(this.tenantApi.changePlan(p.code)); this.notify.success('Subscription updated', `${p.name} plan is active`); await this.load(); }
        catch (e) { this.notify.error(e); }
      }
    });
  }
}
