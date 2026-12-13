# 5. Security architecture

## 5.1 Identities and roles

| Role | Tenant claim | Can |
|---|---|---|
| `PlatformAdmin` | none | Approve/reject registrations, activate/suspend tenants, manage plans and workflow definitions, read the platform audit and usage **counts**. Cannot read tenant products or manage tenant users. |
| `TenantAdmin` | `tenant_id` | Everything in their tenant: products, users, roles, settings, subscription, tenant audit, tenant workflows. |
| `TenantUser` | `tenant_id` | Read and write products in their tenant. |

Permissions (`products.read`, `products.write`, `users.manage`, `settings.manage`, `subscription.manage`, `audit.read`, `workflow.approve`, `tenants.manage`, `plans.manage`) are stored in the Identity database (`Role` → `RolePermission` → `Permission`) and emitted as `permission` claims.

## 5.2 Authentication modes

`Auth:Mode` selects the token issuer. Everything after token validation is identical.

**Dev** (local, CI, dev environment): `POST /api/identity/auth/login` checks the PBKDF2 password hash and issues an HS256 JWT (2 h). The signing key comes from configuration; in Azure it comes from Key Vault through a Container Apps secret reference.

**Entra** (production):
1. The SPA signs in with MSAL (OpenID Connect, authorization code + PKCE) and requests the API scope.
2. APIs validate the Entra access token (`Authority = login.microsoftonline.com/{tenant}/v2.0`, audience = API app id URI).
3. `MembershipClaimsTransformation` maps the Entra `oid` to the ProductHub user (by `ExternalId`, or by email on first sign-in). It adds `tenant_id`, `role` and `permission` claims from server-side membership. Entra proves *who*; ProductHub decides *which tenant* and *what*.

Entra setup (once):
1. Register the **API** app: expose a scope `access_as_user`, and note the Application ID URI (`api://<id>`) as `ENTRA_API_AUDIENCE`, with scope `api://<id>/access_as_user` as `ENTRA_API_SCOPE`.
2. Register the **SPA** app: platform "Single-page application", redirect URI `https://<static-web-app>/login`, and API permission on the scope above. Its client id goes into `ENTRA_SPA_CLIENT_ID`.
3. Set `ENTRA_TENANT_ID` in the `producthub-prod` variable group.
4. The first platform admin: set `Seed:PlatformAdmin:Email` (and optionally `ExternalId`) to your Entra user. Tenant admins created during provisioning are linked by email on their first Entra sign-in.

> The Entra path is implemented and compiles, but the automated tests exercise the Dev mode only. Validate Entra sign-in in your own tenant before relying on it.

## 5.3 Platform and data security

| Area | Measure |
|---|---|
| Service-to-Azure access | One user-assigned managed identity per environment with least-privilege roles: AcrPull, Service Bus Data Owner (on the namespace), Storage Blob Data Contributor, Key Vault Secrets User, App Configuration Data Reader. |
| No connection secrets | SQL uses Entra-only authentication (`Authentication=Active Directory Managed Identity`). Service Bus, Storage and App Configuration have local/shared-key auth disabled. |
| Secrets | JWT signing key and internal key are stored in Key Vault (RBAC). Container Apps pull them through Key Vault references. Pipeline secrets live in variable groups marked secret. |
| Internal endpoints | `/internal/*` requires `X-Internal-Key` and is blocked at APIM. |
| Input validation | FluentValidation on every write endpoint; failures return 400 problem details. Errors never include stack traces. |
| Passwords and tokens | PBKDF2 password hashes; verification tokens stored as SHA-256 hashes. |
| Transport | HTTPS only (Container Apps ingress, APIM, SWA); TLS 1.2 minimum on SQL, Storage and Service Bus. |
| Headers | `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` (nginx); APIM removes `X-Powered-By`. |
| SPA | The token is kept in `sessionStorage` and sent only to the configured API base. The client never sends a tenant id. A 401 signs the user out. |
