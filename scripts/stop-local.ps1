Get-CimInstance Win32_Process -Filter "Name = 'dotnet.exe'" |
  Where-Object { $_.CommandLine -match 'ProductHub\.(Identity|Tenant|Product|Workflow)\.Api' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force; "Stopped PID $($_.ProcessId)" }
