import { NavDirective } from '../../shared/nav.directive';
import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { DatePipe } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { TenantApi } from '../../core/api';
import { RegistrationStatus } from '../../core/models';
import { errorMessage } from '../../core/notification.service';
import { StatusTagComponent } from '../../shared/status-tag.component';

@Component({
  selector: 'app-registration-status',
  imports: [NavDirective, FormsModule, DatePipe, ButtonModule, InputTextModule, MessageModule, StatusTagComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="max-w-2xl mx-auto px-4 py-10">
      <h1 class="page-title m-0">Registration status</h1>
      <p class="muted mt-1 mb-6 text-sm">Enter the registration reference you received when you registered.</p>

      <div class="flex gap-2 mb-6">
        <input pInputText class="flex-1" placeholder="Registration reference" aria-label="Registration reference" [ngModel]="refId()" (ngModelChange)="refId.set($event)" (keyup.enter)="load()" />
        <p-button label="Check" icon="pi pi-search" [loading]="busy()" (onClick)="load()" />
      </div>

      @if (error()) { <p-message severity="error" [text]="error()" /> }

      @if (status(); as s) {
        <div class="card p-6 fade-in">
          <div class="flex items-start justify-between gap-3 flex-wrap">
            <div><div class="text-lg font-semibold">{{ s.organizationName }}</div><div class="text-sm muted">Plan: {{ s.planCode }} · Submitted {{ s.submittedAt | date: 'medium' }}</div></div>
            <app-status-tag [value]="s.status" />
          </div>

          <ol class="list-none p-0 mt-6 mb-0">
            @for (st of s.steps; track st.name; let last = $last) {
              <li class="flex gap-4">
                <div class="flex flex-col items-center">
                  <span class="w-7 h-7 rounded-full grid place-items-center text-xs" [class]="st.done ? 'bg-green-500 text-white' : 'bg-[var(--p-content-border-color)] muted'"><i [class]="st.done ? 'pi pi-check' : 'pi pi-clock'"></i></span>
                  @if (!last) { <span class="w-px flex-1 min-h-6" [class]="st.done ? 'bg-green-500' : 'bg-[var(--p-content-border-color)]'"></span> }
                </div>
                <div class="pb-5 text-sm" [class.muted]="!st.done" [class.font-medium]="st.done">{{ st.name }}</div>
              </li>
            }
          </ol>

          @if (s.status === 'Rejected') {
            <p-message severity="error" styleClass="mt-2" [text]="'Rejected: ' + s.rejectionReason" />
            <div class="mt-4"><p-button label="Register again" appNav="/register" severity="secondary" [outlined]="true" /></div>
          }
          @if (s.status === 'Completed') {
            <p-message severity="success" styleClass="mt-2" [text]="'Your tenant ' + s.tenantCode + ' is active. Sign in with your administrator email.'" />
            <div class="mt-4"><p-button label="Sign in" icon="pi pi-sign-in" appNav="/login" /></div>
          }
          @if (s.status === 'PendingEmailVerification') { <p-message severity="info" styleClass="mt-2" text="Check your inbox for the verification link." /> }
        </div>
      }
    </div>
  `
})
export class RegistrationStatusComponent implements OnInit, OnDestroy {
  private readonly api = inject(TenantApi);
  private readonly route = inject(ActivatedRoute);
  protected readonly refId = signal('');
  protected readonly status = signal<RegistrationStatus | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  private timer?: ReturnType<typeof setInterval>;

  ngOnInit() {
    const id = this.route.snapshot.queryParamMap.get('id') ?? localStorage.getItem('ph.lastRegistration') ?? '';
    this.refId.set(id);
    if (id) void this.load();
    this.timer = setInterval(() => { const s = this.status(); if (s && !['Completed', 'Rejected'].includes(s.status)) void this.load(true); }, 5000);
  }

  ngOnDestroy() { clearInterval(this.timer); }

  protected async load(silent = false) {
    if (!this.refId().trim()) return;
    if (!silent) { this.busy.set(true); this.error.set(''); }
    try { this.status.set(await firstValueFrom(this.api.status(this.refId().trim()))); }
    catch (e) { if (!silent) { this.status.set(null); this.error.set(errorMessage(e)); } }
    finally { this.busy.set(false); }
  }
}


