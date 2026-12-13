// Container Apps environment (consumption, scale-to-zero) and the four microservices.
param name string
param location string
param tags object
param logAnalyticsName string
param identityId string
param identityClientId string
param acrLoginServer string
param imageTag string
param services array
param minReplicas int
param maxReplicas int
param settings object
@secure()
param jwtSecretUri string
@secure()
param internalKeySecretUri string

resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' existing = {
  name: logAnalyticsName
}

resource env 'Microsoft.App/managedEnvironments@2025-01-01' = {
  name: 'cae-${name}'
  location: location
  tags: tags
  properties: {
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: { customerId: logs.properties.customerId, sharedKey: logs.listKeys().primarySharedKey }
    }
    workloadProfiles: [ { name: 'Consumption', workloadProfileType: 'Consumption' } ]
  }
}

var identityUrl = 'https://ca-identity-${name}.${env.properties.defaultDomain}'

resource apps 'Microsoft.App/containerApps@2025-01-01' = [for s in services: {
  name: 'ca-${s.name}-${name}'
  location: location
  tags: union(tags, { service: s.name })
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${identityId}': {} } }
  properties: {
    environmentId: env.id
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: { external: true, targetPort: 8080, transport: 'auto', allowInsecure: false }
      registries: [ { server: acrLoginServer, identity: identityId } ]
      secrets: [
        { name: 'jwt-signing-key', keyVaultUrl: jwtSecretUri, identity: identityId }
        { name: 'internal-key', keyVaultUrl: internalKeySecretUri, identity: identityId }
      ]
    }
    template: {
      containers: [
        {
          name: s.name
          image: '${acrLoginServer}/producthub-${s.name}:${imageTag}'
          resources: { cpu: json('0.25'), memory: '0.5Gi' }
          env: [
            { name: 'ASPNETCORE_ENVIRONMENT', value: 'Production' }
            { name: 'AZURE_CLIENT_ID', value: identityClientId }
            { name: 'ConnectionStrings__Default', value: settings.sqlConnectionString }
            { name: 'Database__AutoMigrate', value: 'false' }
            { name: 'Messaging__Provider', value: 'ServiceBus' }
            { name: 'Messaging__ServiceBusNamespace', value: settings.serviceBusNamespace }
            { name: 'Messaging__InternalKey', secretRef: 'internal-key' }
            { name: 'Auth__Mode', value: settings.authMode }
            { name: 'Auth__Dev__SigningKey', secretRef: 'jwt-signing-key' }
            { name: 'Auth__Entra__TenantId', value: settings.entraTenantId }
            { name: 'Auth__Entra__Audience', value: settings.entraAudience }
            { name: 'Auth__Entra__SpaClientId', value: settings.entraSpaClientId }
            { name: 'Auth__Entra__ApiScope', value: settings.entraApiScope }
            { name: 'Services__Identity', value: identityUrl }
            { name: 'APPLICATIONINSIGHTS_CONNECTION_STRING', value: settings.appInsightsConnectionString }
            { name: 'OTEL_SERVICE_NAME', value: s.name }
            { name: 'AppConfig__Endpoint', value: settings.appConfigEndpoint }
            { name: 'Storage__BlobEndpoint', value: settings.blobEndpoint }
            { name: 'Cors__Origins__0', value: settings.webOrigin }
            { name: 'Web__BaseUrl', value: settings.webOrigin }
            { name: 'Dev__ExposeVerificationToken', value: string(settings.exposeVerificationToken) }
          ]
          probes: [
            { type: 'Liveness', httpGet: { path: '/health/live', port: 8080 }, initialDelaySeconds: 10, periodSeconds: 30 }
            { type: 'Readiness', httpGet: { path: '/health/ready', port: 8080 }, initialDelaySeconds: 5, periodSeconds: 15, failureThreshold: 6 }
          ]
        }
      ]
      scale: {
        minReplicas: minReplicas
        maxReplicas: maxReplicas
        rules: [
          { name: 'http', http: { metadata: { concurrentRequests: '50' } } }
          {
            // wake the service up when events are waiting on its subscription (scale-to-zero safe)
            name: 'events'
            custom: {
              type: 'azure-servicebus'
              identity: identityId
              metadata: { namespace: split(settings.serviceBusNamespace, '.')[0], topicName: 'events', subscriptionName: s.name, messageCount: '5' }
            }
          }
        ]
      }
    }
  }
}]

output environmentDomain string = env.properties.defaultDomain
output serviceUrls array = [for (s, i) in services: { name: s.name, url: 'https://${apps[i].properties.configuration.ingress.fqdn}' }]

