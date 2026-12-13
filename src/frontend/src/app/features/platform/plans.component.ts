import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { CurrencyPipe } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { InputNumberModule } from 'primeng/inputnumber';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { MultiSelectModule } from 'primeng/multiselect';
import { TenantApi } from '../../core/api';
import { Plan } from '../../core/models';
import { NotificationService } from '../../core/notification.service';
import { PageHeaderComponent } from '../../shared/page-header.component';
import { StatusTagComponent } from '../../shared/status-tag.component';

@Component({
  selector: 'app-plans',
  imports: [ReactiveFormsModule, CurrencyPipe, TableModule, ButtonModule, DialogModule, InputTextModule, InputNumberModule, ToggleSwitchModule, MultiSelectModule, PageHeaderComponent, StatusTagComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header title="Subscription plans" subtitle="Plans define limits and feature entitlements for tenants">
      <p-button label="New plan" icon="pi pi-plus" (onClick)="edit(null)" />
    </app-page-header>
    <div class="card p-4">
      <p-table [value]="plans()" [loading]="loading()" size="small" styleClass="text-sm">
        <ng-template #header><tr><th>Plan</th><th class="text-right">Price / month</th><th class="text-right">Users</th><th class="text-right">Products</th><th>Features</th><th>Status</th><th class="w-20"></th></tr></ng-template>
        <ng-template #body let-p>
          <tr><td><div class="font-medium">{{ p.name }}</div><div class="text-xs muted">{{ p.code }}</div></td>
            <td class="text-right">{{ p.monthlyPrice | currency: 'USD' }}</td><td class="text-right">{{ p.maxUsers }}</td><td class="text-right">{{ p.maxProducts }}</td>
            <td><div class="flex flex-wrap gap-1">@for (f of p.features; track f) { <span class="text-xs px-2 py-0.5 rounded-full bg-[var(--p-content-hover-background)]">{{ f }}</span> }</div></td>
            <td><app-status-tag [value]="p.isActive ? 'Active' : 'Archived'" /></td>
            <td class="text-right"><p-button icon="pi pi-pencil" [text]="true" severity="secondary" ariaLabel="Edit plan" (onClick)="edit(p)" /></td></tr>
        </ng-template>
      </p-table>
    </div>

    <p-dialog [visible]="open()" (visibleChange)="open.set($event)" [modal]="true" [header]="editing() ? 'Edit plan' : 'New plan'" [style]="{ width: '34rem', maxWidth: '95vw' }">
      <form [formGroup]="form" class="grid grid-cols-2 gap-4" (ngSubmit)="save()">
        <div class="flex flex-col gap-1.5"><label class="text-sm font-medium" for="code">Code</label><input pInputText id="code" formControlName="code" [readonly]="!!editing()" /></div>
        <div class="flex flex-col gap-1.5"><label class="text-sm font-medium" for="name">Name</label><input pInputText id="name" formControlName="name" /></div>
        <div class="col-span-2 flex flex-col gap-1.5"><label class="text-sm font-medium" for="desc">Description</label><input pInputText id="desc" formControlName="description" /></div>
        <div class="flex flex-col gap-1.5"><label class="text-sm font-medium" for="price">Monthly price (USD)</label><p-inputnumber inputId="price" formControlName="monthlyPrice" mode="currency" currency="USD" [min]="0" styleClass="w-full" /></div>
        <div class="flex flex-col gap-1.5"><label class="text-sm font-medium" for="sort">Sort order</label><p-inputnumber inputId="sort" formControlName="sortOrder" [min]="0" styleClass="w-full" /></div>
        <div class="flex flex-col gap-1.5"><label class="text-sm font-medium" for="mu">Max users</label><p-inputnumber inputId="mu" formControlName="maxUsers" [min]="1" styleClass="w-full" /></div>
        <div class="flex flex-col gap-1.5"><label class="text-sm font-medium" for="mp">Max products</label><p-inputnumber inputId="mp" formControlName="maxProducts" [min]="1" styleClass="w-full" /></div>
        <div class="col-span-2 flex flex-col gap-1.5"><label class="text-sm font-medium">Features</label><p-multiselect [options]="featureOptions" formControlName="features" appendTo="body" placeholder="Select features" styleClass="w-full" /></div>
        <div class="col-span-2 flex items-center gap-2"><p-toggleswitch formControlName="isActive" inputId="active" /><label for="active" class="text-sm">Available for new subscriptions</label></div>
      </form>
      <ng-template #footer>
        <p-button label="Cancel" severity="secondary" [text]="true" (onClick)="open.set(false)" />
        <p-button label="Save plan" icon="pi pi-check" [disabled]="form.invalid" [loading]="saving()" (onClick)="save()" />
      </ng-template>
    </p-dialog>
  `
})
export class PlansComponent implements OnInit {
  private readonly api = inject(TenantApi);
  private readonly notify = inject(NotificationService);
  private readonly fb = inject(FormBuilder).nonNullable;
  protected readonly plans = signal<Plan[]>([]);
  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly open = signal(false);
  protected readonly editing = signal<Plan | null>(null);
  protected readonly featureOptions = ['product-catalog', 'product-images', 'audit-history', 'advanced-analytics', 'priority-support'];
  protected readonly form = this.fb.group({
    code: ['', [Validators.required, Validators.pattern(/^[a-z0-9-]+$/)]], name: ['', Validators.required], description: [''],
    monthlyPrice: [0, [Validators.required, Validators.min(0)]], maxUsers: [5, Validators.min(1)], maxProducts: [50, Validators.min(1)],
    features: [['product-catalog'] as string[]], isActive: [true], sortOrder: [10]
  });

  ngOnInit() { void this.load(); }

  private async load() {
    this.loading.set(true);
    try { this.plans.set(await firstValueFrom(this.api.adminPlans())); } catch (e) { this.notify.error(e); } finally { this.loading.set(false); }
  }

  protected edit(p: Plan | null) {
    this.editing.set(p);
    this.form.reset(p ? { code: p.code, name: p.name, description: p.description, monthlyPrice: p.monthlyPrice, maxUsers: p.maxUsers, maxProducts: p.maxProducts, features: p.features, isActive: p.isActive, sortOrder: p.sortOrder }
      : { code: '', name: '', description: '', monthlyPrice: 0, maxUsers: 5, maxProducts: 50, features: ['product-catalog'], isActive: true, sortOrder: 10 });
    this.open.set(true);
  }

  protected async save() {
    if (this.form.invalid) return;
    this.saving.set(true);
    try {
      const v = this.form.getRawValue();
      await firstValueFrom(this.api.savePlan(this.editing()?.id ?? null, { ...v, features: v.features.join(',') }));
      this.notify.success('Plan saved', v.name); this.open.set(false); await this.load();
    } catch (e) { this.notify.error(e); } finally { this.saving.set(false); }
  }
}
