import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from './auth.service';
import { authInterceptor, roleGuard } from './http';
import { Session } from './models';

const session = (role: Session['user']['role'], tenantId: string | null = 't-1'): Session => ({
  accessToken: 'token-123',
  expiresAt: new Date(Date.now() + 3600_000).toISOString(),
  user: { id: 'u', email: 'a@b.c', name: 'Ann Admin', role, tenantId, tenantCode: 'ACME', permissions: ['products.read'] }
});

describe('AuthService and HTTP security', () => {
  let http: HttpTestingController;
  let auth: AuthService;

  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', children: [] }]), provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
  });

  afterEach(() => http.verify());

  it('stores the session after login and exposes role helpers', async () => {
    const p = auth.login('a@b.c', 'pw');
    http.expectOne('/api/identity/auth/login').flush(session('TenantAdmin'));
    await p;
    expect(auth.isAuthenticated()).toBe(true);
    expect(auth.isTenantAdmin()).toBe(true);
    expect(auth.isPlatformAdmin()).toBe(false);
    expect(auth.hasPermission('products.read')).toBe(true);
    expect(auth.hasPermission('users.manage')).toBe(false);
    expect(auth.homeRoute()).toBe('/tenant/dashboard');
  });

  it('sends the bearer token to the API but never sends a tenant id header', async () => {
    const p = auth.login('a@b.c', 'pw');
    http.expectOne('/api/identity/auth/login').flush(session('TenantUser'));
    await p;
    const req = firstValueFrom(TestBed.inject(HttpClient).get('/api/products'));
    const r = http.expectOne('/api/products');
    expect(r.request.headers.get('Authorization')).toBe('Bearer token-123');
    expect(r.request.headers.has('X-Tenant-Id')).toBe(false);
    r.flush({});
    await req;
  });

  it('does not attach the token to non-API requests', () => {
    sessionStorage.setItem('ph.session', JSON.stringify(session('TenantUser')));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', children: [] }]), provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()] });
    const ctl = TestBed.inject(HttpTestingController);
    TestBed.inject(HttpClient).get('/config.json').subscribe();
    expect(ctl.expectOne('/config.json').request.headers.has('Authorization')).toBe(false);
    ctl.verify();
  });

  it('signs out when the API rejects the token', async () => {
    const p = auth.login('a@b.c', 'pw');
    http.expectOne('/api/identity/auth/login').flush(session('TenantAdmin'));
    await p;
    TestBed.inject(HttpClient).get('/api/tenant/me').subscribe({ error: () => undefined });
    http.expectOne('/api/tenant/me').flush(null, { status: 401, statusText: 'Unauthorized' });
    expect(auth.isAuthenticated()).toBe(false);
  });

  it('ignores expired sessions on restore', () => {
    sessionStorage.setItem('ph.session', JSON.stringify({ ...session('TenantAdmin'), expiresAt: new Date(Date.now() - 1000).toISOString() }));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', children: [] }]), provideHttpClient(), provideHttpClientTesting()] });
    expect(TestBed.inject(AuthService).isAuthenticated()).toBe(false);
  });

  it('role guard redirects users without the required role to their home page', async () => {
    const p = auth.login('a@b.c', 'pw');
    http.expectOne('/api/identity/auth/login').flush(session('TenantUser'));
    await p;
    const result = TestBed.runInInjectionContext(() => roleGuard({ data: { roles: ['PlatformAdmin'] } } as never, {} as never));
    expect(TestBed.inject(Router).serializeUrl(result as never)).toBe('/products');
    const ok = TestBed.runInInjectionContext(() => roleGuard({ data: { roles: ['TenantUser'] } } as never, {} as never));
    expect(ok).toBe(true);
  });
});

