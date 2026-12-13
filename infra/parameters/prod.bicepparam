using '../main.bicep'

param environmentName = 'prod'
param location = 'westeurope'
param staticWebAppLocation = 'westeurope'
param acrName = readEnvironmentVariable('ACR_NAME', 'acrproducthub')
param imageTag = readEnvironmentVariable('IMAGE_TAG', 'latest')
param sqlAdminGroupObjectId = readEnvironmentVariable('SQL_ADMIN_GROUP_ID', '00000000-0000-0000-0000-000000000000')
param sqlAdminGroupName = readEnvironmentVariable('SQL_ADMIN_GROUP_NAME', 'sg-producthub-sql-admins')
param jwtSigningKey = readEnvironmentVariable('JWT_SIGNING_KEY', '')
param internalKey = readEnvironmentVariable('INTERNAL_KEY', '')
// Production uses Microsoft Entra ID. Fill these from your app registrations (see docs/05-security.md).
param authMode = 'Entra'
param entraTenantId = readEnvironmentVariable('ENTRA_TENANT_ID', '')
param entraAudience = readEnvironmentVariable('ENTRA_API_AUDIENCE', '')
param entraSpaClientId = readEnvironmentVariable('ENTRA_SPA_CLIENT_ID', '')
param entraApiScope = readEnvironmentVariable('ENTRA_API_SCOPE', '')
param publisherEmail = readEnvironmentVariable('PUBLISHER_EMAIL', 'owner@example.com')
param alertEmail = readEnvironmentVariable('ALERT_EMAIL', '')
param exposeVerificationToken = false
param deployApps = bool(readEnvironmentVariable('DEPLOY_APPS', 'true'))

// Auto-pause keeps the prototype cheap; set -1 for always-on (no ~1 minute resume delay).
param sqlAutoPauseMinutes = 60

