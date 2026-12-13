# 7. Azure deployment and Azure DevOps

## 7.1 Resources (per environment, `infra/main.bicep`)

| Resource | SKU / setting | Purpose |
|---|---|---|
| Container Apps environment + 4 apps | Consumption, 0.25 vCPU / 0.5 GiB each; dev min 0 / max 2, prod min 1 / max 5; HTTP + Service Bus (KEDA) scale rules | Microservices |
| API Management | Consumption | Public API gateway: routing, CORS, blocks `/internal`, App Insights logging |
| Azure SQL | Serverless GP Gen5, 1 vCore (prod 2), auto-pause 60 min, dev uses the free offer | One database, four schemas |
| Service Bus | Standard; topic `events` + 4 subscriptions (MaxDeliveryCount 5, dead-lettering, duplicate detection) | Integration events |
| Storage | StorageV2 LRS, shared keys disabled, container `tenant-files` | Product images |
| Key Vault | Standard, RBAC | JWT signing key, internal key |
| App Configuration | Free | Shared non-secret settings |
| Log Analytics + Application Insights | daily cap 1 GB (prod 5 GB), 30-day retention | Logs, traces, metrics |
| Static Web App | Free | Angular SPA |
| User-assigned managed identity | – | Identity of all four apps |
| Metric alerts | dead-lettered messages > 0; failed requests > 10 per 15 min | Operations |

Shared (`infra/shared.bicep`, resource group `rg-producthub-shared`): **one Azure Container Registry (Basic)**. CI pushes each image once, and dev and prod deploy the same digest.

## 7.2 First-time setup

1. `az login`, then run `./scripts/azure-bootstrap.ps1 -PipelineSpObjectId <sp-object-id>`. It creates the shared ACR and the Entra group that administers SQL, and grants the pipeline principal AcrPush.
2. In Azure DevOps:
   * Import the repo (Azure Repos).
   * **Service connections**: `sc-producthub-azure` (Azure Resource Manager, workload identity federation) and `sc-producthub-acr` (Docker Registry → the shared ACR).
   * Grant the ARM service principal **Contributor** and **User Access Administrator** on `rg-producthub-dev` and `rg-producthub-prod`, and **Contributor** on `rg-producthub-shared` (role assignments are created by Bicep). After the first deployment, also grant **App Configuration Data Owner** on each App Configuration store.
   * **Variable groups** `producthub-dev` and `producthub-prod`: `ACR_NAME`, `SQL_ADMIN_GROUP_ID`, `SQL_ADMIN_GROUP_NAME`, `PUBLISHER_EMAIL`, `ALERT_EMAIL`, `JWT_SIGNING_KEY` (secret), `INTERNAL_KEY` (secret). Prod also needs `ENTRA_TENANT_ID`, `ENTRA_API_AUDIENCE`, `ENTRA_SPA_CLIENT_ID`, `ENTRA_API_SCOPE`.
   * **Environments** `producthub-dev` and `producthub-prod`. Add an **Approvals** check to prod.
   * Pipelines: `pipelines/ci.yml` (name it `producthub-ci`) and `pipelines/cd.yml`.
3. After the first deployment, make sure the managed identity `id-producthub-<env>` is a member of the SQL admin group. The CD pipeline tries this automatically, which needs Microsoft Graph permission.

## 7.3 Pipelines

**CI (`pipelines/ci.yml`)**: restore; build with analyzers and `-warnaserror` (code analysis); check vulnerable NuGet packages; unit/API/authorization/isolation tests; integration (end-to-end onboarding) tests; publish test results and coverage; Angular unit tests, `npm audit`, production build; Bicep lint/build; EF migration bundles. On `main`, it builds and pushes the four images (tag = build id, plus `latest`).

**CD (`pipelines/cd.yml`)**: triggered by CI on `main`. It runs the *same* template for Dev and Prod (`templates/deploy-environment.yml`) with environment-specific variables (`variables/dev.yml`, `variables/prod.yml`, variable groups):

