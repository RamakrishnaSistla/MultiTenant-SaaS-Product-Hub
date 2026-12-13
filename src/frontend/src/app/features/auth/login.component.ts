import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { PasswordModule } from 'primeng/password';
import { MessageModule } from 'primeng/message';
import { AuthService } from '../../core/auth.service';
import { errorMessage } from '../../core/notification.service';
import { LogoComponent } from '../../shared/logo.component';

@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule, RouterLink, ButtonModule, InputTextModule, PasswordModule, MessageModule, LogoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="min-h-[calc(100vh-8rem)] grid lg:grid-cols-2">
      <div class="hidden lg:flex gradient-brand text-white p-14 flex-col justify-between">
        <div class="text-white"><app-logo /></div>
        <div>
          <h2 class="text-4xl font-bold tracking-tight m-0">Every tenant,<br />its own world.</h2>
          <p class="opacity-80 mt-4 max-w-md">Sign in to manage products, users and subscriptions for your organization, or to administer the whole platform.</p>
        </div>
        <div class="text-sm opacity-70">Authentication is separate from tenant identification: your token proves who you are, server-side membership decides which tenant you act in.</div>
      </div>

      <div class="flex items-center justify-center p-6">
        <div class="w-full max-w-sm fade-in">
          <h1 class="page-title m-0">Welcome back</h1>
          <p class="muted mt-1 mb-6 text-sm">Sign in to continue</p>

          @if (error()) { <p-message severity="error" styleClass="mb-4" [text]="error()" /> }

          @if (mode() === 'Entra') {
            <p-button label="Sign in with Microsoft" icon="pi pi-microsoft" styleClass="w-full" [loading]="busy()" (onClick)="entra()" />
          } @else {
            <form [formGroup]="form" (ngSubmit)="submit()" class="flex flex-col gap-4" novalidate>
              <div class="flex flex-col gap-1.5">
                <label for="email" class="text-sm font-medium">Email</label>
                <input pInputText id="email" type="email" formControlName="email" autocomplete="username" placeholder="you@company.com" />
                @if (form.controls.email.touched && form.controls.email.invalid) { <small class="text-red-500">Enter a valid email address.</small> }
              </div>
              <div class="flex flex-col gap-1.5">
                <label for="password" class="text-sm font-medium">Password</label>
                <p-password inputId="password" formControlName="password" [feedback]="false" [toggleMask]="true" styleClass="w-full" inputStyleClass="w-full" autocomplete="current-password" />
                @if (form.controls.password.touched && form.controls.password.invalid) { <small class="text-red-500">Password is required.</small> }
              </div>
              <p-button type="submit" label="Sign in" icon="pi pi-sign-in" styleClass="w-full" [loading]="busy()" />
            </form>

            <div class="mt-8 p-4 rounded-xl border border-dashed border-[var(--p-content-border-color)] text-sm">
              <div class="font-semibold mb-1"><i class="pi pi-info-circle mr-1"></i>Local demo</div>
              <div class="muted">Platform admin: <button type="button" class="link" (click)="fillDemo()">use admin@producthub.local</button>. Tenant admins sign in with the email and password chosen at registration.</div>
            </div>
          }
          <p class="text-sm muted mt-6 text-center">New organization? <a routerLink="/register" class="text-primary font-medium">Register</a></p>
        </div>
      </div>
    </div>
  `,
  styles: `.link { background: none; border: 0; padding: 0; color: var(--p-primary-color); cursor: pointer; font: inherit; text-decoration: underline; }`
})
export class LoginComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly fb = inject(FormBuilder).nonNullable;
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly mode = signal<'Dev' | 'Entra'>('Dev');
  protected readonly form = this.fb.group({ email: ['', [Validators.required, Validators.email]], password: ['', Validators.required] });

  async ngOnInit() {
    try { this.mode.set((await this.auth.loadAuthConfig()).mode); } catch { /* backend offline: keep Dev form */ }
  }

  protected fillDemo() { this.form.setValue({ email: 'admin@producthub.local', password: 'Admin#12345' }); }

  protected async submit() {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    await this.run(() => this.auth.login(this.form.value.email!, this.form.value.password!));
  }

  protected entra() { return this.run(() => this.auth.loginWithEntra()); }

  private async run(fn: () => Promise<void>) {
    this.busy.set(true); this.error.set('');
    try {
      await fn();
      const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
      await this.router.navigateByUrl(returnUrl && returnUrl.startsWith('/') ? returnUrl : this.auth.homeRoute());
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }
}
