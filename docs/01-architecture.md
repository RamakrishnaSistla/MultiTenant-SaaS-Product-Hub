# 1. Target-state architecture

ProductHub is a multi-tenant SaaS prototype: organizations register, a platform administrator approves them, the platform provisions an isolated tenant, and tenant users manage products.

## 1.1 Context

```mermaid
flowchart LR
    subgraph Browser
        SPA[Angular 21 SPA<br/>PrimeNG + Tailwind]
    end
    SPA -- HTTPS + bearer token --> APIM[Azure API Management<br/>Consumption]
    SPA -. OIDC sign-in .-> ENTRA[Microsoft Entra ID]
    APIM --> ID[Identity service]
    APIM --> TN[Tenant service]
    APIM --> PR[Product service]
    APIM --> WF[Workflow service]
    ID & TN & PR & WF -- topic 'events' --> SB[(Azure Service Bus)]
    ID & TN & PR & WF --> SQL[(Azure SQL<br/>one schema per service)]
    PR --> BLOB[(Blob Storage<br/>tenant-partitioned)]
    ID & TN & PR & WF -.-> KV[Key Vault] & AC[App Configuration] & AI[Application Insights]
```

## 1.2 Microservices decomposition

| Service | Owns (schema) | Responsibilities | Publishes | Consumes |
|---|---|---|---|---|
| **Identity** | `identity`: User, TenantUser, Role, Permission, RolePermission, TenantProjection | Sign-in (dev JWT) / Entra membership mapping, users, roles and permissions | TenantAdminAssociated | TenantProvisioningCompleted, TenantActivated, TenantStatusChanged, TenantSubscriptionChanged |
| **Tenant** | `tenant`: TenantRegistration, Tenant, TenantConfiguration, SubscriptionPlan, TenantSubscription | Registration wizard backend, email verification, provisioning, activation/suspension, plans, subscriptions, platform dashboard | TenantRegistrationSubmitted, TenantProvisioningCompleted, TenantActivated, TenantStatusChanged, TenantSubscriptionChanged | TenantRegistrationApproved, TenantRegistrationRejected, TenantAdminAssociated |
| **Product** | `product`: Product, ProductCategory, TenantProjection | Product CRUD, categories, search/filter/sort, images, plan limits | – | TenantActivated, TenantStatusChanged, TenantSubscriptionChanged |
| **Workflow** | `workflow`: WorkflowDefinition, WorkflowStage, WorkflowTransition, WorkflowInstance, WorkflowApproval | Reusable workflow engine, approval inbox, history | TenantRegistrationApproved, TenantRegistrationRejected | TenantRegistrationSubmitted |

Every service also has `AuditLog`, `OutboxMessage` and `ProcessedMessage` tables in its own schema.

**Why four services and not more:** the split follows ownership of data and change cadence. Subscriptions stay inside the Tenant service because they are small and always change together with the tenant. Notifications are an `IEmailSender` abstraction, not a service.

## 1.3 Code structure (Clean Architecture, kept light)

Each service is a single project with folders instead of four projects per service, so a single developer can navigate it:

```
Services/<Name>/ProductHub.<Name>.Api/
  Domain/          entities and domain constants (no framework code)
  Application/     request contracts, FluentValidation validators, event handlers, use-case logic
  Infrastructure/  EF Core DbContext, seed data, migrations
  Api/             minimal-API endpoint mapping (thin)
  Program.cs       composition root
BuildingBlocks/    cross-cutting: tenancy, persistence base, messaging (outbox/inbox), security, web defaults
```

Dependency direction: Api → Application → Domain, and Infrastructure → Domain. If a service grows, the folders can become projects without changing the code inside them.

## 1.4 Communication

* **Synchronous:** browser → APIM → service (REST/JSON). Services never call each other synchronously, with one exception: in Entra mode, other services ask Identity for a user's membership (`/internal/membership`), and the result is cached for 2 minutes.
* **Asynchronous:** integration events through a Service Bus topic `events` with one subscription per service.

Reliability is built into `BuildingBlocks/Messaging`:

| Concern | Implementation |
|---|---|
| No lost events | **Transactional outbox**: `db.Publish(evt)` writes an `OutboxMessage` in the same transaction as the business change. `OutboxDispatcher` (a background service) sends it afterwards. |
| Retries | Failed sends retry with exponential back-off (2, 4, 8 … max 300 s). |
| Dead-lettering | After `Messaging:MaxAttempts` (8) attempts the outbox row is marked `Failed`. On Service Bus, a consumer that throws abandons the message; after `MaxDeliveryCount` (5) it moves to the subscription's dead-letter queue, and an alert fires (`alert-deadletters-*`). |
| Idempotency | **Inbox**: `ProcessedMessage(EventId, Handler)` is inserted in the same transaction as the handler's changes, so duplicates are skipped. Handlers also check state (for example, "registration is still UnderReview"). Service Bus duplicate detection uses `MessageId = EventId`. |

Transports are pluggable through `Messaging:Provider`: `ServiceBus` in Azure and docker compose, `Http` for local `dotnet run` (no broker needed), `InProcess` for automated tests.

## 1.5 Key decisions and trade-offs

| Decision | Alternatives | Why |
|---|---|---|
| Shared database, shared tables, `TenantId` column | Schema per tenant, database per tenant | Cheapest and simplest; one migration path. Isolation is enforced in code (query filters + write guards) and proven by tests. See [02-tenant-isolation.md](02-tenant-isolation.md) for the evolution path. |
| One Azure SQL database, one schema per service | Database per service | Logical ownership with a single serverless database (one bill, the free offer applies). Services never query another schema. Moving a schema to its own database later only changes a connection string. |
| Local "tenant projection" tables in Identity and Product | Synchronous calls to the Tenant service | Each service can check tenant status and plan limits without a runtime dependency. Data is eventually consistent, typically within a few seconds. |
| Minimal APIs + FluentValidation endpoint filter | MVC controllers, MediatR | Less ceremony. Validation, permission checks and error mapping are reusable filters. |
| Container Apps (consumption) | AKS, App Service | Scale to zero, KEDA Service Bus scaling, and per-second billing, with no cluster to manage. |
| APIM Consumption | StandardV2 | Pay per call and free for prototype traffic. Trade-off: no VNet integration (see private networking in [07-azure-deployment.md](07-azure-deployment.md)). |
| Static Web Apps (Free) for the SPA | Blob static website, Container App | Free tier, global CDN, SPA fallback. |
| Dev JWT **and** Entra ID modes | Entra only | Lets the whole prototype run offline and in CI. Production uses Entra (`Auth:Mode=Entra`). |
