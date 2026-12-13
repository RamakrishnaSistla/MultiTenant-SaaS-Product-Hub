# 3. Database design

One Azure SQL database (`producthub`, serverless) with **one schema per service**. A service owns its schema exclusively: no cross-schema joins, no foreign keys across schemas, no shared tables. Cross-service data (for example tenant status inside Product) is a *projection* kept up to date by events.

All entities derive from `Entity`: `Id (uniqueidentifier, PK)`, `CreatedAt`, `CreatedBy`, `UpdatedAt`, `UpdatedBy`. `ServiceDbContext` stamps these columns automatically. Every tenant-owned table has `TenantId` with an index.

```mermaid
erDiagram
    %% tenant schema
    SubscriptionPlan ||--o{ TenantSubscription : "plan"
    Tenant ||--o{ TenantSubscription : "history (IsCurrent)"
    Tenant ||--|| TenantConfiguration : "settings"
    TenantRegistration ||--o| Tenant : "provisions"
    %% identity schema
    User ||--o| TenantUser : "membership"
    Role ||--o{ TenantUser : ""
    Role ||--o{ RolePermission : ""
    Permission ||--o{ RolePermission : ""
    %% product schema
    ProductCategory ||--o{ Product : ""
    %% workflow schema
    WorkflowDefinition ||--o{ WorkflowStage : ""
    WorkflowDefinition ||--o{ WorkflowTransition : ""
    WorkflowDefinition ||--o{ WorkflowInstance : ""
    WorkflowInstance ||--o{ WorkflowApproval : "history"
```

| Schema | Table | Key columns / notes | Indexes |
|---|---|---|---|
| tenant | SubscriptionPlan | Code, Name, MonthlyPrice, MaxUsers, MaxProducts, Features (csv) | Code unique |
| tenant | TenantRegistration | org/contact/address/admin fields, AdminPasswordHash, PlanCode, Status, VerificationTokenHash, decision fields, TenantId | Status, AdminEmail |
| tenant | Tenant | Code (unique tenant code), Name, Status, RegistrationId, ActivatedAt, SuspensionReason | Code unique, Status |
| tenant | TenantConfiguration | **TenantId (FK → Tenant)**, DisplayName, TimeZone, Locale, PrimaryColor, SupportEmail, Currency | TenantId unique |
| tenant | TenantSubscription | **TenantId (FK)**, PlanId (FK), PlanCode, Status, StartedAt, EndedAt, IsCurrent | (TenantId, IsCurrent) |
| identity | User | Email, DisplayName, PasswordHash (dev mode), ExternalId (Entra oid), IsPlatformAdmin | Email unique, ExternalId |
| identity | TenantUser | **TenantId**, UserId (FK), RoleId (FK), IsActive | UserId unique, (TenantId, RoleId) |
| identity | Role / Permission / RolePermission | role → permission mapping | Name / Code unique; PK (RoleId, PermissionId) |
| product | ProductCategory | **TenantId**, Name, Color | (TenantId, Name) unique |
| product | Product | **TenantId**, Sku, Name, CategoryId (FK), Price, Stock, Status, OwnerUserId, OwnerName, ImagePath | (TenantId, Sku) unique, (TenantId, Status), (TenantId, CategoryId), (TenantId, Name) |
| workflow | WorkflowDefinition / Stage / Transition | data-driven state machine | Code unique |
| workflow | WorkflowInstance | **TenantId** (`Guid.Empty` = platform workflow), DefinitionId, SubjectType/SubjectId, CurrentStageId, Status | (DefinitionId, SubjectType, SubjectId) unique: one instance per subject; (TenantId, Status) |
| workflow | WorkflowApproval | **TenantId**, InstanceId, From/ToStage, Action, Actor, Comment, OccurredAt | InstanceId |
| *each* | AuditLog | **TenantId**, Action, EntityType, EntityId, Actor, Details | (TenantId, CreatedAt) |
| *each* | OutboxMessage / ProcessedMessage | reliable messaging | (Status, NextAttemptAt) / PK (EventId, Handler) |
| identity, product | TenantProjection | TenantId (PK), Code, Status, PlanCode, MaxProducts, MaxUsers, Features | – |

`Tenant` itself is not `ITenantScoped`: it is the platform-level registry. Its children (`TenantConfiguration`, `TenantSubscription`) are scoped and filtered.

## Migrations

EF Core migrations live in `Services/<Name>/.../Infrastructure/Migrations`, each with its own `__EFMigrationsHistory` table in its schema.

```powershell
# add a migration (example: Product service)
dotnet tool restore
dotnet dotnet-ef migrations add AddProductBarcode --project src/backend/Services/Product/ProductHub.Product.Api --context ProductDbContext --output-dir Infrastructure/Migrations
```

* **Local SQL Server or LocalDB**: services apply migrations at startup (`Database:AutoMigrate=true`).
* **SQLite** (zero-install dev and tests): the schema is created with `EnsureCreated`.
* **Azure**: `AutoMigrate=false`. CI builds self-contained **migration bundles** (`efbundle-<service>`) plus idempotent SQL scripts as artifacts. CD runs the bundles before deploying new containers.
