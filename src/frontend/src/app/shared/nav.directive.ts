import { Directive, HostListener, inject, input } from '@angular/core';
import { Router } from '@angular/router';

/** Navigates on click. Used on <p-button>, where routerLink does not receive the inner button's click. */
@Directive({ selector: '[appNav]' })
export class NavDirective {
  private readonly router = inject(Router);
  readonly appNav = input.required<string | unknown[]>();
  readonly navQuery = input<Record<string, unknown> | undefined>(undefined);

  @HostListener('click')
  go() {
    const cmds = Array.isArray(this.appNav()) ? (this.appNav() as unknown[]) : [this.appNav() as string];
    void this.router.navigate(cmds, { queryParams: this.navQuery() });
  }
}
