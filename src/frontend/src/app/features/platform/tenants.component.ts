import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { firstValueFrom, forkJoin, of, catchError } from 'rxjs';
import { ConfirmationService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { SelectModule } from 'primeng/select';
import { DialogModule } from 'primeng/dialog';
import { TextareaModule } from 'primeng/textarea';
import { IdentityApi, ProductApi, TenantApi } from '../../core/api';
import { TenantRow } from '../../core/models';
import { NotificationService } from '../../core/notification.service';
import { PageHeaderComponent } from '../../shared/page-header.component';
import { StatusTagComponent } from '../../shared/status-tag.component';

@Component({
  selector: 'app-platform-tenants',
  imports: [FormsModule, DatePipe, TableModule, ButtonModule, InputTextModule, IconFieldModule, InputIconModule, SelectModule, DialogModule, TextareaModule, PageHeaderComponent, StatusTagComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header title="Tenants" subtitle="Activate, suspend and monitor every tenant" />
    <div class="card p-4">
      <div class="flex flex-wrap gap-3 mb-4">
        <p-iconfield class="flex-1 min-w-56"><p-inputicon class="pi pi-search" /><input pInputText class="w-full" placeholder="Search name, code or admin email" aria-label="Search tenants" [ngModel]="search()" (ngModelChange)="search.set($event)" (keyup.enter)="load()" /></p-iconfield>
        <p-select [options]="statuses" [ngModel]="status()" (ngModelChange)="status.set($event ?? ''); load()" optionLabel="label" optionValue="value" placeholder="All statuses" [showClear]="true" ariaLabel="Status filter" />
        <p-button label="Search" icon="pi pi-search" (onClick)="load()" />
      </div>
      <p-table [value]="rows()" [loading]="loading()" size="small" styleClass="text-sm" [rowHover]="true">
        <ng-template #header><tr><th>Tenant</th><th>Administrator</th><th>Plan</th><th class="text-right">Users</th><th class="text-right">Products</th><th>Status</th><th>Activated</th><th class="w-28"></th></tr></ng-template>
        <ng-template #body let-t>
          <tr>
            <td><div class="font-medium">{{ t.name }}</div><div class="text-xs muted">{{ t.code }} · {{ t.country }}</div></td>
            <td>{{ t.adminEmail }}</td>
            <td><app-status-tag [value]="t.planCode" /></td>
            <td class="text-right">{{ users()[t.id] ?? 0 }}</td><td class="text-right">{{ products()[t.id] ?? 0 }}</td>
            <td><app-status-tag [value]="t.status" />@if (t.suspensionReason) { <div class="text-xs muted mt-1 max-w-40 truncate" [title]="t.suspensionReason">{{ t.suspensionReason }}</div> }</td>
            <td>{{ t.activatedAt ? (t.activatedAt | date: 'mediumDate') : '—' }}</td>
            <td class="text-right">
              @if (t.status === 'Active') { <p-button label="Suspend" icon="pi pi-ban" severity="danger" [text]="true" size="small" (onClick)="askSuspend(t)" /> }
              @if (t.status === 'Suspended') { <p-button label="Activate" icon="pi pi-play" severity="success" [text]="true" size="small" (onClick)="confirmActivate(t)" /> }
            </td>
          </tr>
        </ng-template>
        <ng-template #emptymessage><tr><td colspan="8" class="text-center py-10 muted">No tenants match your search.</td></tr></ng-template>
      </p-table>
    </div>

    <p-dialog [visible]="!!target()" (visibleChange)="!$event && target.set(null)" [modal]="true" header="Suspend tenant" [style]="{ width: '28rem', maxWidth: '95vw' }">
      <p class="mt-0 text-sm">Users of <b>{{ target()?.name }}</b> will be signed out of API access immediately. Their data is kept.</p>
      <label for="reason" class="text-sm font-medium">Reason</label>
      <textarea pTextarea id="reason" rows="3" class="w-full mt-1" [ngModel]="reason()" (ngModelChange)="reason.set($event)"></textarea>
      <ng-template #footer>
        <p-button label="Cancel" severity="secondary" [text]="true" (onClick)="target.set(null)" />
        <p-button label="Suspend tenant" severity="danger" icon="pi pi-ban" [disabled]="!reason().trim()" (onClick)="suspend()" />
      </ng-template>
    </p-dialog>
  `
})
export class PlatformTenantsComponent implements OnInit {
  private readonly api = inject(TenantApi);
  private readonly identity = inject(IdentityApi);
  private readonly productApi = inject(ProductApi);
  private readonly notify = inject(NotificationService);
  private readonly confirm = inject(ConfirmationService);

  protected readonly statuses = [{ label: 'Active', value: 'Active' }, { label: 'Suspended', value: 'Suspended' }, { label: 'Provisioning', value: 'Provisioning' }];
  protected readonly rows = signal<TenantRow[]>([]);
  protected readonly users = signal<Record<string, number | undefined>>({});
  protected readonly products = signal<Record<string, number | undefined>>({});
  protected readonly loading = signal(false);
  protected readonly search = signal('');
  protected readonly status = signal('');
  protected readonly target = signal<TenantRow | null>(null);
  protected readonly reason = signal('');

  ngOnInit() { void this.load(); }

  protected async load() {
    this.loading.set(true);
    try {
      const r = await firstValueFrom(forkJoin({
        t: this.api.tenants({ search: this.search(), status: this.status(), pageSize: 100 }),
        u: this.identity.usage().pipe(catchError(() => of([]))), p: this.productApi.usage().pipe(catchError(() => of([])))
      }));
      this.rows.set(r.t.items);
      this.users.set(Object.fromEntries(r.u.map((x) => [x.tenantId, x.users])));
      this.products.set(Object.fromEntries(r.p.map((x) => [x.tenantId, x.products])));
    } catch (e) { this.notify.error(e, 'Could not load tenants'); }
    finally { this.loading.set(false); }
  }

  protected askSuspend(t: TenantRow) { this.reason.set(''); this.target.set(t); }

  protected async suspend() {
    const t = this.target(); if (!t) return;
    try { await firstValueFrom(this.api.suspend(t.id, this.reason())); this.notify.warn('Tenant suspended', t.name); this.target.set(null); await this.load(); }
    catch (e) { this.notify.error(e); }
  }

  protected confirmActivate(t: TenantRow) {
    this.confirm.confirm({
      header: 'Re-activate tenant', message: `Allow ${t.name} to sign in and use the platform again?`, icon: 'pi pi-play', acceptLabel: 'Activate',
      accept: async () => { try { await firstValueFrom(this.api.activate(t.id)); this.notify.success('Tenant activated', t.name); await this.load(); } catch (e) { this.notify.error(e); } }
    });
  }
}

