import { NavDirective } from '../../shared/nav.directive';
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { ButtonModule } from 'primeng/button';
import { TenantApi } from '../../core/api';
import { Plan } from '../../core/models';

@Component({
  selector: 'app-landing',
  imports: [NavDirective, ButtonModule, CurrencyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="relative overflow-hidden">
      <div class="absolute inset-0 gradient-brand opacity-[0.07] dark:opacity-20"></div>
      <div class="relative max-w-6xl mx-auto px-6 pt-20 pb-24 text-center">
        <span class="inline-flex items-center gap-2 text-xs font-semibold px-3 py-1 rounded-full bg-primary-50 dark:bg-primary-950 text-primary mb-6"><i class="pi pi-sparkles"></i> Multi-tenant SaaS, end to end</span>
        <h1 class="text-4xl md:text-6xl font-extrabold tracking-tight m-0">Run your product catalog<br /><span class="text-gradient">on your own isolated tenant</span></h1>
        <p class="muted text-lg max-w-2xl mx-auto mt-6">Register your organization, get approved, and start managing products in minutes. Every tenant has its own users, data, settings and subscription.</p>
        <div class="flex flex-wrap gap-3 justify-center mt-9">
          <p-button label="Register your organization" icon="pi pi-arrow-right" iconPos="right" size="large" appNav="/register" />
          <p-button label="Sign in" severity="secondary" [outlined]="true" size="large" appNav="/login" />
        </div>
      </div>
    </section>

    <section class="max-w-6xl mx-auto px-6 py-14 grid md:grid-cols-3 gap-5">
      @for (f of features; track f.title) {
        <div class="card p-6">
          <div class="w-11 h-11 rounded-xl grid place-items-center bg-primary-50 dark:bg-primary-950 text-primary mb-4"><i [class]="f.icon + ' text-xl'"></i></div>
          <h3 class="m-0 font-semibold">{{ f.title }}</h3>
          <p class="muted text-sm mt-2 mb-0">{{ f.text }}</p>
        </div>
      }
    </section>

    <section id="plans" class="max-w-6xl mx-auto px-6 pb-20">
      <h2 class="text-3xl font-bold tracking-tight text-center m-0">Simple plans</h2>
      <p class="muted text-center mt-2 mb-10">Subscription activation is simulated in this prototype. No payment is taken.</p>
      <div class="grid md:grid-cols-3 gap-5">
        @for (p of plans(); track p.code) {
          <div class="card p-6 flex flex-col" [class.ring-2]="p.code === 'basic'" [class.ring-primary]="p.code === 'basic'">
            <div class="flex items-center justify-between"><h3 class="m-0 text-lg font-semibold">{{ p.name }}</h3>@if (p.code === 'basic') { <span class="text-[11px] px-2 py-0.5 rounded-full bg-primary text-primary-contrast">Popular</span> }</div>
            <div class="mt-3"><span class="text-4xl font-bold">{{ p.monthlyPrice | currency: 'USD' : 'symbol' : '1.0-0' }}</span><span class="muted text-sm"> / month</span></div>
            <p class="muted text-sm mt-2">{{ p.description }}</p>
            <ul class="list-none p-0 m-0 mt-4 space-y-2 text-sm flex-1">
              <li><i class="pi pi-check text-green-500 mr-2"></i>Up to <b>{{ p.maxUsers }}</b> users</li>
              <li><i class="pi pi-check text-green-500 mr-2"></i>Up to <b>{{ p.maxProducts }}</b> products</li>
              @for (f of p.features; track f) { <li><i class="pi pi-check text-green-500 mr-2"></i>{{ label(f) }}</li> }
            </ul>
            <p-button class="mt-6" styleClass="w-full" [label]="'Start with ' + p.name" [outlined]="p.code !== 'basic'" appNav="/register" [navQuery]="{ plan: p.code }" />
          </div>
        } @empty { <div class="muted col-span-3 text-center">Loading plans…</div> }
      </div>
    </section>
  `
})
export class LandingComponent implements OnInit {
  private readonly api = inject(TenantApi);
  protected readonly plans = signal<Plan[]>([]);
  protected readonly features = [
    { icon: 'pi pi-shield', title: 'Strict tenant isolation', text: 'Tenant identity comes from your signed-in token and server-side membership, never from the browser.' },
    { icon: 'pi pi-verified', title: 'Approval workflow', text: 'New registrations are reviewed by the platform team through a reusable workflow engine, then provisioned automatically.' },
    { icon: 'pi pi-box', title: 'Product management', text: 'Create, categorize, search and own products. Plan limits and entitlements apply per tenant.' }
  ];
  private static readonly labels: Record<string, string> = {
    'product-catalog': 'Product catalog', 'product-images': 'Product images', 'audit-history': 'Audit history', 'advanced-analytics': 'Advanced analytics', 'priority-support': 'Priority support'
  };
  protected label = (f: string) => LandingComponent.labels[f] ?? f;
  async ngOnInit() { try { this.plans.set(await firstValueFrom(this.api.plans())); } catch { /* backend offline */ } }
}