1. Provision infrastructure (Bicep, `DEPLOY_APPS=false`, so the first run works before any app exists).
2. Apply database migrations (EF bundles, authenticating as the pipeline principal through Entra).
3. Deploy the containers with the new image tag, and configure API Management (Bicep, `DEPLOY_APPS=true`).
4. Configure application settings (App Configuration keys).
5. Deploy the Angular frontend to Static Web Apps, writing `config.json` with the APIM URL.
6. Run smoke tests and health validation (`scripts/e2e-onboarding.ps1`): full two-tenant onboarding in dev, smoke checks in prod.

Prod starts only after Dev succeeds **and** the environment approval is granted.

## 7.4 Manual deployment (without Azure DevOps)

```powershell
$env:ACR_NAME = '<shared acr>'; $env:SQL_ADMIN_GROUP_ID = '<group id>'; $env:SQL_ADMIN_GROUP_NAME = 'sg-producthub-sql-admins'
$env:JWT_SIGNING_KEY = [Convert]::ToBase64String((1..48 | % { Get-Random -Max 256 }))
$env:INTERNAL_KEY = [guid]::NewGuid().ToString('N'); $env:PUBLISHER_EMAIL = 'you@example.com'
$env:IMAGE_TAG = 'v1'

foreach ($s in 'Identity','Tenant','Product','Workflow') {
  az acr build -r $env:ACR_NAME -t "producthub-$($s.ToLower()):$env:IMAGE_TAG" --build-arg SERVICE=$s -f src/backend/Dockerfile src/backend
}
az group create -n rg-producthub-dev -l westeurope
$env:DEPLOY_APPS = 'false'; az deployment group create -g rg-producthub-dev -f infra/main.bicep -p infra/parameters/dev.bicepparam
# run migrations: dotnet dotnet-ef database update --connection "Server=tcp:<sql>.database.windows.net;Database=producthub;Authentication=Active Directory Default" (per service)
$env:DEPLOY_APPS = 'true';  az deployment group create -g rg-producthub-dev -f infra/main.bicep -p infra/parameters/dev.bicepparam
```

Then build the SPA, write `config.json` with the `apiGatewayUrl` output, and deploy it with `swa deploy`.

## 7.5 Monitoring and operations

* **Application Insights**: requests, dependencies (SQL, Service Bus, HTTP) and exceptions from all services, via the Azure Monitor OpenTelemetry distro. It is enabled automatically when `APPLICATIONINSIGHTS_CONNECTION_STRING` is set. APIM logs errors and 25 % of requests into the same resource.
* **Log Analytics**: container console logs (`ContainerAppConsoleLogs_CL`). Useful queries:
  * `ContainerAppConsoleLogs_CL | where Log_s has "dead-lettered"`
  * `requests | summarize count(), avg(duration) by cloud_RoleName, resultCode`
* **Alerts**: dead-letter queue growth and request failures (email when `ALERT_EMAIL` is set).
* **Dead letters**: inspect them in the portal (Service Bus → topic → subscription → Service Bus Explorer → Dead-letter). After fixing the cause, resubmit. Outbox rows that exhausted their retries have `Status = 'Failed'` in `<schema>.OutboxMessages`; set them back to `Pending` to retry.

## 7.6 Private networking (where practical)

Implemented: managed identities everywhere; no keys or SQL passwords; public blob access disabled; local auth disabled on Service Bus, Storage and App Configuration; `/internal` blocked at the edge.

Not implemented, deliberately, for cost: VNet integration and private endpoints. APIM **Consumption** cannot reach a VNet, and each private endpoint costs about USD 7–8 per month. Production-grade path:
1. Container Apps environment with VNet integration and `internal` ingress.
2. APIM StandardV2 (or Premium) with VNet integration as the only public entry point.
3. Private endpoints for SQL, Service Bus (Premium tier), Storage and Key Vault, with private DNS zones; disable public network access on each.
