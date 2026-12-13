import { ChangeDetectionStrategy, Component, input } from '@angular/core';

@Component({
  selector: 'app-empty-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="py-12 text-center">
      <div class="mx-auto w-14 h-14 rounded-2xl grid place-items-center bg-primary-50 dark:bg-primary-950 text-primary mb-3"><i [class]="icon() + ' text-2xl'"></i></div>
      <div class="font-semibold">{{ title() }}</div>
      <div class="muted text-sm mt-1">{{ message() }}</div>
      <div class="mt-4"><ng-content /></div>
    </div>
  `
})
export class EmptyStateComponent {
  readonly icon = input('pi pi-inbox');
  readonly title = input('Nothing here yet');
  readonly message = input('');
}
