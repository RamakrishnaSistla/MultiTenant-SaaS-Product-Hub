<#
.SYNOPSIS
  Smoke test (health + public APIs + platform login) or full two-tenant onboarding and isolation test against a running environment.
.EXAMPLE
  ./scripts/e2e-onboarding.ps1 -Local                                   # services on localhost:5101-5104
  ./scripts/e2e-onboarding.ps1 -BaseUrl https://apim-xyz.azure-api.net -Mode Smoke
#>
param(
  [string] $BaseUrl = 'http://localhost:4200',
  [switch] $Local,
  [ValidateSet('Smoke', 'Full')] [string] $Mode = 'Full',
  [string] $AdminEmail = 'admin@producthub.local',
  [string] $AdminPassword = 'Admin#12345'
)
$ErrorActionPreference = 'Stop'
$u = if ($Local) { @{ identity = 'http://localhost:5101'; tenant = 'http://localhost:5102'; products = 'http://localhost:5103'; workflow = 'http://localhost:5104' } }
     else { @{ identity = $BaseUrl; tenant = $BaseUrl; products = $BaseUrl; workflow = $BaseUrl } }
$script:fails = 0
$State = @{}
function Check($name, [scriptblock]$test) {
  try { $r = & $test; if ($r -eq $false) { throw 'assertion failed' }; Write-Host "  PASS  $name" -ForegroundColor Green }
  catch { $script:fails++; Write-Host "  FAIL  $name : $($_.Exception.Message)" -ForegroundColor Red }
}
function Api($method, $url, $token, $body) {
  $h = @{}; if ($token) { $h.Authorization = "Bearer $token" }
  $p = @{ Method = $method; Uri = $url; Headers = $h; ContentType = 'application/json' }
  if ($null -ne $body) { $p.Body = ($body | ConvertTo-Json -Depth 8) }
  # Windows PowerShell 5.1 returns JSON arrays as one object; unroll so pipelines behave the same on 5.1 and 7.
  Invoke-RestMethod @p | ForEach-Object { $_ }
}
function Status($method, $url, $token, $body) {
  try { Api $method $url $token $body | Out-Null; 200 } catch { [int]$_.Exception.Response.StatusCode }
}
function WaitFor($what, [scriptblock]$probe, $seconds = 40) {
  $end = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $end) { if (& $probe) { return $true }; Start-Sleep -Milliseconds 700 }
  throw "Timed out waiting for $what"
}

Write-Host "`n== Health ==" -ForegroundColor Cyan
foreach ($s in 'identity', 'tenant', 'products', 'workflow') { Check "$s service healthy" { WaitFor "$s health (cold start)" { try { (Api GET "$($u[$s])/api/$s/health").status -eq 'Healthy' } catch { $false } } 120 } }

Write-Host "`n== Public + platform ==" -ForegroundColor Cyan
Check 'plans are public (free, basic, premium)' { (Api GET "$($u.tenant)/api/tenant/plans").Count -ge 3 }
$platform = $null
$authMode = (Api GET "$($u.identity)/api/identity/auth/config").mode
Write-Host "  auth mode: $authMode"
if ($authMode -eq 'Entra') {
  Check 'local password login is disabled when Entra ID is used' { (Status POST "$($u.identity)/api/identity/auth/login" $null @{ email = 'x@y.z'; password = 'x' }) -eq 404 }
  if ($Mode -eq 'Full') { Write-Host '  Full onboarding needs Dev auth; running smoke checks only.' -ForegroundColor Yellow; $Mode = 'Smoke' }
} else {
Check 'platform admin can sign in' { $State.platform = (Api POST "$($u.identity)/api/identity/auth/login" $null @{ email = $AdminEmail; password = $AdminPassword }).accessToken; [bool]$State.platform }
}
Check 'protected endpoint rejects anonymous calls' { (Status GET "$($u.tenant)/api/tenant/admin/tenants" $null $null) -eq 401 }

