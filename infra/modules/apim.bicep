// Azure API Management (Consumption tier) as the single public API gateway for the SPA.
param name string
param location string
param tags object
param publisherEmail string
param publisherName string
param appInsightsId string
@secure()
param appInsightsConnectionString string
param webOrigin string
@description('Map of route prefix -> backend base URL, e.g. { identity: "https://ca-identity..." }')
param backends object

resource apim 'Microsoft.ApiManagement/service@2023-09-01-preview' = {
  name: 'apim-${name}'
  location: location
  tags: tags
  sku: { name: 'Consumption', capacity: 0 }
  identity: { type: 'SystemAssigned' }
  properties: { publisherEmail: publisherEmail, publisherName: publisherName }
}

resource logger 'Microsoft.ApiManagement/service/loggers@2023-09-01-preview' = {
  parent: apim
  name: 'appinsights'
  properties: {
    loggerType: 'applicationInsights'
    resourceId: appInsightsId
    credentials: { connectionString: appInsightsConnectionString }
  }
}

resource api 'Microsoft.ApiManagement/service/apis@2023-09-01-preview' = {
  parent: apim
  name: 'producthub'
  properties: {
    displayName: 'ProductHub'
    path: 'api'
    protocols: [ 'https' ]
    subscriptionRequired: false // public SPA; every service validates the bearer token itself
    serviceUrl: '${backends.identity}/api'
  }
}

var methods = [ 'GET', 'POST', 'PUT', 'DELETE', 'PATCH' ]
resource ops 'Microsoft.ApiManagement/service/apis/operations@2023-09-01-preview' = [for m in methods: {
  parent: api
  name: 'all-${toLower(m)}'
  properties: { displayName: '${m} /*', method: m, urlTemplate: '/*' }
}]

// Route by first path segment to the owning microservice; block internal endpoints at the edge.
var policy = '''
<policies>
  <inbound>
    <base />
    <cors allow-credentials="false">
      <allowed-origins><origin>{ORIGIN}</origin></allowed-origins>
      <allowed-methods preflight-result-max-age="600"><method>*</method></allowed-methods>
      <allowed-headers><header>*</header></allowed-headers>
    </cors>
    <choose>
      <when condition="@(context.Request.OriginalUrl.Path.Contains(&quot;/internal/&quot;))">
        <return-response><set-status code="404" reason="Not Found" /></return-response>
      </when>
      <when condition="@(context.Request.OriginalUrl.Path.StartsWith(&quot;/api/identity&quot;))"><set-backend-service base-url="{IDENTITY}/api" /></when>
      <when condition="@(context.Request.OriginalUrl.Path.StartsWith(&quot;/api/tenant&quot;))"><set-backend-service base-url="{TENANT}/api" /></when>
      <when condition="@(context.Request.OriginalUrl.Path.StartsWith(&quot;/api/products&quot;))"><set-backend-service base-url="{PRODUCT}/api" /></when>
      <when condition="@(context.Request.OriginalUrl.Path.StartsWith(&quot;/api/workflow&quot;))"><set-backend-service base-url="{WORKFLOW}/api" /></when>
      <otherwise><return-response><set-status code="404" reason="Not Found" /></return-response></otherwise>
    </choose>
    <set-header name="X-Forwarded-Gateway" exists-action="override"><value>apim</value></set-header>
  </inbound>
  <backend><base /></backend>
  <outbound>
    <base />
    <set-header name="X-Powered-By" exists-action="delete" />
    <set-header name="X-Content-Type-Options" exists-action="override"><value>nosniff</value></set-header>
  </outbound>
  <on-error><base /></on-error>
</policies>
'''

resource apiPolicy 'Microsoft.ApiManagement/service/apis/policies@2023-09-01-preview' = {
  parent: api
  name: 'policy'
  properties: {
    format: 'rawxml'
    value: replace(replace(replace(replace(replace(policy, '{ORIGIN}', webOrigin), '{IDENTITY}', backends.identity), '{TENANT}', backends.tenant), '{PRODUCT}', backends.product), '{WORKFLOW}', backends.workflow)
  }
}

resource diag 'Microsoft.ApiManagement/service/apis/diagnostics@2023-09-01-preview' = {
  parent: api
  name: 'applicationinsights'
  properties: {
    loggerId: logger.id
    alwaysLog: 'allErrors'
    sampling: { samplingType: 'fixed', percentage: 25 }
    httpCorrelationProtocol: 'W3C'
  }
}

output gatewayUrl string = apim.properties.gatewayUrl
output name string = apim.name

