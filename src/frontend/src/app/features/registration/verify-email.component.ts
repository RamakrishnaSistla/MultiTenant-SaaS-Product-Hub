import { NavDirective } from '../../shared/nav.directive';
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { ProgressSpinnerModule } from 'primeng/progressspinner';
import { TenantApi } from '../../core/api';
import { errorMessage } from '../../core/notification.service';

@Component({
  selector: 'app-verify-email',
  imports: [NavDirective, ButtonModule, ProgressSpinnerModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="max-w-lg mx-auto px-4 py-16">
      <div class="card p-8 text-center fade-in">
        @switch (state()) {
          @case ('working') { <p-progress-spinner styleClass="w-12 h-12" strokeWidth="4" /><p class="muted mt-4">Verifying your email…</p> }
          @case ('ok') {
            <div class="mx-auto w-16 h-16 rounded-2xl grid place-items-center bg-green-50 dark:bg-green-950 text-green-500 mb-4"><i class="pi pi-check-circle text-3xl"></i></div>
            <h1 class="page-title m-0">Email verified</h1>
            <p class="muted mt-2">Your registration is now waiting for platform review. You can follow its progress at any time.</p>
            <p-button label="Track registration" icon="pi pi-search" appNav="/register/status" [navQuery]="{ id: registrationId }" />
          }
          @case ('error') {
            <div class="mx-auto w-16 h-16 rounded-2xl grid place-items-center bg-red-50 dark:bg-red-950 text-red-500 mb-4"><i class="pi pi-times-circle text-3xl"></i></div>
            <h1 class="page-title m-0">Verification failed</h1>
            <p class="muted mt-2">{{ message() }}</p>
            <p-button label="Back to registration" severity="secondary" [outlined]="true" appNav="/register" />
          }
        }
      </div>
    </div>
  `
})
export class VerifyEmailComponent implements OnInit {
  private readonly api = inject(TenantApi);
  private readonly route = inject(ActivatedRoute);
  protected readonly state = signal<'working' | 'ok' | 'error'>('working');
  protected readonly message = signal('');
  protected registrationId = '';

  async ngOnInit() {
    const q = this.route.snapshot.queryParamMap;
    this.registrationId = q.get('registrationId') ?? '';
    const token = q.get('token');
    if (!this.registrationId || !token) { this.message.set('This verification link is incomplete.'); this.state.set('error'); return; }
    try {
      await firstValueFrom(this.api.verify(this.registrationId, token));
      localStorage.setItem('ph.lastRegistration', this.registrationId);
      this.state.set('ok');
    } catch (e) {
      this.message.set(errorMessage(e)); this.state.set('error');
    }
  }
}


