# 6. API reference

Interactive Swagger UI and OpenAPI 3 documents are served by every service:

| Service | Local Swagger UI | OpenAPI JSON |
|---|---|---|
| Identity | http://localhost:5101/api/identity/docs | `/api/identity/openapi/v1.json` |
| Tenant | http://localhost:5102/api/tenant/docs | `/api/tenant/openapi/v1.json` |
| Product | http://localhost:5103/api/products/docs | `/api/products/openapi/v1.json` |
| Workflow | http://localhost:5104/api/workflow/docs | `/api/workflow/openapi/v1.json` |

In Azure, the same paths are reachable through the APIM gateway (`https://apim-producthub-<env>.azure-api.net/api/...`). Errors use RFC 7807 problem details: 400 validation, 401 unauthenticated, 403 forbidden or tenant isolation, 404 not found (also for other tenants' ids), 409 conflict, 422 business rule.

Auth column: **anon** = anonymous, **any** = any signed-in user, **PA** = platform admin, **TA** = tenant admin, **TM** = tenant member (admin or user).

## Identity `/api/identity`
| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | /auth/config | anon | Auth mode and Entra client settings for the SPA |
| POST | /auth/login | anon | Dev-mode sign-in → `{ accessToken, expiresAt, user }` |
| GET | /me | any | Current profile, tenant and permissions |
| GET / POST | /users | TA | List / create users in the caller's tenant (plan user limit enforced) |
| PUT / DELETE | /users/{id} | TA | Update role, name or active flag / delete |
| GET | /roles | TM | Roles with their permissions |
| GET | /admin/usage | PA | Users per tenant (counts) |

## Tenant `/api/tenant`
| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | /plans | anon | Active plans |
| POST | /registrations | anon | Submit a registration |
| POST | /registrations/verify | anon | Verify email `{ registrationId, token }` |
| POST | /registrations/{id}/resend-verification | anon | New verification link |
| GET | /registrations/{id}/status | anon | Status tracking with steps |
| GET | /admin/dashboard | PA | KPI data |
| GET | /admin/registrations?status= | PA | Registration list |
| GET | /admin/tenants?search=&status=&page= | PA | Tenant list |
| GET | /admin/tenants/{id} | PA | Tenant details |
| POST | /admin/tenants/{id}/suspend · /activate | PA | Lifecycle |
| GET / POST | /admin/plans | PA | Plans |
| PUT | /admin/plans/{id} | PA | Update a plan |
| GET | /admin/audit?tenantId=&page= | PA | Platform audit |
| GET | /me | TM | Caller's tenant, configuration and subscription |
| PUT | /me/settings | TA | Tenant settings |
| POST | /me/subscription | TA | Change plan (simulated activation) |
| GET | /me/subscription/history | TM | Subscription history |
| GET | /me/audit | TA | Tenant audit |

## Product `/api/products` (TM; active tenants only)
| Method | Path | Purpose |
|---|---|---|
| GET | `?q=&categoryId=&status=&sort=name\|-name\|price\|-price\|sku&page=&pageSize=` | Search, filter, sort, page |
| GET | /{id} | Details |
| POST | / | Create (plan product limit, unique SKU per tenant) |
| PUT / DELETE | /{id} | Edit / delete |
| GET / POST | /categories | Categories (defaults are created on first use) |
| DELETE | /categories/{id} | Delete an empty category |
| POST / GET | /{id}/image | Upload (PNG/JPEG/WebP ≤ 2 MB, `product-images` feature) / download |
| GET | /summary | Dashboard data |
| GET | /admin/usage | PA: products per tenant (counts only) |

## Workflow `/api/workflow` (any signed-in user; results are tenant-scoped)
| Method | Path | Purpose |
|---|---|---|
| GET | /definitions | Definitions with stages and transitions |
| POST | /definitions | PA: create a definition |
| POST | /instances | TM: start an instance for an item in the caller's tenant |
| GET | /instances?status= | Instances visible to the caller |
| GET | /instances/inbox | In-progress items assigned to the caller's role |
| GET | /instances/{id} | Details and history |
| POST | /instances/{id}/approve · /reject · /actions/{action} | Act (`{ comment }`; reject needs a comment) |
| GET | /stats | Counts and the caller's pending items |

## Health
`/health/live` and `/health/ready` (database check) on every service, plus `/api/<service>/health` through the gateway.
