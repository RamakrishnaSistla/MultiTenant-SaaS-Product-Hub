# 8. Estimated Azure costs and savings

These are list-price estimates (USD per month, West Europe, pay-as-you-go) for **prototype traffic**: a few users and a few thousand requests per day. Prices change, so confirm with the [Azure pricing calculator](https://azure.microsoft.com/pricing/calculator/) before relying on them.

| Resource | Dev | Prod | Notes |
|---|---|---|---|
| Container Apps (4 apps) | ~0–5 | ~70–80 | Dev scales to zero; the monthly free grant (180k vCPU-s, 360k GiB-s) covers light use. Prod keeps 1 replica × 0.25 vCPU / 0.5 GiB per app always on. |
| API Management Consumption | ~0 | ~0 | First 1M calls per month are free, then about 3.50 per million. |
| Azure SQL serverless | 0 (free offer) | ~5–40 | Billed per vCore-second while active; auto-pause after 60 min idle. Always-on (`sqlAutoPauseMinutes=-1`) at 0.5 vCore is about 190. |
| Service Bus Standard | ~10 | ~10 | Base charge per namespace; topics require Standard. |
| Container Registry Basic (shared) | ~5 (shared) | – | One registry for both environments. |
| Storage, Key Vault, App Configuration Free | <1 | <1 | |
| Log Analytics / App Insights | ~0–3 | ~0–10 | First 5 GB per month per billing account free; daily caps of 1 GB (dev) and 5 GB (prod) prevent surprises. |
| Static Web Apps Free | 0 | 0 | |
| **Total** | **~15–25** | **~90–140** | |

## What to stop, scale down or delete

| Action | Saves | How |
|---|---|---|
| Delete the dev environment when not learning | everything except the shared ACR | `az group delete -n rg-producthub-dev`. The next CD run recreates it. |
| Scale prod to zero between sessions | ~70 | `az containerapp update -n ca-<svc>-producthub-prod -g rg-producthub-prod --min-replicas 0` (or set `minReplicas` to 0 in `main.bicep`). |
| Stop a container app entirely | its compute | `az containerapp revision deactivate` / scale max to 0. |
| Keep SQL auto-pause on | ~150+ | Default. The first request after a pause waits about a minute; EF retry-on-failure covers it. |
| Use one environment only | ~10 (Service Bus) + duplicates | Deploy only `dev` while learning. |
| Lower log retention / sampling | ingestion | `retentionDays`, `dailyQuotaGb`, App Insights `SamplingPercentage` in `monitoring.bicep`. |
| Purge old images | ACR storage | `az acr run --cmd "acr purge --filter 'producthub-.*:.*' --ago 14d --untagged" /dev/null`. |

Cannot be paused: the Service Bus namespace (fixed base charge) and the APIM instance (free when idle anyway). Delete the resource group to stop all charges.

Set a **budget alert** on each resource group (Cost Management → Budgets, for example 30 USD for dev) to get an email before costs drift.
