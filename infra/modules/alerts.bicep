// Alerts that matter for a prototype: failing requests and messages piling up in dead-letter queues.
param name string
param tags object
param appInsightsId string
param serviceBusNamespaceName string
param alertEmail string

resource ag 'Microsoft.Insights/actionGroups@2023-01-01' = if (!empty(alertEmail)) {
  name: 'ag-${name}'
  location: 'global'
  tags: tags
  properties: {
    groupShortName: take('ph${name}', 12)
    enabled: true
    emailReceivers: [ { name: 'owner', emailAddress: alertEmail, useCommonAlertSchema: true } ]
  }
}

resource sb 'Microsoft.ServiceBus/namespaces@2022-10-01-preview' existing = {
  name: serviceBusNamespaceName
}

resource deadLetters 'Microsoft.Insights/metricAlerts@2018-03-01' = {
  name: 'alert-deadletters-${name}'
  location: 'global'
  tags: tags
  properties: {
    description: 'Integration events are being dead-lettered.'
    severity: 2
    enabled: true
    scopes: [ sb.id ]
    evaluationFrequency: 'PT15M'
    windowSize: 'PT1H'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [ { name: 'dlq', metricName: 'DeadletteredMessages', operator: 'GreaterThan', threshold: 0, timeAggregation: 'Maximum', criterionType: 'StaticThresholdCriterion' } ]
    }
    actions: empty(alertEmail) ? [] : [ { actionGroupId: ag.id } ]
  }
}

resource failures 'Microsoft.Insights/metricAlerts@2018-03-01' = {
  name: 'alert-failures-${name}'
  location: 'global'
  tags: tags
  properties: {
    description: 'More than 10 failed requests in 15 minutes.'
    severity: 2
    enabled: true
    scopes: [ appInsightsId ]
    evaluationFrequency: 'PT5M'
    windowSize: 'PT15M'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [ { name: 'failed', metricName: 'requests/failed', metricNamespace: 'microsoft.insights/components', operator: 'GreaterThan', threshold: 10, timeAggregation: 'Count', criterionType: 'StaticThresholdCriterion' } ]
    }
    actions: empty(alertEmail) ? [] : [ { actionGroupId: ag.id } ]
  }
}


