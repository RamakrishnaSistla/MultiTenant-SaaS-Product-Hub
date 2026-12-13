import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { TenantApi } from '../../core/api';
import { TenantInfo } from '../../core/models';
import { NotificationService } from '../../core/notification.service';
import { PageHeaderComponent } from '../../shared/page-header.component';
import { StatusTagComponent } from '../../shared/status-tag.component';

@Component({
  selector: 'app-tenant-settings',
  imports: [ReactiveFormsModule, ButtonModule, InputTextModule, SelectModule, ToggleSwitchModule, PageHeaderComponent, StatusTagComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header title="Tenant settings" subtitle="Configuration that applies to your whole organization" />
    <div class="grid lg:grid-cols-3 gap-4">
      <form class="card p-6 lg:col-span-2 grid sm:grid-cols-2 gap-4" [formGroup]="form" (ngSubmit)="save()">
        <div class="sm:col-span-2 flex flex-col gap-1.5"><label for="dn" class="text-sm font-medium">Display name</label><input pInputText id="dn" formControlName="displayName" />
          @if (form.controls.displayName.touched && form.controls.displayName.invalid) { <small class="text-red-500">Required.</small> }</div>
        <div class="flex flex-col gap-1.5"><label for="tz" class="text-sm font-medium">Time zone</label><p-select inputId="tz" formControlName="timeZone" [options]="zones" [filter]="true" styleClass="w-full" /></div>
        <div class="flex flex-col gap-1.5"><label for="loc" class="text-sm font-medium">Locale</label><p-select inputId="loc" formControlName="locale" [options]="locales" styleClass="w-full" /></div>
        <div class="flex flex-col gap-1.5"><label for="cur" class="text-sm font-medium">Currency</label><p-select inputId="cur" formControlName="currency" [options]="currencies" styleClass="w-full" /></div>
        <div class="flex flex-col gap-1.5"><label for="col" class="text-sm font-medium">Brand color</label>
          <div class="flex items-center gap-2"><input id="col" type="color" formControlName="primaryColor" class="w-12 h-10 rounded-lg border-0 bg-transparent cursor-pointer" aria-label="Brand color" /><span class="text-sm muted font-mono">{{ form.value.primaryColor }}</span></div></div>
        <div class="sm:col-span-2 flex flex-col gap-1.5"><label for="se" class="text-sm font-medium">Support email</label><input pInputText id="se" type="email" formControlName="supportEmail" />
          @if (form.controls.supportEmail.invalid) { <small class="text-red-500">Enter a valid email.</small> }</div>
        <div class="sm:col-span-2 flex items-center gap-3"><p-toggleswitch formControlName="allowUserInvitations" inputId="inv" /><label for="inv" class="text-sm">Allow administrators to add users</label></div>
        <div class="sm:col-span-2 flex justify-end"><p-button type="submit" label="Save settings" icon="pi pi-check" [loading]="saving()" [disabled]="form.invalid || form.pristine" /></div>
      </form>

      <div class="card p-6 h-fit">
        <div class="font-semibold mb-4">Tenant</div>
        <dl class="grid grid-cols-2 gap-y-3 text-sm m-0">
          <dt class="muted">Code</dt><dd class="m-0 font-mono">{{ tenant()?.code }}</dd>
          <dt class="muted">Status</dt><dd class="m-0"><app-status-tag [value]="tenant()?.status" /></dd>
          <dt class="muted">Type</dt><dd class="m-0">{{ tenant()?.organizationType }}</dd>
          <dt class="muted">Country</dt><dd class="m-0">{{ tenant()?.country }}</dd>
          <dt class="muted">Plan</dt><dd class="m-0"><app-status-tag [value]="tenant()?.subscription?.planCode" /></dd>
          <dt class="muted">Tenant ID</dt><dd class="m-0 text-xs break-all font-mono">{{ tenant()?.id }}</dd>
        </dl>
      </div>
    </div>
  `
})
export class TenantSettingsComponent implements OnInit {
  private readonly api = inject(TenantApi);
  private readonly notify = inject(NotificationService);
  private readonly fb = inject(FormBuilder).nonNullable;
  protected readonly tenant = signal<TenantInfo | null>(null);
  protected readonly saving = signal(false);
  protected readonly zones = ['UTC', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'Europe/London', 'Europe/Berlin', 'Asia/Kolkata', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney'];
  protected readonly locales = ['en-US', 'en-GB', 'de-DE', 'fr-FR', 'es-ES', 'ja-JP'];
  protected readonly currencies = ['USD', 'EUR', 'GBP', 'INR', 'JPY', 'AUD'];
  protected readonly form = this.fb.group({
    displayName: ['', [Validators.required, Validators.maxLength(200)]], timeZone: ['UTC'], locale: ['en-US'], currency: ['USD'],
    primaryColor: ['#4f46e5', Validators.pattern(/^#[0-9a-fA-F]{6}$/)], supportEmail: ['', Validators.email], allowUserInvitations: [true]
  });

  async ngOnInit() {
    try { const t = await firstValueFrom(this.api.me()); this.tenant.set(t); this.form.reset({ ...t.configuration }); }
    catch (e) { this.notify.error(e, 'Could not load settings'); }
  }

  protected async save() {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    this.saving.set(true);
    try { await firstValueFrom(this.api.saveSettings(this.form.getRawValue())); this.notify.success('Settings saved'); this.form.markAsPristine(); }
    catch (e) { this.notify.error(e); } finally { this.saving.set(false); }
  }
}
