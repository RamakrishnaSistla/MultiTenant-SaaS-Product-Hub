import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TagModule } from 'primeng/tag';

type Severity = 'success' | 'info' | 'warn' | 'danger' | 'secondary' | 'contrast';

const MAP: Record<string, { severity: Severity; label?: string; icon?: string }> = {
  Active: { severity: 'success', icon: 'pi pi-check-circle' },
  Approved: { severity: 'success', icon: 'pi pi-check' },
  Completed: { severity: 'success', icon: 'pi pi-check-circle', label: 'Active' },
  Draft: { severity: 'secondary', icon: 'pi pi-pencil' },
  Archived: { severity: 'contrast', icon: 'pi pi-inbox' },
  Suspended: { severity: 'danger', icon: 'pi pi-ban' },
  Rejected: { severity: 'danger', icon: 'pi pi-times-circle' },
  Provisioning: { severity: 'info', icon: 'pi pi-spin pi-cog' },
  UnderReview: { severity: 'warn', icon: 'pi pi-clock', label: 'Under review' },
  InProgress: { severity: 'warn', icon: 'pi pi-clock', label: 'In progress' },
  PendingEmailVerification: { severity: 'info', icon: 'pi pi-envelope', label: 'Awaiting email verification' },
  free: { severity: 'secondary' },
  basic: { severity: 'info' },
  premium: { severity: 'success' },
  PlatformAdmin: { severity: 'danger', label: 'Platform admin' },
  TenantAdmin: { severity: 'info', label: 'Tenant admin' },
  TenantUser: { severity: 'secondary', label: 'User' }
};

/** Consistent status indicator used across every grid and detail page. */
@Component({
  selector: 'app-status-tag',
  imports: [TagModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p-tag [value]="label()" [severity]="meta().severity" [icon]="meta().icon" [rounded]="true" />`
})
export class StatusTagComponent {
  readonly value = input.required<string | null | undefined>();
  protected meta = () => MAP[this.value() ?? ''] ?? { severity: 'secondary' as Severity };
  protected label = () => this.meta().label ?? this.value() ?? '';
}


