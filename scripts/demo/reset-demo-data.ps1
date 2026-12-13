Set-Location 'c:\Samples\MultiTenant SaaS Product Hub'
& ./scripts/stop-local.ps1 | Out-Null
Start-Sleep 2
Get-ChildItem .data -Filter *.db* | Remove-Item -Force
Remove-Item .data/files -Recurse -Force -ErrorAction SilentlyContinue
& ./scripts/start-local.ps1 -SkipFrontend | Out-Null
for($i=0;$i -lt 40;$i++){ $up = 0; foreach($p in 5101,5102,5103,5104){ try { $null = Invoke-WebRequest "http://localhost:$p/health/live" -UseBasicParsing -TimeoutSec 2; $up++ } catch {} }; if($up -eq 4){ break }; Start-Sleep 2 }
"services up: $up"
