# Upload Robin.ai to your Oracle VM and set it up (or update it).
#
#   .\deploy\deploy.ps1 -Ip 140.238.1.2 -Key C:\Users\you\Downloads\ssh-key.key
#   .\deploy\deploy.ps1 -Ip 140.238.1.2 -Key ...\ssh-key.key -Domain robin.example.com
#
# Your local data folder (keys, media, chats) is NOT uploaded. Paste your API keys in Settings on the server.
param(
  [Parameter(Mandatory = $true)][string]$Ip,
  [Parameter(Mandatory = $true)][string]$Key,
  [string]$User = "ubuntu",
  [string]$Domain = ""
)
$ErrorActionPreference = "Stop"

if (-not (Get-Command ssh -ErrorAction SilentlyContinue)) {
  throw "OpenSSH is missing. Install it: Settings > System > Optional features > OpenSSH Client."
}
$Key = (Resolve-Path $Key).Path
$root = Split-Path $PSScriptRoot -Parent

# OpenSSH refuses keys that other Windows users can read, so limit this key file to you.
icacls $Key /inheritance:r /grant:r "$($env:USERNAME):(R)" | Out-Null

$tgz = Join-Path $env:TEMP "robin-app.tgz"
if (Test-Path $tgz) { Remove-Item $tgz -Force }
Write-Host "Packing the app..."
tar.exe -czf $tgz -C $root --exclude data --exclude node_modules --exclude .claude .
if ($LASTEXITCODE -ne 0) { throw "Packing failed." }

$target = "$User@$Ip"
$opts = @("-i", $Key, "-o", "StrictHostKeyChecking=accept-new")
Write-Host "Uploading to $Ip..."
scp @opts $tgz "${target}:/tmp/robin-app.tgz"
if ($LASTEXITCODE -ne 0) { throw "Upload failed. Check the IP, the key file and that port 22 is open." }

$domainArg = ""
if ($Domain) { $domainArg = "--domain $Domain" }
$remote = "set -e; rm -rf /tmp/robin-src; mkdir -p /tmp/robin-src; tar -xzf /tmp/robin-app.tgz -C /tmp/robin-src; sed -i 's/\r$//' /tmp/robin-src/deploy/setup.sh; sudo bash /tmp/robin-src/deploy/setup.sh --ip $Ip $domainArg; rm -rf /tmp/robin-src /tmp/robin-app.tgz"
Write-Host "Setting up the server (first time takes 3-5 minutes)..."
ssh @opts -t $target $remote
if ($LASTEXITCODE -ne 0) { throw "Setup failed. Scroll up for the error." }
Remove-Item $tgz -Force
