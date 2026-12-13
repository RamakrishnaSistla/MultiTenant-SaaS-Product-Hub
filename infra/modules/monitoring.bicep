// Observability: one Log Analytics workspace + workspace-based Application Insights shared by all services.
param name string
param location string
param tags object
@description('Daily ingestion cap in GB (cost guard). -1 = unlimited.')
param dailyQuotaGb int = 1
param retentionDays int = 30

resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: 'log-${name}'
  location: location
  tags: tags
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: retentionDays
    workspaceCapping: { dailyQuotaGb: dailyQuotaGb }
  }
}

resource appi 'Microsoft.Insights/components@2020-02-02' = {
  name: 'appi-${name}'
  location: location
  tags: tags
  kind: 'web'
  properties: {
    Application_Type: 'web'
    WorkspaceResourceId: logs.id
    SamplingPercentage: 50
  }
}

output logAnalyticsId string = logs.id
output logAnalyticsName string = logs.name
output appInsightsId string = appi.id
output appInsightsConnectionString string = appi.properties.ConnectionString
