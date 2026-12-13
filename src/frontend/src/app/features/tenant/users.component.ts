import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { ConfirmationService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { PasswordModule } from 'primeng/password';
import { SelectModule } from 'primeng/select';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { IdentityApi } from '../../core/api';
import { AuthService } from '../../core/auth.service';
import { TenantUserRow } from '../../core/models';
import { NotificationService } from '../../core/notification.service';
import { PageHeaderComponent } from '../../shared/page-header.component';
import { StatusTagComponent } from '../../shared/status-tag.component';

@Component({
  selector: 'app-tenant-users',
  imports: [ReactiveFormsModule, DatePipe, TableModule, ButtonModule, DialogModule, InputTextModule, PasswordModule, SelectModule, ToggleSwitchModule, PageHeaderComponent, StatusTagComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header title="Users" subtitle="Everyone who can sign in to this tenant">
      <p-button label="Add user" icon="pi pi-user-plus" (onClick)="edit(null)" />
    </app-page-header>

    <div class="grid xl:grid-cols-4 gap-4">
      <div class="card p-4 xl:col-span-3">
        <p-table [value]="users()" [loading]="loading()" size="small" styleClass="text-sm" [rowHover]="true">
          <ng-template #header><tr><th>User</th><th>Role</th><th>Status</th><th>Last sign-in</th><th class="w-28"></th></tr></ng-template>
          <ng-template #body let-u>
            <tr><td><div class="font-medium">{{ u.displayName }}</div><div class="text-xs muted">{{ u.email }}</div></td>
              <td><app-status-tag [value]="u.role" /></td>
              <td><app-status-tag [value]="u.isActive ? 'Active' : 'Suspended'" /></td>
              <td>{{ u.lastLoginAt ? (u.lastLoginAt | date: 'medium') : 'Never' }}</td>
              <td class="text-right">
                <p-button icon="pi pi-pencil" [text]="true" severity="secondary" ariaLabel="Edit user" (onClick)="edit(u)" />
                @if (u.id !== auth.user()?.id) { <p-button icon="pi pi-trash" [text]="true" severity="danger" ariaLabel="Delete user" (onClick)="remove(u)" /> }
              </td></tr>
          </ng-template>
        </p-table>
      </div>
      <div class="card p-4 h-fit">
        <div class="font-semibold mb-3">Roles and permissions</div>
        @for (r of roles(); track r.name) {
          <div class="mb-4"><app-status-tag [value]="r.name" />
            <div class="flex flex-wrap gap-1 mt-2">@for (p of r.permissions; track p) { <span class="text-[11px] px-2 py-0.5 rounded-full bg-[var(--p-content-hover-background)] font-mono">{{ p }}</span> }</div></div>
        }
      </div>
    </div>

    <p-dialog [visible]="open()" (visibleChange)="open.set($event)" [modal]="true" [header]="editing() ? 'Edit user' : 'Add user'" [style]="{ width: '30rem', maxWidth: '95vw' }">
      <form [formGroup]="form" class="flex flex-col gap-4">
        <div class="flex flex-col gap-1.5"><label for="uemail" class="text-sm font-medium">Email</label><input pInputText id="uemail" type="email" formControlName="email" [readonly]="!!editing()" /></div>
        <div class="flex flex-col gap-1.5"><label for="uname" class="text-sm font-medium">Display name</label><input pInputText id="uname" formControlName="displayName" /></div>
        <div class="flex flex-col gap-1.5"><label for="urole" class="text-sm font-medium">Role</label><p-select inputId="urole" formControlName="role" [options]="roleOptions" appendTo="body" styleClass="w-full" /></div>
        @if (!editing()) {
          <div class="flex flex-col gap-1.5"><label for="upw" class="text-sm font-medium">Initial password</label><p-password inputId="upw" formControlName="password" [toggleMask]="true" [feedback]="false" styleClass="w-full" inputStyleClass="w-full" autocomplete="new-password" /><small class="muted">Minimum 8 characters.</small></div>
        } @else {
          <div class="flex items-center gap-2"><p-toggleswitch formControlName="isActive" inputId="uactive" /><label for="uactive" class="text-sm">Can sign in</label></div>
        }
      </form>
      <ng-template #footer>
        <p-button label="Cancel" severity="secondary" [text]="true" (onClick)="open.set(false)" />
        <p-button [label]="editing() ? 'Save changes' : 'Create user'" icon="pi pi-check" [disabled]="form.invalid" [loading]="saving()" (onClick)="save()" />
      </ng-template>
    </p-dialog>
  `
})
export class TenantUsersComponent implements OnInit {
  private readonly api = inject(IdentityApi);
  private readonly notify = inject(NotificationService);
  private readonly confirm = inject(ConfirmationService);
  private readonly fb = inject(FormBuilder).nonNullable;
  protected readonly auth = inject(AuthService);

  protected readonly users = signal<TenantUserRow[]>([]);
  protected readonly roles = signal<{ name: string; permissions: string[] }[]>([]);
  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly open = signal(false);
  protected readonly editing = signal<TenantUserRow | null>(null);
  protected readonly roleOptions = [{ label: 'Tenant user', value: 'TenantUser' }, { label: 'Tenant admin', value: 'TenantAdmin' }];
  protected readonly form = this.fb.group({
    email: ['', [Validators.required, Validators.email]], displayName: ['', Validators.required],
    role: ['TenantUser', Validators.required], password: ['', [Validators.required, Validators.minLength(8)]], isActive: [true]
  });

  ngOnInit() { void this.load(); void firstValueFrom(this.api.roles()).then((r) => this.roles.set(r)).catch(() => undefined); }

  private async load() {
    this.loading.set(true);
    try { this.users.set(await firstValueFrom(this.api.users())); } catch (e) { this.notify.error(e, 'Could not load users'); } finally { this.loading.set(false); }
  }

  protected edit(u: TenantUserRow | null) {
    this.editing.set(u);
    this.form.reset({ email: u?.email ?? '', displayName: u?.displayName ?? '', role: u?.role ?? 'TenantUser', password: u ? 'unchanged-placeholder' : '', isActive: u?.isActive ?? true });
    this.open.set(true);
  }

  protected async save() {
    if (this.form.invalid) return;
    const v = this.form.getRawValue(); const e = this.editing();
    this.saving.set(true);
    try {
      if (e) await firstValueFrom(this.api.updateUser(e.id, { displayName: v.displayName, role: v.role, isActive: v.isActive }));
      else await firstValueFrom(this.api.createUser({ email: v.email, displayName: v.displayName, role: v.role, password: v.password }));
      this.notify.success(e ? 'User updated' : 'User created', v.email); this.open.set(false); await this.load();
    } catch (err) { this.notify.error(err); } finally { this.saving.set(false); }
  }

  protected remove(u: TenantUserRow) {
    this.confirm.confirm({
      header: 'Delete user', message: `Permanently delete ${u.displayName} (${u.email})?`, icon: 'pi pi-trash', acceptButtonStyleClass: 'p-button-danger', acceptLabel: 'Delete',
      accept: async () => { try { await firstValueFrom(this.api.deleteUser(u.id)); this.notify.success('User deleted', u.email); await this.load(); } catch (e) { this.notify.error(e); } }
    });
  }
}
