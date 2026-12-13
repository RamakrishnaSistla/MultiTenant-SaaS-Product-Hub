import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { ConfigService } from './config.service';
import * as M from './models';

function params(obj: Record<string, string | number | undefined | null>): HttpParams {
  let p = new HttpParams();
  for (const [k, v] of Object.entries(obj)) if (v !== undefined && v !== null && v !== '') p = p.set(k, String(v));
  return p;
}

@Injectable({ providedIn: 'root' })
export class IdentityApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${inject(ConfigService).apiBase}/api/identity`;
  users = () => this.http.get<M.TenantUserRow[]>(`${this.base}/users`);
  createUser = (u: { email: string; displayName: string; role: string; password: string }) => this.http.post(`${this.base}/users`, u);
  updateUser = (id: string, u: { displayName: string; role: string; isActive: boolean }) => this.http.put(`${this.base}/users/${id}`, u);
  deleteUser = (id: string) => this.http.delete(`${this.base}/users/${id}`);
  roles = () => this.http.get<{ name: string; description: string; permissions: string[] }[]>(`${this.base}/roles`);
  usage = () => this.http.get<{ tenantId: string; users: number }[]>(`${this.base}/admin/usage`);
}

@Injectable({ providedIn: 'root' })
export class TenantApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${inject(ConfigService).apiBase}/api/tenant`;

  plans = () => this.http.get<M.Plan[]>(`${this.base}/plans`);
  register = (r: M.RegistrationRequest) => this.http.post<{ registrationId: string; status: string; devVerificationToken?: string }>(`${this.base}/registrations`, r);
  verify = (registrationId: string, token: string) => this.http.post<{ status: string }>(`${this.base}/registrations/verify`, { registrationId, token });
  resend = (id: string) => this.http.post<{ devVerificationToken?: string }>(`${this.base}/registrations/${id}/resend-verification`, {});
  status = (id: string) => this.http.get<M.RegistrationStatus>(`${this.base}/registrations/${id}/status`);

  // platform administration
  dashboard = () => this.http.get<M.PlatformDashboard>(`${this.base}/admin/dashboard`);
  registrations = (status?: string) => this.http.get<M.RegistrationRow[]>(`${this.base}/admin/registrations`, { params: params({ status }) });
  tenants = (q: { search?: string; status?: string; page?: number; pageSize?: number }) => this.http.get<M.Paged<M.TenantRow>>(`${this.base}/admin/tenants`, { params: params(q) });
  suspend = (id: string, reason: string) => this.http.post(`${this.base}/admin/tenants/${id}/suspend`, { reason });
  activate = (id: string) => this.http.post(`${this.base}/admin/tenants/${id}/activate`, {});
  adminPlans = () => this.http.get<M.Plan[]>(`${this.base}/admin/plans`);
  savePlan = (id: string | null, p: Record<string, unknown>): Observable<unknown> =>
    id ? this.http.put(`${this.base}/admin/plans/${id}`, p) : this.http.post(`${this.base}/admin/plans`, p);
  platformAudit = (page = 1, tenantId?: string) => this.http.get<M.Paged<M.AuditEntry>>(`${this.base}/admin/audit`, { params: params({ page, tenantId }) });

  // current tenant
  me = () => this.http.get<M.TenantInfo>(`${this.base}/me`);
  saveSettings = (s: M.TenantSettings) => this.http.put<M.TenantSettings>(`${this.base}/me/settings`, s);
  changePlan = (planCode: string) => this.http.post(`${this.base}/me/subscription`, { planCode });
  subscriptionHistory = () => this.http.get<{ planCode: string; planName: string; status: string; startedAt: string; endedAt?: string }[]>(`${this.base}/me/subscription/history`);
  tenantAudit = (page = 1) => this.http.get<M.Paged<M.AuditEntry>>(`${this.base}/me/audit`, { params: params({ page }) });
}

@Injectable({ providedIn: 'root' })
export class ProductApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${inject(ConfigService).apiBase}/api/products`;
  categories = () => this.http.get<M.Category[]>(`${this.base}/categories`);
  addCategory = (c: { name: string; description: string; color: string }) => this.http.post<M.Category>(`${this.base}/categories`, c);
  list = (q: { q?: string; categoryId?: string; status?: string; sort?: string; page?: number; pageSize?: number }) => this.http.get<M.Paged<M.Product>>(this.base, { params: params(q) });
  get = (id: string) => this.http.get<M.Product>(`${this.base}/${id}`);
  create = (p: M.ProductInput) => this.http.post<M.Product>(this.base, p);
  update = (id: string, p: M.ProductInput) => this.http.put<M.Product>(`${this.base}/${id}`, p);
  delete = (id: string) => this.http.delete(`${this.base}/${id}`);
  uploadImage = (id: string, file: File) => { const f = new FormData(); f.append('file', file); return this.http.post(`${this.base}/${id}/image`, f); };
  image = (id: string) => this.http.get(`${this.base}/${id}/image`, { responseType: 'blob' });
  summary = () => this.http.get<M.ProductSummary>(`${this.base}/summary`);
  usage = () => this.http.get<{ tenantId: string; products: number }[]>(`${this.base}/admin/usage`);
}

@Injectable({ providedIn: 'root' })
export class WorkflowApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${inject(ConfigService).apiBase}/api/workflow`;
  inbox = () => this.http.get<M.WorkflowInstance[]>(`${this.base}/instances/inbox`);
  instances = (status?: string) => this.http.get<M.WorkflowInstance[]>(`${this.base}/instances`, { params: params({ status }) });
  get = (id: string) => this.http.get<M.WorkflowInstance>(`${this.base}/instances/${id}`);
  approve = (id: string, comment?: string) => this.http.post<M.WorkflowInstance>(`${this.base}/instances/${id}/approve`, { comment });
  reject = (id: string, comment: string) => this.http.post<M.WorkflowInstance>(`${this.base}/instances/${id}/reject`, { comment });
  start = (r: { definitionCode: string; subjectType: string; subjectId: string; title: string }) => this.http.post<M.WorkflowInstance>(`${this.base}/instances`, r);
  stats = () => this.http.get<{ byStatus: { status: string; count: number }[]; pendingForMe: number }>(`${this.base}/stats`);
  definitions = () => this.http.get<M.WorkflowDefinition[]>(`${this.base}/definitions`);
}

