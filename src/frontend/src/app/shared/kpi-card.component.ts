import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { SkeletonModule } from 'primeng/skeleton';

/** KPI tile for dashboards. */
@Component({
  selector: 'app-kpi-card',
  imports: [SkeletonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="card p-5 flex items-start justify-between gap-4 fade-in h-full">
      <div class="min-w-0">
        <div class="text-sm muted font-medium">{{ label() }}</div>
        @if (loading()) {
          <p-skeleton width="5rem" height="2rem" styleClass="mt-2" />
        } @else {
          <div class="text-3xl font-bold mt-1 tracking-tight">{{ value() }}</div>
        }
        @if (hint()) { <div class="text-xs muted mt-1">{{ hint() }}</div> }
      </div>
      <div class="w-11 h-11 rounded-xl grid place-items-center shrink-0" [style.background]="tint() + '22'" [style.color]="tint()">
        <i [class]="icon() + ' text-xl'"></i>
      </div>
    </div>
  `
})
export class KpiCardComponent {
  readonly label = input.required<string>();
  readonly value = input<string | number>('');
  readonly icon = input('pi pi-chart-bar');
  readonly tint = input('#6366f1');
  readonly hint = input<string>('');
  readonly loading = input(false);
}
