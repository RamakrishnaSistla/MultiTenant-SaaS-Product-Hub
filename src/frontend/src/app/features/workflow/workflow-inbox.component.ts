import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { TextareaModule } from 'primeng/textarea';
import { SelectButtonModule } from 'primeng/selectbutton';
import { WorkflowApi } from '../../core/api';
import { WorkflowInstance } from '../../core/models';
import { NotificationService } from '../../core/notification.service';
import { EmptyStateComponent } from '../../shared/empty-state.component';
import { PageHeaderComponent } from '../../shared/page-header.component';
import { StatusTagComponent } from '../../shared/status-tag.component';

/** Approval inbox: work assigned to the caller's role, plus history of everything they can see. */
@Component({
  selector: 'app-workflow-inbox',
  imports: [FormsModule, DatePipe, TableModule, ButtonModule, DialogModule, TextareaModule, SelectButtonModule, PageHeaderComponent, StatusTagComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header title="Workflow inbox" subtitle="Items waiting for your decision and their history">
      <p-button icon="pi pi-refresh" label="Refresh" severity="secondary" [outlined]="true" (onClick)="load()" [loading]="loading()" />
    </app-page-header>
    <div class="card p-4">
      <p-selectbutton [options]="views" [ngModel]="view()" (ngModelChange)="view.set($event ?? 'inbox'); load()" optionLabel="label" optionValue="value" [allowEmpty]="false" styleClass="mb-4" ariaLabelledBy="View" />
      <p-table [value]="rows()" [loading]="loading()" size="small" styleClass="text-sm" [rowHover]="true">
        <ng-template #header><tr><th>Item</th><th>Workflow</th><th>Stage</th><th>Status</th><th>Started</th><th class="w-28"></th></tr></ng-template>
        <ng-template #body let-i>
          <tr><td class="font-medium">{{ i.title }}</td><td>{{ i.definitionName }}</td><td>{{ i.currentStage }}<div class="text-xs muted">{{ i.assignedRole }}</div></td>
            <td><app-status-tag [value]="i.status" /></td><td>{{ i.createdAt | date: 'medium' }}</td>
            <td class="text-right"><p-button [label]="i.canAct ? 'Decide' : 'Details'" [icon]="i.canAct ? 'pi pi-check-square' : 'pi pi-eye'" size="small" [outlined]="!i.canAct" (onClick)="open(i)" /></td></tr>
        </ng-template>
        <ng-template #emptymessage><tr><td colspan="6"><app-empty-state icon="pi pi-inbox" title="Inbox zero" message="Nothing is waiting for you right now." /></td></tr></ng-template>
      </p-table>
    </div>

    <p-dialog [visible]="!!selected()" (visibleChange)="!$event && selected.set(null)" [modal]="true" [header]="selected()?.title ?? ''" [style]="{ width: '36rem', maxWidth: '95vw' }">
      @if (selected(); as i) {
        <div class="flex items-center gap-2 mb-4"><app-status-tag [value]="i.status" /><span class="text-sm muted">{{ i.definitionName }} · stage {{ i.currentStage }}</span></div>
        @if (i.summary) {
          <dl class="grid grid-cols-2 gap-x-6 gap-y-2 text-sm mb-4 p-3 rounded-xl bg-[var(--p-content-hover-background)]">
            @for (kv of summaryEntries(i); track kv[0]) { <div><dt class="muted text-xs">{{ kv[0] }}</dt><dd class="m-0">{{ kv[1] }}</dd></div> }
          </dl>
        }
        <div class="font-semibold text-sm mb-2">History</div>
        <ol class="list-none p-0 m-0 mb-4">
          @for (h of i.history ?? []; track h.occurredAt) {
            <li class="flex gap-3 pb-3 text-sm"><i class="pi pi-circle-fill text-[8px] mt-2 text-primary"></i>
              <div><b>{{ h.action }}</b> · {{ h.fromStage }} → {{ h.toStage }}<div class="text-xs muted">{{ h.actorName }} · {{ h.occurredAt | date: 'medium' }}</div>
                @if (h.comment) { <div class="mt-1 italic">"{{ h.comment }}"</div> }</div></li>
          }
        </ol>
        @if (i.canAct) {
          <label for="wfc" class="text-sm font-medium">Comment <span class="muted font-normal">(required to reject)</span></label>
          <textarea pTextarea id="wfc" rows="3" class="w-full mt-1" [ngModel]="comment()" (ngModelChange)="comment.set($event)"></textarea>
        }
      }
      <ng-template #footer>
        @if (selected()?.canAct) {
          <p-button label="Reject" icon="pi pi-times" severity="danger" [outlined]="true" [disabled]="!comment().trim()" [loading]="busy()" (onClick)="decide('reject')" />
          <p-button label="Approve" icon="pi pi-check" severity="success" [loading]="busy()" (onClick)="decide('approve')" />
        } @else { <p-button label="Close" severity="secondary" (onClick)="selected.set(null)" /> }
      </ng-template>
    </p-dialog>
  `
})
export class WorkflowInboxComponent implements OnInit {
  private readonly api = inject(WorkflowApi);
  private readonly notify = inject(NotificationService);
  protected readonly views = [{ label: 'My inbox', value: 'inbox' }, { label: 'All items', value: 'all' }];
  protected readonly view = signal('inbox');
  protected readonly rows = signal<WorkflowInstance[]>([]);
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly selected = signal<WorkflowInstance | null>(null);
  protected readonly comment = signal('');

  ngOnInit() { void this.load(); }

  protected summaryEntries(i: WorkflowInstance): [string, string][] {
    return Object.entries(i.summary ?? {}).filter(([, v]) => typeof v === 'string').map(([k, v]) => [k.replace(/([A-Z])/g, ' $1').toLowerCase(), v as string]);
  }

  async load() {
    this.loading.set(true);
    try { this.rows.set(await firstValueFrom(this.view() === 'inbox' ? this.api.inbox() : this.api.instances())); }
    catch (e) { this.notify.error(e, 'Could not load workflow items'); } finally { this.loading.set(false); }
  }

  protected async open(i: WorkflowInstance) {
    this.comment.set('');
    try { this.selected.set(await firstValueFrom(this.api.get(i.id))); } catch (e) { this.notify.error(e); }
  }

  protected async decide(action: 'approve' | 'reject') {
    const i = this.selected(); if (!i) return;
    this.busy.set(true);
    try {
      await firstValueFrom(action === 'approve' ? this.api.approve(i.id, this.comment() || undefined) : this.api.reject(i.id, this.comment()));
      this.notify.success(action === 'approve' ? 'Approved' : 'Rejected', i.title); this.selected.set(null); await this.load();
    } catch (e) { this.notify.error(e); } finally { this.busy.set(false); }
  }
}
