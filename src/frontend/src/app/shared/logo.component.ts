import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-logo',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a routerLink="/" class="flex items-center gap-2.5 no-underline" style="color: inherit">
      <span class="w-9 h-9 rounded-xl gradient-brand grid place-items-center text-white shadow-md"><i class="pi pi-box"></i></span>
      @if (!compact()) {
        <span class="leading-tight"><span class="block font-bold tracking-tight">Product Hub</span><span class="block text-[11px] muted -mt-0.5">Multi-tenant SaaS</span></span>
      }
    </a>
  `
})
export class LogoComponent {
  readonly compact = input(false);
}
