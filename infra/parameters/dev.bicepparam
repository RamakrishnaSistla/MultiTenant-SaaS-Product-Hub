using '../main.bicep'

param environmentName = 'dev'
param location = 'westeurope'
param staticWebAppLocation = 'westeurope'
param acrName = readEnvironmentVariable('ACR_NAME', 'acrproducthub')
param imageTag = readEnvironmentVariable('IMAGE_TAG', 'latest')
param sqlAdminGroupObjectId = readEnvironmentVariable('SQL_ADMIN_GROUP_ID', '00000000-0000-0000-0000-000000000000')
param sqlAdminGroupName = readEnvironmentVariable('SQL_ADMIN_GROUP_NAME', 'sg-producthub-sql-admins')
param jwtSigningKey = readEnvironmentVariable('JWT_SIGNING_KEY', '')
param internalKey = readEnvironmentVariable('INTERNAL_KEY', '')
param authMode = 'Dev'
param publisherEmail = readEnvironmentVariable('PUBLISHER_EMAIL', 'owner@example.com')
param alertEmail = readEnvironmentVariable('ALERT_EMAIL', '')
param exposeVerificationToken = true
param deployApps = bool(readEnvironmentVariable('DEPLOY_APPS', 'true'))

param sqlUseFreeLimit = true
param sqlAutoPauseMinutes = 60

