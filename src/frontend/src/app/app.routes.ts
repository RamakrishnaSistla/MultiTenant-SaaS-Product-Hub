import { Routes } from '@angular/router';
import { authGuard, guestGuard, roleGuard } from './core/http';
import { PublicLayoutComponent } from './layout/public-layout.component';
import { ShellComponent } from './layout/shell.component';

export const routes: Routes = [
  {
    path: '',
    component: PublicLayoutComponent,
    children: [
      { path: '', pathMatch: 'full', loadComponent: () => import('./features/landing/landing.component').then((m) => m.LandingComponent), title: 'MultiTenant SaaS Product Hub' },
      { path: 'login', canActivate: [guestGuard], loadComponent: () => import('./features/auth/login.component').then((m) => m.LoginComponent), title: 'Sign in' },
      {
        path: 'register',
        children: [
          { path: '', pathMatch: 'full', loadComponent: () => import('./features/registration/register.component').then((m) => m.RegisterComponent), title: 'Register' },
          { path: 'verify', loadComponent: () => import('./features/registration/verify-email.component').then((m) => m.VerifyEmailComponent), title: 'Verify email' },
          { path: 'status', loadComponent: () => import('./features/registration/registration-status.component').then((m) => m.RegistrationStatusComponent), title: 'Registration status' }
        ]
      }
    ]
  },
  {
    path: '',
    component: ShellComponent,
    canActivate: [authGuard],
    children: [
      {
        path: 'platform',
        canActivate: [roleGuard],
        data: { roles: ['PlatformAdmin'], breadcrumb: 'Platform' },
        children: [
          { path: 'dashboard', data: { breadcrumb: 'Dashboard' }, title: 'Platform dashboard', loadComponent: () => import('./features/platform/platform-dashboard.component').then((m) => m.PlatformDashboardComponent) },
          { path: 'approvals', data: { breadcrumb: 'Approvals' }, title: 'Tenant approvals', loadComponent: () => import('./features/platform/approvals.component').then((m) => m.ApprovalsComponent) },
          { path: 'tenants', data: { breadcrumb: 'Tenants' }, title: 'Tenants', loadComponent: () => import('./features/platform/tenants.component').then((m) => m.PlatformTenantsComponent) },
          { path: 'plans', data: { breadcrumb: 'Plans' }, title: 'Plans', loadComponent: () => import('./features/platform/plans.component').then((m) => m.PlansComponent) },
          { path: 'audit', data: { breadcrumb: 'Audit history' }, title: 'Audit history', loadComponent: () => import('./features/platform/audit.component').then((m) => m.PlatformAuditComponent) },
          { path: '', pathMatch: 'full', redirectTo: 'dashboard' }
        ]
      },
      {
        path: 'tenant',
        canActivate: [roleGuard],
        data: { roles: ['TenantAdmin'], breadcrumb: 'Workspace' },
        children: [
          { path: 'dashboard', data: { breadcrumb: 'Dashboard' }, title: 'Dashboard', loadComponent: () => import('./features/tenant/tenant-dashboard.component').then((m) => m.TenantDashboardComponent) },
          { path: 'users', data: { breadcrumb: 'Users' }, title: 'Users', loadComponent: () => import('./features/tenant/users.component').then((m) => m.TenantUsersComponent) },
          { path: 'subscription', data: { breadcrumb: 'Subscription' }, title: 'Subscription', loadComponent: () => import('./features/tenant/subscription.component').then((m) => m.SubscriptionComponent) },
          { path: 'settings', data: { breadcrumb: 'Settings' }, title: 'Tenant settings', loadComponent: () => import('./features/tenant/settings.component').then((m) => m.TenantSettingsComponent) },
          { path: 'audit', data: { breadcrumb: 'Audit history' }, title: 'Audit history', loadComponent: () => import('./features/platform/audit.component').then((m) => m.TenantAuditComponent) },
          { path: '', pathMatch: 'full', redirectTo: 'dashboard' }
        ]
      },
      {
        path: 'products',
        canActivate: [roleGuard],
        data: { roles: ['TenantAdmin', 'TenantUser'], breadcrumb: 'Products' },
        children: [
          { path: '', pathMatch: 'full', title: 'Products', loadComponent: () => import('./features/products/product-list.component').then((m) => m.ProductListComponent) },
          { path: 'new', data: { breadcrumb: 'New' }, title: 'New product', loadComponent: () => import('./features/products/product-form.component').then((m) => m.ProductFormComponent) },
          { path: ':id', data: { breadcrumb: 'Details' }, title: 'Product details', loadComponent: () => import('./features/products/product-detail.component').then((m) => m.ProductDetailComponent) },
          { path: ':id/edit', data: { breadcrumb: 'Edit' }, title: 'Edit product', loadComponent: () => import('./features/products/product-form.component').then((m) => m.ProductFormComponent) }
        ]
      },
      {
        path: 'workflow/inbox',
        canActivate: [roleGuard],
        data: { roles: ['PlatformAdmin', 'TenantAdmin'], breadcrumb: 'Workflow inbox' },
        title: 'Workflow inbox',
        loadComponent: () => import('./features/workflow/workflow-inbox.component').then((m) => m.WorkflowInboxComponent)
      }
    ]
  },
  { path: '**', redirectTo: '' }
];
