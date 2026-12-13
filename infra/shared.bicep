// Shared resources used by every environment: one container registry (CI pushes once, dev and prod pull the same image).
//   az group create -n rg-producthub-shared -l westeurope
//   az deployment group create -g rg-producthub-shared -f infra/shared.bicep
param location string = resourceGroup().location
param acrName string = 'acrproducthub${uniqueString(resourceGroup().id)}'

resource acr 'Microsoft.ContainerRegistry/registries@2023-07-01' = {
  name: acrName
  location: location
  tags: { workload: 'producthub', environment: 'shared', 'managed-by': 'bicep' }
  sku: { name: 'Basic' }
  properties: { adminUserEnabled: false }
}

output acrName string = acr.name
output acrLoginServer string = acr.properties.loginServer
