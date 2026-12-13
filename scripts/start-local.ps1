<#
.SYNOPSIS
  Starts the four services and the Angular app locally.
.PARAMETER Database
  Sqlite (default, nothing to install), LocalDb (SQL Server Express LocalDB on Windows) or SqlServer (docker compose SQL Server on localhost:1433).
#>
param(
  [ValidateSet('Sqlite', 'LocalDb', 'SqlServer')] [string] $Database = 'Sqlite',
  [switch] $SkipFrontend
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$data = Join-Path $root '.data'
New-Item -ItemType Directory -Force $data | Out-Null

$services = @(
  @{ Name = 'identity'; Dir = 'Identity'; Port = 5101 },
  @{ Name = 'tenant';   Dir = 'Tenant';   Port = 5102 },
  @{ Name = 'product';  Dir = 'Product';  Port = 5103 },
  @{ Name = 'workflow'; Dir = 'Workflow'; Port = 5104 }
)

dotnet build "$root/src/backend/ProductHub.slnx" --nologo -v q | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Backend build failed' }

foreach ($s in $services) {
  $proj = "$root/src/backend/Services/$($s.Dir)/ProductHub.$($s.Dir).Api"
  $env:ASPNETCORE_URLS = "http://localhost:$($s.Port)"
  $env:ASPNETCORE_ENVIRONMENT = 'Development'
  $env:Database__Provider = if ($Database -eq 'Sqlite') { 'Sqlite' } else { 'SqlServer' }
  switch ($Database) {
    'Sqlite'  { $env:ConnectionStrings__Default = "Data Source=$data/$($s.Name).db" }
    'LocalDb' { $env:ConnectionStrings__Default = 'Server=(localdb)\MSSQLLocalDB;Database=ProductHub;Trusted_Connection=True;TrustServerCertificate=True' }
    default   { Remove-Item Env:ConnectionStrings__Default -ErrorAction SilentlyContinue }
  }
  $env:Storage__LocalPath = "$data/files"
  $dq = [char]34
  $argLine = "run --no-build --project $dq$proj$dq"
  Start-Process dotnet -ArgumentList $argLine -WindowStyle Minimized -RedirectStandardOutput "$data/$($s.Name).log" -RedirectStandardError "$data/$($s.Name).err.log"
  Write-Host "Started $($s.Name) on http://localhost:$($s.Port)"
}

if (-not $SkipFrontend) {
  Push-Location "$root/src/frontend"
  if (-not (Test-Path node_modules)) { npm install --legacy-peer-deps }
  Write-Host 'Starting Angular on http://localhost:4200 (Ctrl+C stops the frontend; services keep running, stop them with scripts/stop-local.ps1)'
  npm start
  Pop-Location
}


