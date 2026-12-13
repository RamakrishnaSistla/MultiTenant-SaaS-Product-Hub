# MultiTenant SaaS Product Hub

A hands-on learning prototype of a multi-tenant SaaS application: organizations register, a platform administrator approves them through a workflow, the platform provisions an isolated tenant, and tenant users manage products under a subscription plan.

**Stack:** Angular 21 · PrimeNG 21 · Tailwind CSS 4 · ASP.NET Core (.NET 10 LTS) minimal APIs · EF Core 10 · FluentValidation · Azure Container Apps · API Management · Azure SQL · Service Bus · Blob Storage · Key Vault · App Configuration · Application Insights · Microsoft Entra ID · Bicep · Azure DevOps YAML.

## Repository layout

```
src/backend/
  BuildingBlocks/            tenancy, persistence base (query filters, audit, outbox/inbox), messaging, security, web defaults
  Services/Identity|Tenant|Product|Workflow/   four independently deployable services
  tests/ProductHub.Tests/    unit, API, isolation, auth, workflow, messaging and end-to-end tests
  Dockerfile                 one Dockerfile for all services (--build-arg SERVICE=Tenant)
src/frontend/                Angular SPA (15 screens), Dockerfile + nginx for docker compose
infra/                       Bicep: main.bicep (per environment), shared.bicep (registry), modules/, parameters/
pipelines/                   ci.yml, cd.yml, templates/, variables/
scripts/                     start-local, stop-local, e2e-onboarding (smoke/E2E), azure-bootstrap
docs/                        architecture and design documentation
docker-compose.yml           SQL Server + Service Bus emulator + services + SPA
```

## Run locally (fastest: no Docker, no database install)

Prerequisites: .NET SDK 10, Node.js 22.

```powershell
./scripts/start-local.ps1                     # 4 services on :5101-5104 (SQLite) + Angular on http://localhost:4200
./scripts/start-local.ps1 -Database LocalDb   # same, on SQL Server LocalDB (Windows)
./scripts/stop-local.ps1                      # stop the services
```

Open http://localhost:4200 and sign in as the platform administrator: `admin@producthub.local` / `Admin#12345`.

Locally, the services exchange events over HTTP (`Messaging:Provider=Http`), with the same outbox, retry and idempotency logic used with Service Bus.

### With Docker (SQL Server and the Service Bus emulator)

```powershell
copy .env.example .env
docker compose up --build        # http://localhost:8080
```

> The compose file follows the documented images and emulator configuration, but it was not run while this prototype was built (no Docker daemon was available). The `dotnet` and LocalDB paths above were tested.

## Try the demo scenario

1. **Register** two organizations: *Get started* → 4-step wizard. In dev, the *Verify now* button replaces the email link; the link is also written to the Tenant service log.
2. **Approve**: sign in as the platform admin → *Approvals* → *Review* → *Approve and provision*. Within seconds the registration becomes *Active*.
3. **Use**: sign in with each tenant administrator's email and password, add products, users and settings, or change the plan.
4. **Isolation**: each tenant only sees its own products, users, audit and workflow items. The tenant badge in the top bar shows the current tenant.

Automated version of the same scenario:

```powershell
./scripts/e2e-onboarding.ps1 -Local                          # against local services
./scripts/e2e-onboarding.ps1 -BaseUrl https://<apim>.azure-api.net -Mode Smoke
```

## Tests

```powershell
dotnet test src/backend/ProductHub.slnx               # 60 tests, including two-tenant isolation and end-to-end onboarding
cd src/frontend; npx ng test --watch=false             # Angular unit tests
```

## API documentation

Swagger UI: `http://localhost:5101/api/identity/docs`, `:5102/api/tenant/docs`, `:5103/api/products/docs`, `:5104/api/workflow/docs`. See [docs/06-api.md](docs/06-api.md).

## Deploy to Azure

See [docs/07-azure-deployment.md](docs/07-azure-deployment.md) for one-time setup, Azure DevOps configuration, and the CI/CD stages. Costs and savings are in [docs/08-costs.md](docs/08-costs.md).

## Documentation

1. [Architecture and trade-offs](docs/01-architecture.md)
2. [Multi-tenancy and isolation (and database-per-tenant evolution)](docs/02-tenant-isolation.md)
3. [Database design](docs/03-database.md)
4. [Onboarding workflow and workflow engine](docs/04-onboarding-workflow.md)
5. [Security (authentication, authorization, Entra ID, managed identities)](docs/05-security.md)
6. [API reference](docs/06-api.md)
7. [Azure deployment, DevOps, monitoring](docs/07-azure-deployment.md)
8. [Costs](docs/08-costs.md)
9. [Roadmap and status](docs/09-roadmap.md)

**End-to-end technical flow (Word):** [docs/ProductHub-Technical-Flow.docx](docs/ProductHub-Technical-Flow.docx) traces every flow from Angular through the services, database and message bus. Regenerate it with `node docs/technical-flow/build-doc.js` (diagrams: `docs/technical-flow/render-diagrams.js`).
