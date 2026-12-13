import { ChangeDetectionStrategy, Component, input } from '@angular/core';

@Component({
  selector: 'app-page-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex flex-wrap items-center justify-between gap-3 mb-6">
      <div>
        <h1 class="page-title m-0">{{ title() }}</h1>
        @if (subtitle()) { <p class="muted mt-1 mb-0 text-sm">{{ subtitle() }}</p> }
      </div>
      <div class="flex items-center gap-2 flex-wrap"><ng-content /></div>
    </div>
  `
})
export class PageHeaderComponent {
  readonly title = input.required<string>();
  readonly subtitle = input<string>('');
}
