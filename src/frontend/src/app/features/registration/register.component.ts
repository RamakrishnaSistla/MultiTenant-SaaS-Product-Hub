import { NavDirective } from '../../shared/nav.directive';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { AbstractControl, FormBuilder, FormsModule, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { CurrencyPipe } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { PasswordModule } from 'primeng/password';
import { CheckboxModule } from 'primeng/checkbox';
import { MessageModule } from 'primeng/message';
import { TenantApi } from '../../core/api';
import { Plan } from '../../core/models';
import { errorMessage } from '../../core/notification.service';

const passwordMatch = (c: AbstractControl): ValidationErrors | null => (c.get('password')?.value === c.get('confirm')?.value ? null : { mismatch: true });
const strongPassword = (c: AbstractControl): ValidationErrors | null => {
  const v = (c.value as string) ?? '';
  return v.length >= 8 && /[A-Z]/.test(v) && /[a-z]/.test(v) && /\d/.test(v) ? null : { weak: true };
};

@Component({
  selector: 'app-register',
  imports: [NavDirective, ReactiveFormsModule, FormsModule, ButtonModule, InputTextModule, SelectModule, PasswordModule, CheckboxModule, MessageModule, CurrencyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="max-w-3xl mx-auto px-4 py-10">
      @if (!submitted()) {
        <h1 class="page-title m-0">Register your organization</h1>
        <p class="muted mt-1 mb-8 text-sm">Four quick steps. A platform administrator reviews every registration.</p>

        <!-- step indicator -->
        <ol class="flex items-center mb-8 list-none p-0 m-0" aria-label="Registration progress">
          @for (s of steps; track s; let i = $index) {
            <li class="flex items-center" [class.flex-1]="i < steps.length - 1">
              <span class="w-8 h-8 rounded-full grid place-items-center text-sm font-semibold shrink-0 transition-colors"
                    [class]="i < step() ? 'bg-green-500 text-white' : i === step() ? 'bg-primary text-primary-contrast' : 'bg-[var(--p-content-border-color)] muted'">
                @if (i < step()) { <i class="pi pi-check text-xs"></i> } @else { {{ i + 1 }} }
              </span>
              <span class="ml-2 text-sm hidden sm:inline" [class.font-semibold]="i === step()">{{ s }}</span>
              @if (i < steps.length - 1) { <span class="flex-1 h-px mx-3 bg-[var(--p-content-border-color)]"></span> }
            </li>
          }
        </ol>

        <div class="card p-6 md:p-8 fade-in">
          @if (error()) { <p-message severity="error" styleClass="mb-4" [text]="error()" /> }

          @switch (step()) {
            @case (0) {
              <form [formGroup]="org" class="grid sm:grid-cols-2 gap-4">
                <div class="sm:col-span-2 flex flex-col gap-1.5"><label for="orgName" class="text-sm font-medium">Organization name</label>
                  <input pInputText id="orgName" formControlName="organizationName" />@if (bad(org, 'organizationName')) { <small class="text-red-500">Required.</small> }</div>
                <div class="flex flex-col gap-1.5"><label class="text-sm font-medium" for="orgType">Organization type</label>
                  <p-select inputId="orgType" formControlName="organizationType" [options]="orgTypes" styleClass="w-full" /></div>
                <div class="flex flex-col gap-1.5"><label class="text-sm font-medium" for="phone">Phone</label>
                  <input pInputText id="phone" formControlName="phone" />@if (bad(org, 'phone')) { <small class="text-red-500">Required.</small> }</div>
                <div class="sm:col-span-2 flex flex-col gap-1.5"><label class="text-sm font-medium" for="bizEmail">Business email</label>
                  <input pInputText id="bizEmail" type="email" formControlName="businessEmail" />@if (bad(org, 'businessEmail')) { <small class="text-red-500">Enter a valid email.</small> }</div>
              </form>
            }
            @case (1) {
              <form [formGroup]="address" class="grid sm:grid-cols-2 gap-4">
                <div class="flex flex-col gap-1.5"><label class="text-sm font-medium" for="country">Country</label>
                  <p-select inputId="country" formControlName="country" [options]="countries" [filter]="true" styleClass="w-full" placeholder="Select a country" />
                  @if (bad(address, 'country')) { <small class="text-red-500">Required.</small> }</div>
                <div class="flex flex-col gap-1.5"><label class="text-sm font-medium" for="city">City</label>
                  <input pInputText id="city" formControlName="city" />@if (bad(address, 'city')) { <small class="text-red-500">Required.</small> }</div>
                <div class="sm:col-span-2 flex flex-col gap-1.5"><label class="text-sm font-medium" for="addr">Address</label>
                  <input pInputText id="addr" formControlName="addressLine" />@if (bad(address, 'addressLine')) { <small class="text-red-500">Required.</small> }</div>
                <div class="flex flex-col gap-1.5"><label class="text-sm font-medium" for="zip">Postal code</label>
                  <input pInputText id="zip" formControlName="postalCode" />@if (bad(address, 'postalCode')) { <small class="text-red-500">Required.</small> }</div>
              </form>
            }
            @case (2) {
              <form [formGroup]="admin" class="grid sm:grid-cols-2 gap-4">
                <div class="flex flex-col gap-1.5"><label class="text-sm font-medium" for="fn">First name</label>
                  <input pInputText id="fn" formControlName="adminFirstName" />@if (bad(admin, 'adminFirstName')) { <small class="text-red-500">Required.</small> }</div>
                <div class="flex flex-col gap-1.5"><label class="text-sm font-medium" for="ln">Last name</label>
                  <input pInputText id="ln" formControlName="adminLastName" />@if (bad(admin, 'adminLastName')) { <small class="text-red-500">Required.</small> }</div>
                <div class="sm:col-span-2 flex flex-col gap-1.5"><label class="text-sm font-medium" for="ae">Administrator email (used to sign in)</label>
                  <input pInputText id="ae" type="email" formControlName="adminEmail" autocomplete="username" />@if (bad(admin, 'adminEmail')) { <small class="text-red-500">Enter a valid email.</small> }</div>
                <div class="flex flex-col gap-1.5"><label class="text-sm font-medium" for="pw">Password</label>
                  <p-password inputId="pw" formControlName="password" [toggleMask]="true" styleClass="w-full" inputStyleClass="w-full" autocomplete="new-password" />
                  @if (bad(admin, 'password')) { <small class="text-red-500">Min 8 chars with upper, lower case and a digit.</small> }</div>
                <div class="flex flex-col gap-1.5"><label class="text-sm font-medium" for="pw2">Confirm password</label>
                  <p-password inputId="pw2" formControlName="confirm" [feedback]="false" [toggleMask]="true" styleClass="w-full" inputStyleClass="w-full" autocomplete="new-password" />
                  @if (admin.touched && admin.hasError('mismatch')) { <small class="text-red-500">Passwords do not match.</small> }</div>
              </form>
            }
            @case (3) {
              <div class="grid sm:grid-cols-3 gap-3 mb-6" role="radiogroup" aria-label="Subscription plan">
                @for (p of plans(); track p.code) {
                  <button type="button" role="radio" [attr.aria-checked]="plan() === p.code" (click)="plan.set(p.code)"
                          class="text-left p-4 rounded-xl border-2 cursor-pointer bg-transparent transition-colors"
                          [class]="plan() === p.code ? 'border-primary bg-primary-50/50 dark:bg-primary-950/40' : 'border-[var(--p-content-border-color)]'">
                    <div class="font-semibold">{{ p.name }}</div>
                    <div class="text-2xl font-bold">{{ p.monthlyPrice | currency: 'USD' : 'symbol' : '1.0-0' }}<span class="text-xs muted font-normal"> /mo</span></div>
                    <div class="text-xs muted mt-1">{{ p.maxUsers }} users · {{ p.maxProducts }} products</div>
                  </button>
                }
              </div>
              <div class="rounded-xl p-4 bg-[var(--p-content-hover-background)] text-sm mb-4">
                <div class="font-semibold mb-2">Review</div>
                <div class="grid sm:grid-cols-2 gap-x-6 gap-y-1">
                  <div><span class="muted">Organization:</span> {{ org.value.organizationName }}</div>
                  <div><span class="muted">Type:</span> {{ org.value.organizationType }}</div>
                  <div><span class="muted">Location:</span> {{ address.value.city }}, {{ address.value.country }}</div>
                  <div><span class="muted">Administrator:</span> {{ admin.value.adminFirstName }} {{ admin.value.adminLastName }}</div>
                </div>
              </div>
              <div class="flex items-start gap-2">
                <p-checkbox inputId="terms" [binary]="true" [ngModel]="terms()" (ngModelChange)="terms.set($event)" />
                <label for="terms" class="text-sm">I accept the terms and conditions and understand this is a learning prototype.</label>
              </div>
            }
          }

          <div class="flex justify-between mt-8">
            <p-button label="Back" icon="pi pi-arrow-left" severity="secondary" [text]="true" [disabled]="step() === 0" (onClick)="back()" />
            @if (step() < 3) {
              <p-button label="Continue" icon="pi pi-arrow-right" iconPos="right" (onClick)="next()" />
            } @else {
              <p-button label="Submit registration" icon="pi pi-send" [loading]="busy()" [disabled]="!terms()" (onClick)="submit()" />
            }
          </div>
        </div>
      } @else {
        <div class="card p-8 text-center fade-in">
          <div class="mx-auto w-16 h-16 rounded-2xl grid place-items-center bg-green-50 dark:bg-green-950 text-green-500 mb-4"><i class="pi pi-envelope text-3xl"></i></div>
          <h1 class="page-title m-0">Check your email</h1>
          <p class="muted mt-2">We sent a verification link to <b>{{ admin.value.adminEmail }}</b>. After you verify, the platform team reviews your registration.</p>
          <p class="text-sm muted">Your registration reference: <code class="select-all">{{ registrationId() }}</code></p>
          <div class="flex flex-wrap justify-center gap-3 mt-6">
            @if (devToken()) {
              <p-button label="Verify now (development shortcut)" icon="pi pi-bolt" severity="warn" [outlined]="true" (onClick)="goVerify()" />
            }
            <p-button label="Track registration" icon="pi pi-search" appNav="/register/status" [navQuery]="{ id: registrationId() }" />
          </div>
        </div>
      }
    </div>
  `
})
export class RegisterComponent implements OnInit {
  private readonly api = inject(TenantApi);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly fb = inject(FormBuilder).nonNullable;

  protected readonly steps = ['Organization', 'Address', 'Administrator', 'Plan & terms'];
  protected readonly orgTypes = ['Company', 'Startup', 'NonProfit', 'Education', 'Government', 'Other'];
  protected readonly countries = ['United States', 'Canada', 'United Kingdom', 'Germany', 'France', 'India', 'Australia', 'Singapore', 'Japan', 'Brazil', 'Other'];

  protected readonly step = signal(0);
  protected readonly plans = signal<Plan[]>([]);
  protected readonly plan = signal('free');
  protected readonly terms = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly submitted = signal(false);
  protected readonly registrationId = signal('');
  protected readonly devToken = signal<string | null>(null);
  protected readonly planName = computed(() => this.plans().find((p) => p.code === this.plan())?.name ?? '');

  protected readonly org = this.fb.group({
    organizationName: ['', [Validators.required, Validators.maxLength(200)]],
    organizationType: ['Company', Validators.required],
    businessEmail: ['', [Validators.required, Validators.email]],
    phone: ['', Validators.required]
  });
  protected readonly address = this.fb.group({
    country: ['', Validators.required], addressLine: ['', Validators.required], city: ['', Validators.required], postalCode: ['', Validators.required]
  });
  protected readonly admin = this.fb.group(
    {
      adminFirstName: ['', Validators.required], adminLastName: ['', Validators.required], adminEmail: ['', [Validators.required, Validators.email]],
      password: ['', [Validators.required, strongPassword]], confirm: ['', Validators.required]
    },
    { validators: passwordMatch }
  );

  async ngOnInit() {
    const wanted = this.route.snapshot.queryParamMap.get('plan');
    if (wanted) this.plan.set(wanted);
    try { this.plans.set(await firstValueFrom(this.api.plans())); } catch { /* offline */ }
  }

  protected bad(g: { controls: Record<string, AbstractControl> }, name: string) {
    const c = g.controls[name];
    return c.touched && c.invalid;
  }

  private group() { return [this.org, this.address, this.admin][this.step()]; }

  protected next() {
    const g = this.group();
    g.markAllAsTouched();
    if (g.valid) { this.error.set(''); this.step.update((s) => s + 1); }
  }

  protected back() { this.step.update((s) => Math.max(0, s - 1)); }

  protected async submit() {
    this.busy.set(true); this.error.set('');
    try {
      const a = this.admin.getRawValue();
      const res = await firstValueFrom(this.api.register({ ...this.org.getRawValue(), ...this.address.getRawValue(), adminFirstName: a.adminFirstName, adminLastName: a.adminLastName, adminEmail: a.adminEmail, adminPassword: a.password, planCode: this.plan(), acceptTerms: this.terms() }));
      this.registrationId.set(res.registrationId);
      this.devToken.set(res.devVerificationToken ?? null);
      localStorage.setItem('ph.lastRegistration', res.registrationId);
      this.submitted.set(true);
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }

  protected goVerify() {
    void this.router.navigate(['/register/verify'], { queryParams: { registrationId: this.registrationId(), token: this.devToken() } });
  }
}




