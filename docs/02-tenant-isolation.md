# 2. Multi-tenancy and tenant isolation

## 2.1 Four different concepts

| Concept | Question it answers | Where it happens in ProductHub |
|---|---|---|
| **Authentication** | *Who are you?* | Token validation (`AddJwtBearer`): the signature, issuer, audience and lifetime are checked. Entra ID issues the token in production; the Identity service issues it in dev mode. |
| **Authorization** | *What may you do?* | Policies `PlatformAdmin`, `TenantAdmin`, `TenantMember` on endpoint groups, plus permission checks (`RequirePermission("products.write")`) and workflow stage roles. |
| **Tenant identification** | *Which tenant are you acting in?* | **Server-side membership** in the Identity service (`TenantUser` row). It is written into the `tenant_id` claim of the dev token, or added to the Entra principal by `MembershipClaimsTransformation`. `TenantContextMiddleware` exposes it as `ITenantContext`. |
| **Tenant isolation** | *Can you reach anybody else's data?* | EF Core global query filters, SaveChanges guards, tenant-prefixed cache keys, tenant-partitioned blob paths, and tenant-scoped audit. |

The four can fail independently. A valid token (authenticated) with the right role (authorized) must still never return another tenant's rows (isolated).

## 2.2 Rule: never trust a tenant id from the client

No endpoint accepts a tenant id in the body, route, query string or a header. The tenant always comes from `ITenantContext`, which is populated only from validated claims. The test `Tenant_id_supplied_by_the_client_is_ignored` sends `?tenantId=` and `X-Tenant-Id` for another tenant and asserts that nothing leaks.

## 2.3 How isolation is enforced (`BuildingBlocks/Persistence/ServiceDbContext.cs`)

1. **Read isolation.** Every entity implementing `ITenantScoped` gets a filter:
   `HasQueryFilter(e => BypassTenantFilter || e.TenantId == CurrentTenantId)`.
   Lookups such as `db.Products.FirstOrDefaultAsync(p => p.Id == id)` therefore return `null` (HTTP 404) for another tenant's id.
2. **Write isolation.** `SaveChanges` stamps `TenantId` on new rows and throws `TenantIsolationException` (HTTP 403) if a row would be created for, modified in, or moved to another tenant.
3. **Cross-references.** A product's category must exist *for the same tenant*. The check runs through the filtered `Categories` set.
4. **Bypass is explicit and narrow.**
   * Background work (event handlers, outbox) runs as `UseSystem()`.
   * The Tenant, Identity and Workflow services let platform admins read across tenants (`PlatformAdminSeesAll`). The **Product service does not**: platform admins receive 403 on product data and only get counts from `/api/products/admin/usage`.
   * Identity's membership lookup calls `IgnoreQueryFilters()` because it is the component that *decides* the tenant.
5. **Cache.** `TenantCache` prefixes every key with the caller's tenant id.
6. **Files.** `IFileStorage` builds every path as `{tenantId}/...` from the server context and rejects `..` segments.
7. **Audit.** Every `AuditLog` row carries `TenantId`. Tenants see their own entries; platform admins see all.
8. **Tenant status.** Product and Identity reject requests and sign-ins of suspended or unprovisioned tenants, using their local tenant projection.

## 2.4 Proof: automated tests

`tests/ProductHub.Tests` contains:

* `ProductTenantIsolationTests`: the two-tenant demonstration (Contoso and Fabrikam). It covers listing, read/update/delete by id, search, foreign categories, same SKU in different tenants, the raw EF filter (with and without `IgnoreQueryFilters`), the SaveChanges guard, blob isolation, plan limits and suspension.
* `IdentityAndAuthorizationTests`: the tenant is resolved server-side; tampered and expired tokens are rejected; users of another tenant are invisible; a platform admin is not a tenant admin.
* `WorkflowTests`: instances and inboxes are isolated per tenant.
* `TenantServiceTests`: `/me`, settings and audit only return the caller's tenant.
* `OnboardingEndToEndTests`: all four services wired together. Two tenants onboard through approval, create products, and stay isolated.

`scripts/e2e-onboarding.ps1` runs the same scenario against a deployed environment.

## 2.5 Evolving to database-per-tenant

The design keeps that option open:

| Step | Change |
|---|---|
| 1 | Add `ConnectionString` (or `DatabaseName`) to `Tenant`/`TenantProjection`, set during provisioning. |
| 2 | Provisioning handler: create the database from a template (or an elastic pool copy), run migrations, then publish `TenantProvisioningCompleted`. |
| 3 | Register the DbContext with a factory that picks the connection string from `ITenantContext` (`services.AddDbContext<T>((sp, o) => o.UseSqlServer(resolver.For(sp.GetRequiredService<ITenantContext>())))`). The query filters can stay as defence in depth. |
| 4 | Migrations: the CD pipeline loops over tenant databases (or uses an elastic job). |
| 5 | Cost: put tenant databases in an **elastic pool**. A hybrid model is common: Free/Basic tenants stay on the shared database, and Premium tenants get a dedicated database. |

Trade-offs: stronger isolation, per-tenant backup/restore and noisy-neighbour protection, against higher cost, slower provisioning and N-times migrations.
