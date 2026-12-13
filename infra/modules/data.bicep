// Shared data plane: SQL (serverless, auto-pause), Service Bus (topic + subscriptions with dead-lettering),
// Blob Storage (tenant files), Key Vault (secrets), App Configuration (settings).
@minLength(5)
param name string
param location string
param tags object
param identityPrincipalId string
@description('Entra group (object id) that administers SQL. Add the app managed identity and the pipeline service principal to it.')
param sqlAdminGroupObjectId string
param sqlAdminGroupName string
@description('Serverless auto-pause delay in minutes (-1 disables). 60 is the minimum.')
param sqlAutoPauseMinutes int = 60
param sqlMaxVCores int = 1
@description('Use the Azure SQL free offer (100,000 vCore-seconds + 32 GB per month, one database per subscription).')
param sqlUseFreeLimit bool = false
@secure()
param jwtSigningKey string
@secure()
param internalKey string
param services array

var compact = toLower(replace(name, '-', ''))

// ---------- Azure SQL (Entra-only authentication) ----------
resource sql 'Microsoft.Sql/servers@2023-08-01-preview' = {
  name: 'sql-${name}'
  location: location
  tags: tags
  properties: {
    minimalTlsVersion: '1.2'
    publicNetworkAccess: 'Enabled'
    administrators: {
      administratorType: 'ActiveDirectory'
      azureADOnlyAuthentication: true
      login: sqlAdminGroupName
      sid: sqlAdminGroupObjectId
      tenantId: subscription().tenantId
      principalType: 'Group'
    }
  }
}

resource sqlAllowAzure 'Microsoft.Sql/servers/firewallRules@2023-08-01-preview' = {
  parent: sql
  name: 'AllowAzureServices'
  properties: { startIpAddress: '0.0.0.0', endIpAddress: '0.0.0.0' }
}

resource db 'Microsoft.Sql/servers/databases@2023-08-01-preview' = {
  parent: sql
  name: 'producthub'
  location: location
  tags: tags
  sku: { name: 'GP_S_Gen5', tier: 'GeneralPurpose', family: 'Gen5', capacity: sqlMaxVCores }
  properties: {
    autoPauseDelay: sqlAutoPauseMinutes
    minCapacity: json('0.5')
    maxSizeBytes: 2147483648
    zoneRedundant: false
    requestedBackupStorageRedundancy: 'Local'
    useFreeLimit: sqlUseFreeLimit
    freeLimitExhaustionBehavior: sqlUseFreeLimit ? 'AutoPause' : null
  }
}

// ---------- Service Bus: one topic, one subscription per service ----------
resource sb 'Microsoft.ServiceBus/namespaces@2022-10-01-preview' = {
  name: 'sb-${name}'
  location: location
  tags: tags
  sku: { name: 'Standard', tier: 'Standard' } // topics need Standard
  properties: { disableLocalAuth: true, minimumTlsVersion: '1.2' }
}

resource topic 'Microsoft.ServiceBus/namespaces/topics@2022-10-01-preview' = {
  parent: sb
  name: 'events'
  properties: {
    requiresDuplicateDetection: true
    duplicateDetectionHistoryTimeWindow: 'PT10M'
    defaultMessageTimeToLive: 'P7D'
  }
}

resource subs 'Microsoft.ServiceBus/namespaces/topics/subscriptions@2022-10-01-preview' = [for s in services: {
  parent: topic
  name: s.name
  properties: {
    maxDeliveryCount: 5                       // then the message moves to the dead-letter queue
    lockDuration: 'PT1M'
    deadLetteringOnMessageExpiration: true
    deadLetteringOnFilterEvaluationExceptions: true
  }
}]

// ---------- Storage (tenant files; paths are partitioned by tenant id) ----------
resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  #disable-next-line BCP334
  name: 'st${take(compact, 22)}'
  location: location
  tags: tags
  sku: { name: 'Standard_LRS' }
  kind: 'StorageV2'
  properties: {
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
  }
}

resource blob 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: storage
  name: 'default'
}

resource container 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blob
  name: 'tenant-files'
  properties: { publicAccess: 'None' }
}

// ---------- Key Vault (RBAC) ----------
resource kv 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: 'kv-${take(name, 21)}'
  location: location
  tags: tags
  properties: {
    tenantId: subscription().tenantId
    sku: { family: 'A', name: 'standard' }
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: 7
  }
}

resource jwtSecret 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: kv
  name: 'jwt-signing-key'
  properties: { value: jwtSigningKey }
}

resource internalSecret 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: kv
  name: 'internal-key'
  properties: { value: internalKey }
}

// ---------- App Configuration (Free tier) ----------
resource appConfig 'Microsoft.AppConfiguration/configurationStores@2023-03-01' = {
  name: 'appcs-${name}'
  location: location
  tags: tags
  sku: { name: 'free' }
  properties: { disableLocalAuth: true }
}

// ---------- RBAC for the shared user-assigned identity ----------
var roles = {
  acrPull: '7f951dda-4ed3-4680-a7ca-43fe172d538d'
  sbDataOwner: '090c5cfd-751d-490a-894a-3ce6f1109419'
  blobContributor: 'ba92f5b4-2d11-453d-a403-e96b0029c9fe'
  kvSecretsUser: '4633458b-17de-408a-b874-0445c86b69e6'
  appConfigReader: '516239f1-63e1-4d78-a4de-a74fb236a071'
}

resource raSb 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: sb
  name: guid(sb.id, identityPrincipalId, roles.sbDataOwner)
  properties: { principalId: identityPrincipalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.sbDataOwner) }
}
resource raBlob 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: storage
  name: guid(storage.id, identityPrincipalId, roles.blobContributor)
  properties: { principalId: identityPrincipalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.blobContributor) }
}
resource raKv 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: kv
  name: guid(kv.id, identityPrincipalId, roles.kvSecretsUser)
  properties: { principalId: identityPrincipalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.kvSecretsUser) }
}
resource raAppCfg 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: appConfig
  name: guid(appConfig.id, identityPrincipalId, roles.appConfigReader)
  properties: { principalId: identityPrincipalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.appConfigReader) }
}

output sqlServerFqdn string = sql.properties.fullyQualifiedDomainName
output sqlDatabaseName string = db.name
output serviceBusNamespace string = '${sb.name}.servicebus.windows.net'
output blobEndpoint string = storage.properties.primaryEndpoints.blob
output keyVaultUri string = kv.properties.vaultUri
output keyVaultName string = kv.name
output appConfigEndpoint string = appConfig.properties.endpoint
output appConfigName string = appConfig.name




