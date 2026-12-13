// Grants an environment's managed identity pull access to the shared registry (deployed into the shared resource group).
param acrName string
param principalId string

resource acr 'Microsoft.ContainerRegistry/registries@2023-07-01' existing = {
  name: acrName
}

var acrPull = '7f951dda-4ed3-4680-a7ca-43fe172d538d'

resource ra 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: acr
  name: guid(acr.id, principalId, acrPull)
  properties: { principalId: principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', acrPull) }
}

output loginServer string = acr.properties.loginServer
