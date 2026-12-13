// MultiTenant SaaS Product Hub - complete Azure environment (resource-group scope).
//   az deployment group create -g rg-producthub-dev -f infra/main.bicep -p infra/parameters/dev.bicepparam
targetScope = 'resourceGroup'

@allowed([ 'dev', 'prod' ])
param environmentName string
param location string = resourceGroup().location
@description('Static Web Apps is only offered in some regions.')
param staticWebAppLocation string = 'westeurope'
@minLength(3)
param workload string = 'producthub'
param imageTag string = 'latest'

@description('Shared container registry (see infra/shared.bicep).')
param acrName string
param acrResourceGroup string = 'rg-producthub-shared'

@description('Entra group that administers Azure SQL; add the app identity and the pipeline service principal as members.')
param sqlAdminGroupObjectId string
param sqlAdminGroupName string

@secure()
param jwtSigningKey string
@secure()
param internalKey string

@allowed([ 'Dev', 'Entra' ])
param authMode string = 'Dev'
param entraTenantId string = ''
param entraAudience string = ''
param entraSpaClientId string = ''
param entraApiScope string = ''

param publisherEmail string
param publisherName string = 'ProductHub'
param alertEmail string = ''

@description('Development convenience: returns email verification tokens in API responses. Never enable in production.')
param exposeVerificationToken bool = false

@description('SQL serverless auto-pause delay in minutes; -1 keeps the database always on (about USD 190/month at 0.5 vCore).')
param sqlAutoPauseMinutes int = 60
@description('Azure SQL free offer: one database per subscription. Recommended for dev.')
param sqlUseFreeLimit bool = false

@description('Set to false on the very first deployment before images have been pushed to the registry.')
param deployApps bool = true

var name = '${workload}-${environmentName}'
var isProd = environmentName == 'prod'
var tags = { workload: workload, environment: environmentName, 'cost-center': 'learning', 'managed-by': 'bicep' }
var services = [ { name: 'identity' }, { name: 'tenant' }, { name: 'product' }, { name: 'workflow' } ]

resource uami 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'id-${name}'
  location: location
  tags: tags
}

module monitoring 'modules/monitoring.bicep' = {
  name: 'monitoring'
  params: { name: name, location: location, tags: tags, dailyQuotaGb: isProd ? 5 : 1, retentionDays: 30 }
}

module acrPull 'modules/acr-pull.bicep' = {
  name: 'acr-pull-${environmentName}'
  scope: resourceGroup(acrResourceGroup)
  params: { acrName: acrName, principalId: uami.properties.principalId }
}

module data 'modules/data.bicep' = {
  name: 'data'
  params: {
    name: name
    location: location
    tags: tags
    identityPrincipalId: uami.properties.principalId
    sqlAdminGroupObjectId: sqlAdminGroupObjectId
    sqlAdminGroupName: sqlAdminGroupName
    sqlAutoPauseMinutes: sqlAutoPauseMinutes
    sqlMaxVCores: isProd ? 2 : 1
    sqlUseFreeLimit: sqlUseFreeLimit
    jwtSigningKey: jwtSigningKey
    internalKey: internalKey
    services: services
  }
}

resource swa 'Microsoft.Web/staticSites@2023-12-01' = {
  name: 'swa-${name}'
  location: staticWebAppLocation
  tags: tags
  sku: { name: 'Free', tier: 'Free' }
  properties: {}
}

var webOrigin = 'https://${swa.properties.defaultHostname}'

module apps 'modules/containerapps.bicep' = if (deployApps) {
  name: 'containerapps'
  params: {
    name: name
    location: location
    tags: tags
    logAnalyticsName: monitoring.outputs.logAnalyticsName
    identityId: uami.id
    identityClientId: uami.properties.clientId
    acrLoginServer: acrPull.outputs.loginServer
    imageTag: imageTag
    services: services
    minReplicas: isProd ? 1 : 0
    maxReplicas: isProd ? 5 : 2
    jwtSecretUri: '${data.outputs.keyVaultUri}secrets/jwt-signing-key'
    internalKeySecretUri: '${data.outputs.keyVaultUri}secrets/internal-key'
    settings: {
      sqlConnectionString: 'Server=tcp:${data.outputs.sqlServerFqdn},1433;Database=${data.outputs.sqlDatabaseName};Authentication=Active Directory Managed Identity;User Id=${uami.properties.clientId};Encrypt=True;Connect Timeout=60'
      serviceBusNamespace: data.outputs.serviceBusNamespace
      authMode: authMode
      entraTenantId: entraTenantId
      entraAudience: entraAudience
      entraSpaClientId: entraSpaClientId
      entraApiScope: entraApiScope
      appInsightsConnectionString: monitoring.outputs.appInsightsConnectionString
      appConfigEndpoint: data.outputs.appConfigEndpoint
      blobEndpoint: data.outputs.blobEndpoint
      webOrigin: webOrigin
      exposeVerificationToken: exposeVerificationToken && !isProd
    }
  }
}

module apim 'modules/apim.bicep' = if (deployApps) {
  name: 'apim'
  params: {
    name: name
    location: location
    tags: tags
    publisherEmail: publisherEmail
    publisherName: publisherName
    appInsightsId: monitoring.outputs.appInsightsId
    appInsightsConnectionString: monitoring.outputs.appInsightsConnectionString
    webOrigin: webOrigin
    backends: {
      identity: apps!.outputs.serviceUrls[0].url
      tenant: apps!.outputs.serviceUrls[1].url
      product: apps!.outputs.serviceUrls[2].url
      workflow: apps!.outputs.serviceUrls[3].url
    }
  }
}

module alerts 'modules/alerts.bicep' = {
  name: 'alerts'
  params: {
    name: name
    tags: tags
    appInsightsId: monitoring.outputs.appInsightsId
    serviceBusNamespaceName: 'sb-${name}'
    alertEmail: alertEmail
  }
  dependsOn: [ data ]
}

output acrLoginServer string = acrPull.outputs.loginServer
output sqlServerFqdn string = data.outputs.sqlServerFqdn
output sqlDatabaseName string = data.outputs.sqlDatabaseName
output appConfigName string = data.outputs.appConfigName
output keyVaultName string = data.outputs.keyVaultName
output identityClientId string = uami.properties.clientId
output identityPrincipalId string = uami.properties.principalId
output staticWebAppName string = swa.name
output webUrl string = webOrigin
output apiGatewayUrl string = deployApps ? apim!.outputs.gatewayUrl : ''
output serviceUrls array = deployApps ? apps!.outputs.serviceUrls : []