if ($Mode -eq 'Full') {
  Write-Host "`n== Onboard two tenants ==" -ForegroundColor Cyan
  $run = Get-Date -Format 'HHmmss'
  function Register($org, $email) {
    $reg = Api POST "$($u.tenant)/api/tenant/registrations" $null @{
      organizationName = $org; organizationType = 'Company'; businessEmail = "info@$($org.ToLower()).test"; phone = '555-0100'; country = 'US'
      addressLine = '1 Main St'; city = 'Seattle'; postalCode = '98101'; adminFirstName = 'Ann'; adminLastName = 'Admin'; adminEmail = $email
      adminPassword = 'Passw0rd!'; planCode = 'free'; acceptTerms = $true }
    if (-not $reg.devVerificationToken) { throw 'Dev:ExposeVerificationToken is disabled; full onboarding needs a dev/test environment.' }
    Api POST "$($u.tenant)/api/tenant/registrations/verify" $null @{ registrationId = $reg.registrationId; token = $reg.devVerificationToken } | Out-Null
    return [string]$reg.registrationId
  }

  Check 'register + verify Contoso' { $State.a = Register "Contoso$run" "ann$run@contoso.test"; [bool]$State.a }
  Check 'register + verify Fabrikam' { $State.b = Register "Fabrikam$run" "bob$run@fabrikam.test"; [bool]$State.b }

  Check 'both approvals reach the platform inbox' {
    WaitFor 'workflow items' { (Api GET "$($u.workflow)/api/workflow/instances/inbox" $State.platform $null | Where-Object { $_.subjectId -in @($State.a, $State.b) }).Count -eq 2 } }
  Check 'platform admin approves both' {
    foreach ($id in $State.a, $State.b) {
      $inst = Api GET "$($u.workflow)/api/workflow/instances/inbox" $State.platform $null | Where-Object { $_.subjectId -eq $id }
      Api POST "$($u.workflow)/api/workflow/instances/$($inst.id)/approve" $State.platform @{ comment = 'e2e' } | Out-Null } }
  Check 'both tenants are provisioned and activated through events' {
    WaitFor 'activation' { foreach ($id in $State.a, $State.b) { if ((Api GET "$($u.tenant)/api/tenant/registrations/$id/status").status -ne 'Completed') { return $false } }; $true } }

  Write-Host "`n== Use and isolate ==" -ForegroundColor Cyan

  Check 'tenant admins sign in (once activation events have propagated)' {
    WaitFor 'tenant admin sign-in' {
      try {
        $State.ta = (Api POST "$($u.identity)/api/identity/auth/login" $null @{ email = "ann$run@contoso.test"; password = 'Passw0rd!' }).accessToken
        $State.tb = (Api POST "$($u.identity)/api/identity/auth/login" $null @{ email = "bob$run@fabrikam.test"; password = 'Passw0rd!' }).accessToken
        [bool]($State.ta -and $State.tb)
      } catch { $false } } }
  Check 'each tenant creates a product' {
    foreach ($t in @(@($State.ta, 'A-1'), @($State.tb, 'B-1'))) {
      $cat = (Api GET "$($u.products)/api/products/categories" $t[0] $null)[0].id
      $p = Api POST "$($u.products)/api/products" $t[0] @{ sku = $t[1]; name = "Product $($t[1])"; description = ''; categoryId = $cat; price = 5; stock = 1; status = 'Active' }
      if ($t[1] -eq 'A-1') { $State.prodA = $p.id } }
    $true }
  Check 'tenant A sees only its own product' { $l = Api GET "$($u.products)/api/products" $State.ta $null; $l.total -eq 1 -and $l.items[0].sku -eq 'A-1' }
  Check 'tenant B cannot read tenant A product by id' { (Status GET "$($u.products)/api/products/$($State.prodA)" $State.tb $null) -eq 404 }
  Check 'tenant B cannot delete tenant A product' { (Status DELETE "$($u.products)/api/products/$($State.prodA)" $State.tb $null) -eq 404 }
  Check 'tenant admin cannot call platform endpoints' { (Status GET "$($u.tenant)/api/tenant/admin/tenants" $State.ta $null) -eq 403 }
  Check 'platform admin cannot browse tenant products' { (Status GET "$($u.products)/api/products" $State.platform $null) -eq 403 }
}

Write-Host ''
if ($script:fails -gt 0) { Write-Host "$script:fails check(s) failed." -ForegroundColor Red; exit 1 }
Write-Host 'All checks passed.' -ForegroundColor Green








