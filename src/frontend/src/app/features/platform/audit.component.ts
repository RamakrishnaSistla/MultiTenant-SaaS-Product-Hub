import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TenantApi } from '../../core/api';
import { AuditViewComponent } from '../../shared/audit-view.component';
import { PageHeaderComponent } from '../../shared/page-header.component';

@Component({
  selector: 'app-platform-audit',
  imports: [AuditViewComponent, PageHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<app-page-header title="Platform audit history" subtitle="Registrations, tenant lifecycle and plan changes across all tenants" /><app-audit-view [source]="source" />`
})
export class PlatformAuditComponent {
  private readonly api = inject(TenantApi);
  protected readonly source = (page: number) => this.api.platformAudit(page);
}

@Component({
  selector: 'app-tenant-audit',
  imports: [AuditViewComponent, PageHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<app-page-header title="Audit history" subtitle="Changes made in your tenant" /><app-audit-view [source]="source" />`
})
export class TenantAuditComponent {
  private readonly api = inject(TenantApi);
  protected readonly source = (page: number) => this.api.tenantAudit(page);
}
