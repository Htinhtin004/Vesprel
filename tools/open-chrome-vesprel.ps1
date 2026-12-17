# Windows: open https://vesprel.com in a separate Chrome (or Edge) window served by this laptop.
# Start the server first (Git Bash: npm run start:vesprel.com, or see README).
$Port = if ($env:PORT) { $env:PORT } else { "8443" }
$Rules = "MAP vesprel.com 127.0.0.1:$Port,MAP www.vesprel.com 127.0.0.1:$Port"
$Profile = Join-Path $env:TEMP "vesprel-demo-chrome"
$Candidates = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe")
$Exe = $Candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $Exe) { Write-Error "Chrome or Edge not found"; exit 1 }
Start-Process $Exe -ArgumentList "--user-data-dir=`"$Profile`"", "--host-resolver-rules=`"$Rules`"", "--no-proxy-server", "--no-first-run", "https://vesprel.com/"
