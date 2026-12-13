# 9. Implementation roadmap and status

| Phase | Scope | Status |
|---|---|---|
| 1. Architecture and design | Architecture, decomposition, database model, isolation, auth, Azure architecture (docs 01–08) | Done |
| 2. Local foundation | Angular shell, four ASP.NET Core services, SQLite / LocalDB / SQL Server, docker compose, API contracts, Swagger | Done |
| 3. Tenant management | Registration, verification, administration, tenant context, isolation, authN/authZ | Done |
| 4. Workflow and products | Approval workflow, provisioning, plans and subscriptions, product CRUD, dashboards | Done |
| 5. Azure deployment | Bicep for all resources, containers, APIM, SQL, Service Bus, Key Vault, monitoring | Templates written and compiled; **not yet deployed to a subscription** |
| 6. Azure DevOps | CI and CD YAML with templates, environments, approvals | Written; **not yet run in Azure DevOps** |
| 7. Validation | Two tenants registered, approved, provisioned, used and proven isolated | Automated locally (xUnit end-to-end test + `scripts/e2e-onboarding.ps1`); the same script runs as the CD smoke test |

## What has been verified

* 60 backend tests (unit, API integration, authorization, tenant isolation, workflow, outbox retry/dead-letter, end-to-end onboarding across all four services).
* 11 Angular unit tests and a clean production build.
* The live two-tenant scenario (19 checks) against the four services running locally on SQLite and on SQL Server LocalDB.
* A browser walkthrough of the registration wizard, approval, tenant dashboard, products, subscription, users, settings, inbox and dark theme.
* EF Core migrations applied to SQL Server.
* Bicep templates and parameter files compile with no warnings.

## Known limitations (by design for a prototype)

* Emails are written to the log (`LogEmailSender`). Swap in Azure Communication Services Email for real delivery.
* Payments are simulated; a plan change activates immediately.
* Entra ID mode is implemented but has not been exercised against a real Entra tenant in this repository's tests.
* No private networking (see 07-azure-deployment.md §7.6 for the upgrade path).
* No visual workflow designer; definitions are JSON.
* A user belongs to exactly one tenant.

## Suggested next steps

1. Deploy `dev` with the CD pipeline and run the smoke test against APIM.
2. Configure Entra app registrations and switch prod to `Auth:Mode=Entra`.
3. Add Playwright UI tests to CI (a walkthrough script already exercises the main screens locally).
4. Add real email delivery (Azure Communication Services).
5. Add a generic `WorkflowCompleted` event and a second workflow, such as product publication approval.
