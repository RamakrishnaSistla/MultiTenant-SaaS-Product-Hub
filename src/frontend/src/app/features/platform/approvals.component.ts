import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { TextareaModule } from 'primeng/textarea';
import { SelectButtonModule } from 'primeng/selectbutton';
import { TooltipModule } from 'primeng/tooltip';
import { TenantApi, WorkflowApi } from '../../core/api';
import { RegistrationRow, WorkflowInstance } from '../../core/models';
import { NotificationService } from '../../core/notification.service';
import { PageHeaderComponent } from '../../shared/page-header.component';
import { StatusTagComponent } from '../../shared/status-tag.component';

/** Tenant approval dashboard: registrations and their workflow instances. Decisions go through the workflow service. */
@Component({
  selector: 'app-approvals',
  imports: [FormsModule, DatePipe, TableModule, ButtonModule, DialogModule, TextareaModule, SelectButtonModule, TooltipModule, PageHeaderComponent, StatusTagComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header title="Tenant approvals" subtitle="Review registrations. Approval triggers automatic tenant provisioning.">
      <p-button icon="pi pi-refresh" severity="secondary" [outlined]="true" label="Refresh" (onClick)="load()" [loading]="loading()" />
    </app-page-header>

    <div class="card p-4">
      <p-selectbutton [options]="filters" [ngModel]="filter()" (ngModelChange)="filter.set($event ?? 'UnderReview')" optionLabel="label" optionValue="value" [allowEmpty]="false" ariaLabelledBy="Status filter" styleClass="mb-4" />
      <p-table [value]="rows()" [loading]="loading()" [paginator]="rows().length > 10" [rows]="10" dataKey="id" size="small" [rowHover]="true" styleClass="text-sm">
        <ng-template #header><tr><th>Organization</th><th>Administrator</th><th>Country</th><th>Plan</th><th>Submitted</th><th>Status</th><th class="w-32"></th></tr></ng-template>
        <ng-template #body let-r>
          <tr>
            <td><div class="font-medium">{{ r.organizationName }}</div><div class="text-xs muted">{{ r.organizationType }} · {{ r.businessEmail }}</div></td>
            <td><div>{{ r.adminName }}</div><div class="text-xs muted">{{ r.adminEmail }}</div></td>
            <td>{{ r.country }}</td>
            <td><app-status-tag [value]="r.planCode" /></td>
            <td>{{ r.submittedAt | date: 'medium' }}</td>
            <td><app-status-tag [value]="r.status === 'Approved' ? 'Provisioning' : r.status" />@if (r.rejectionReason) { <div class="text-xs muted mt-1 max-w-48 truncate" [pTooltip]="r.rejectionReason">{{ r.rejectionReason }}</div> }</td>
            <td class="text-right">
              @if (r.status === 'UnderReview') { <p-button label="Review" icon="pi pi-eye" size="small" (onClick)="open(r)" /> }
              @else if (r.status === 'Completed') { <span class="text-xs muted">{{ r.tenantCode }}</span> }
            </td>
          </tr>
        </ng-template>
        <ng-template #emptymessage><tr><td colspan="7" class="text-center py-10 muted">Nothing to show for this filter.</td></tr></ng-template>
      </p-table>
    </div>

    <p-dialog [visible]="!!selected()" (visibleChange)="!$event && close()" [modal]="true" [draggable]="false" [style]="{ width: '34rem', maxWidth: '95vw' }" header="Review registration">
      @if (selected(); as r) {
        <div class="grid grid-cols-2 gap-x-6 gap-y-3 text-sm mb-4">
          <div class="col-span-2"><div class="muted text-xs">Organization</div><div class="font-semibold text-base">{{ r.organizationName }}</div></div>
          <div><div class="muted text-xs">Type</div>{{ r.organizationType }}</div><div><div class="muted text-xs">Country</div>{{ r.country }}</div>
          <div><div class="muted text-xs">Business email</div>{{ r.businessEmail }}</div><div><div class="muted text-xs">Requested plan</div><app-status-tag [value]="r.planCode" /></div>
          <div><div class="muted text-xs">Administrator</div>{{ r.adminName }}</div><div><div class="muted text-xs">Admin email</div>{{ r.adminEmail }}</div>
        </div>
        @if (!instance()) { <div class="text-sm text-amber-600 mb-3"><i class="pi pi-exclamation-triangle mr-1"></i>The workflow item has not been created yet. Try again in a moment.</div> }
        <label for="comment" class="text-sm font-medium">Comment <span class="muted font-normal">(required to reject)</span></label>
        <textarea pTextarea id="comment" rows="3" class="w-full mt-1" [ngModel]="comment()" (ngModelChange)="comment.set($event)" placeholder="Reason or notes for the audit trail"></textarea>
        @if (error()) { <div class="text-red-500 text-sm mt-2">{{ error() }}</div> }
      }
      <ng-template #footer>
        <p-button label="Reject" icon="pi pi-times" severity="danger" [outlined]="true" [loading]="busy()" [disabled]="!instance() || !comment().trim()" (onClick)="decide('reject')" />
        <p-button label="Approve and provision" icon="pi pi-check" severity="success" [loading]="busy()" [disabled]="!instance()" (onClick)="decide('approve')" />
      </ng-template>
    </p-dialog>
  `
})
export class ApprovalsComponent implements OnInit, OnDestroy {
  private readonly tenantApi = inject(TenantApi);
  private readonly workflow = inject(WorkflowApi);
  private readonly notify = inject(NotificationService);

  protected readonly filters = [{ label: 'Under review', value: 'UnderReview' }, { label: 'Approved', value: 'Approved' }, { label: 'Rejected', value: 'Rejected' }, { label: 'All', value: '' }];
  protected readonly filter = signal('UnderReview');
  protected readonly all = signal<RegistrationRow[]>([]);
  protected readonly instances = signal<WorkflowInstance[]>([]);
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly selected = signal<RegistrationRow | null>(null);
  protected readonly comment = signal('');
  // 'Approved' covers both provisioning in progress (Approved) and finished (Completed) registrations.
  protected readonly rows = computed(() => {
    const f = this.filter();
    if (!f) return this.all();
    return this.all().filter((r) => (f === 'Approved' ? r.status === 'Approved' || r.status === 'Completed' : r.status === f));
  });
  private poll?: ReturnType<typeof setTimeout>;
  private readonly awaiting = new Set<string>();
  protected readonly instance = computed(() => this.instances().find((i) => i.subjectId === this.selected()?.id && i.status === 'InProgress') ?? null);

  ngOnInit() { void this.load(); }
  ngOnDestroy() { clearTimeout(this.poll); }

  async load() {
    this.loading.set(true);
    try {
      this.all.set(await firstValueFrom(this.tenantApi.registrations()));
      this.instances.set(await firstValueFrom(this.workflow.instances()));
    } catch (e) { this.notify.error(e, 'Could not load registrations'); }
    finally { this.loading.set(false); }
    // Decisions are applied asynchronously (workflow -> event -> tenant service -> provisioning), so keep refreshing
    // until every decided registration reaches a final state, and while any tenant is still being provisioned.
    const final = new Set(['Completed', 'Rejected']);
    for (const r of this.all()) if (final.has(r.status)) this.awaiting.delete(r.id);
    clearTimeout(this.poll);
    if (this.awaiting.size || this.all().some((r) => r.status === 'Approved')) this.poll = setTimeout(() => void this.load(), 1500);
  }

  protected open(r: RegistrationRow) { this.comment.set(''); this.error.set(''); this.selected.set(r); }
  protected close() { this.selected.set(null); }

  protected async decide(action: 'approve' | 'reject') {
    const inst = this.instance();
    if (!inst) return;
    this.busy.set(true); this.error.set('');
    try {
      if (action === 'approve') await firstValueFrom(this.workflow.approve(inst.id, this.comment() || undefined));
      else await firstValueFrom(this.workflow.reject(inst.id, this.comment()));
      this.notify.success(action === 'approve' ? 'Registration approved' : 'Registration rejected', this.selected()?.organizationName);
      const decided = this.selected();
      if (decided) this.awaiting.add(decided.id);
      this.close();
      await this.load(); // keeps polling until provisioning completes
    } catch (e) { this.notify.error(e); this.error.set(''); }
    finally { this.busy.set(false); }
  }
}


