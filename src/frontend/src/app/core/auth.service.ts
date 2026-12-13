import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ConfigService } from './config.service';
import { Role, Session, UserProfile } from './models';

const KEY = 'ph.session';

interface AuthConfig {
  mode: 'Dev' | 'Entra';
  entra: { tenantId?: string; clientId?: string; apiScope?: string };
}

/**
 * Authentication state.
 * - Dev mode: email/password against the Identity service, which returns a signed JWT.
 * - Entra mode: OpenID Connect sign-in with MSAL; the Entra access token is sent to the APIs,
 *   and the Identity service maps the Entra user to a tenant membership server-side.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly cfg = inject(ConfigService);

  private readonly _session = signal<Session | null>(this.restore());
  readonly session = this._session.asReadonly();
  readonly user = computed(() => this._session()?.user ?? null);
  readonly token = computed(() => this._session()?.accessToken ?? null);
  readonly isAuthenticated = computed(() => !!this._session());
  readonly role = computed<Role | null>(() => this.user()?.role ?? null);
  readonly isPlatformAdmin = computed(() => this.role() === 'PlatformAdmin');
  readonly isTenantAdmin = computed(() => this.role() === 'TenantAdmin');
  readonly authConfig = signal<AuthConfig | null>(null);

  private restore(): Session | null {
    try {
      const s = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Session | null;
      return s && new Date(s.expiresAt) > new Date() ? s : null;
    } catch {
      return null;
    }
  }

  private set(session: Session | null) {
    if (session) sessionStorage.setItem(KEY, JSON.stringify(session));
    else sessionStorage.removeItem(KEY);
    this._session.set(session);
  }

  hasPermission(permission: string): boolean {
    return this.user()?.permissions.includes(permission) ?? false;
  }

  async loadAuthConfig(): Promise<AuthConfig> {
    const c = await firstValueFrom(this.http.get<AuthConfig>(`${this.cfg.apiBase}/api/identity/auth/config`));
    this.authConfig.set(c);
    return c;
  }

  async login(email: string, password: string): Promise<void> {
    const s = await firstValueFrom(this.http.post<Session>(`${this.cfg.apiBase}/api/identity/auth/login`, { email, password }));
    this.set(s);
  }

  /** Microsoft Entra ID sign-in (OpenID Connect authorization code + PKCE). */
  async loginWithEntra(): Promise<void> {
    const c = this.authConfig() ?? (await this.loadAuthConfig());
    const msal = await import('@azure/msal-browser');
    const app = new msal.PublicClientApplication({
      auth: { clientId: c.entra.clientId!, authority: `https://login.microsoftonline.com/${c.entra.tenantId}`, redirectUri: window.location.origin + '/login' },
      cache: { cacheLocation: 'sessionStorage' }
    });
    await app.initialize();
    const result = await app.loginPopup({ scopes: [c.entra.apiScope!] });
    const profile = await firstValueFrom(
      this.http.get<UserProfile>(`${this.cfg.apiBase}/api/identity/me`, { headers: { Authorization: `Bearer ${result.accessToken}` } })
    );
    this.set({ accessToken: result.accessToken, expiresAt: result.expiresOn?.toISOString() ?? new Date(Date.now() + 3600_000).toISOString(), user: profile });
  }

  logout(redirect = true) {
    this.set(null);
    if (redirect) void this.router.navigate(['/login']);
  }

  homeRoute(): string {
    switch (this.role()) {
      case 'PlatformAdmin': return '/platform/dashboard';
      case 'TenantAdmin': return '/tenant/dashboard';
      case 'TenantUser': return '/products';
      default: return '/login';
    }
  }
}
