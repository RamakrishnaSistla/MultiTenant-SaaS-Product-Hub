import { NavDirective } from '../shared/nav.directive';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { ThemeService } from '../core/theme.service';
import { AuthService } from '../core/auth.service';
import { LogoComponent } from '../shared/logo.component';

/** Layout for anonymous pages: landing, login, registration. */
@Component({
  selector: 'app-public-layout',
  imports: [NavDirective, RouterOutlet, RouterLink, ButtonModule, LogoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="min-h-screen flex flex-col">
      <header class="h-16 px-4 md:px-8 flex items-center justify-between border-b border-[var(--p-content-border-color)] bg-[var(--p-content-background)]">
        <app-logo />
        <nav class="flex items-center gap-1 sm:gap-2">
          <a routerLink="/" fragment="plans" class="hidden sm:inline px-3 py-2 text-sm no-underline muted">Plans</a>
          <a routerLink="/register/status" class="hidden sm:inline px-3 py-2 text-sm no-underline muted">Track registration</a>
          <p-button [icon]="theme.dark() ? 'pi pi-sun' : 'pi pi-moon'" [text]="true" [rounded]="true" severity="secondary" (onClick)="theme.toggle()" ariaLabel="Toggle theme" />
          @if (auth.isAuthenticated()) {
            <p-button label="Open app" icon="pi pi-arrow-right" iconPos="right" [appNav]="auth.homeRoute()" size="small" />
          } @else {
            <p-button label="Sign in" severity="secondary" [outlined]="true" appNav="/login" size="small" />
            <p-button label="Get started" appNav="/register" size="small" />
          }
        </nav>
      </header>
      <main class="flex-1"><router-outlet /></main>
      <footer class="py-6 text-center text-xs muted">Learning prototype — MultiTenant SaaS Product Hub. No real payments are processed.</footer>
    </div>
  `
})
export class PublicLayoutComponent {
  protected readonly theme = inject(ThemeService);
  protected readonly auth = inject(AuthService);
}

