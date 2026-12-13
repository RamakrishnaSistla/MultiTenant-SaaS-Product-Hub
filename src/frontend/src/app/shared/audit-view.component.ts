import { ChangeDetectionStrategy, Component, OnInit, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Observable, firstValueFrom } from 'rxjs';
import { TableModule } from 'primeng/table';
import { AuditEntry, Paged } from '../core/models';

/** Server-paged audit grid, shared by the platform and tenant audit pages. */
@Component({
  selector: 'app-audit-view',
  imports: [TableModule, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="card p-4">
      <p-table [value]="rows()" [lazy]="true" (onLazyLoad)="load($event.first ?? 0)" [paginator]="true" [rows]="50" [totalRecords]="total()" [loading]="loading()" size="small" styleClass="text-sm" [rowsPerPageOptions]="[50]">
        <ng-template #header><tr><th>When</th><th>Action</th><th>Entity</th><th>Actor</th><th>Details</th></tr></ng-template>
        <ng-template #body let-a>
          <tr><td class="whitespace-nowrap">{{ a.createdAt | date: 'medium' }}</td>
            <td><span class="font-mono text-xs px-2 py-0.5 rounded-md bg-[var(--p-content-hover-background)]">{{ a.action }}</span></td>
            <td>{{ a.entityType }}</td><td>{{ a.actor }}</td><td class="max-w-md truncate muted" [title]="a.details ?? ''">{{ a.details }}</td></tr>
        </ng-template>
        <ng-template #emptymessage><tr><td colspan="5" class="text-center py-10 muted">No audit entries yet.</td></tr></ng-template>
      </p-table>
    </div>
  `
})
export class AuditViewComponent implements OnInit {
  readonly source = input.required<(page: number) => Observable<Paged<AuditEntry>>>();
  protected readonly rows = signal<AuditEntry[]>([]);
  protected readonly total = signal(0);
  protected readonly loading = signal(false);
  ngOnInit() { /* first page is requested by the lazy table */ }
  async load(first: number) {
    this.loading.set(true);
    try {
      const r = await firstValueFrom(this.source()(Math.floor(first / 50) + 1));
      this.rows.set(r.items); this.total.set(r.total);
    } finally { this.loading.set(false); }
  }
}
