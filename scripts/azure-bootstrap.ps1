<#
.SYNOPSIS
  One-time Azure setup for ProductHub: shared registry, SQL admin group and resource groups.
  Run with an account that can create resource groups and Entra groups. Review before running.
.EXAMPLE
  ./scripts/azure-bootstrap.ps1 -Location westeurope -PipelineSpObjectId <object id of the Azure DevOps service connection principal>
#>
param(
  [string] $Location = 'westeurope',
  [string] $SharedResourceGroup = 'rg-producthub-shared',
  [string] $SqlAdminGroupName = 'sg-producthub-sql-admins',
  [string] $PipelineSpObjectId = ''
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent

Write-Host "Subscription: $(az account show --query name -o tsv)"

az group create -n $SharedResourceGroup -l $Location --tags workload=producthub environment=shared -o none
$acr = az deployment group create -g $SharedResourceGroup -f "$root/infra/shared.bicep" --query properties.outputs.acrName.value -o tsv
Write-Host "Shared registry: $acr"

$groupId = az ad group list --display-name $SqlAdminGroupName --query "[0].id" -o tsv
if (-not $groupId) {
  $groupId = az ad group create --display-name $SqlAdminGroupName --mail-nickname $SqlAdminGroupName --query id -o tsv
  Write-Host "Created Entra group $SqlAdminGroupName ($groupId)"
}
$me = az ad signed-in-user show --query id -o tsv 2>$null
if ($me) { az ad group member add --group $groupId --member-id $me 2>$null; Write-Host 'Added you to the SQL admin group (for local tooling).' }
if ($PipelineSpObjectId) {
  az ad group member add --group $groupId --member-id $PipelineSpObjectId 2>$null
  # The pipeline also pushes images and writes App Configuration keys.
  $acrId = az acr show -n $acr --query id -o tsv
  az role assignment create --assignee-object-id $PipelineSpObjectId --assignee-principal-type ServicePrincipal --role AcrPush --scope $acrId -o none
  Write-Host 'Pipeline principal: SQL admin group member + AcrPush on the shared registry.'
}

Write-Host @"

Next steps
  1. Azure DevOps > Library: create variable groups 'producthub-dev' and 'producthub-prod' with
       ACR_NAME=$acr  SQL_ADMIN_GROUP_ID=$groupId  SQL_ADMIN_GROUP_NAME=$SqlAdminGroupName
       PUBLISHER_EMAIL=<you>  ALERT_EMAIL=<you>  JWT_SIGNING_KEY=<random 48+ chars, secret>  INTERNAL_KEY=<random, secret>
  2. Grant the pipeline principal 'Contributor' + 'User Access Administrator' (role assignments in Bicep) on
     rg-producthub-dev / rg-producthub-prod, and 'App Configuration Data Owner' on each App Configuration store after the first deploy.
  3. Create Environments 'producthub-dev' and 'producthub-prod'; add an approval check on prod.
  4. Run pipelines/ci.yml, then pipelines/cd.yml (see docs/07-azure-deployment.md).
"@
