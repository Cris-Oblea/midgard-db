# Screenshot of the page in headless Edge, for checking UI changes. Output in tools/out/ (not in git).
#   powershell -File tools/shot.ps1 -Out builder.png [-Route /lib/items] [-Build build.json] [-Height 2400]
# -Build: a build JSON (as exported by the page) to open as a #b= link. Console errors are printed.
param([string]$Out = "shot.png", [string]$Route = "/builder", [string]$Build = "", [int]$Height = 2400)
$root = Split-Path -Parent $PSScriptRoot
$dir = Join-Path $PSScriptRoot "out"
New-Item -ItemType Directory -Force $dir | Out-Null
$url = "file:///" + ((Join-Path $root "builder\index.html") -replace '\\', '/')
if ($Build) { $b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((Get-Content $Build -Raw).Trim())); $url += "#b=" + $b64 }
else { $url += "#" + $Route }
$edge = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
$log = Join-Path $dir "$Out.log"
Start-Process $edge -ArgumentList "--headless=new", "--disable-gpu", "--no-first-run", "--user-data-dir=$dir\edge", "--window-size=1400,$Height",
  "--virtual-time-budget=6000", "--enable-logging=stderr", "--v=0", "--screenshot=$dir\$Out", $url -Wait -NoNewWindow -RedirectStandardError $log
Select-String -Path $log -Pattern 'Uncaught|TypeError|ReferenceError' | ForEach-Object { $_.Line }
Write-Output "saved $dir\$Out"
