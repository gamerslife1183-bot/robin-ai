# Robin.ai installer for Windows. Installs and runs Robin on THIS PC only.
#   irm https://raw.githubusercontent.com/gamerslife1183-bot/robin-ai/main/install.ps1 | iex
# Run it again any time to update. Your keys, media and chats are kept.
$ErrorActionPreference = "Stop"
$Repo = "gamerslife1183-bot/robin-ai"
$Branch = "main"
$Dir = if ($env:ROBIN_DIR) { $env:ROBIN_DIR } else { Join-Path $HOME "Robin.ai" }

function Say($m) { Write-Host "==> $m" -ForegroundColor DarkYellow }
function Have($c) { [bool](Get-Command $c -ErrorAction SilentlyContinue) }
function Refresh-Path { $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User") }

# 1. Node.js 20+
$nodeOk = $false
if (Have node) { $nodeOk = [int]((node -p "process.versions.node.split('.')[0]") 2>$null) -ge 20 }
if (-not $nodeOk) {
  if (Have winget) {
    Say "Installing Node.js (Windows may ask you to allow it)"
    winget install --id OpenJS.NodeJS.LTS -e --source winget
    Refresh-Path
  }
  if (-not (Have node)) { throw "Node.js 20 or newer is needed. Install the LTS version from https://nodejs.org, then run this again." }
}

# 2. ffmpeg (used for stitching, captions, timeline and carousels)
if (-not (Have ffmpeg)) {
  if (Have winget) {
    Say "Installing ffmpeg"
    winget install --id Gyan.FFmpeg -e --source winget
    Refresh-Path
  }
  if (-not (Have ffmpeg)) { Write-Warning "ffmpeg is not installed. Robin will run, but video stitching, captions and the timeline need it: https://ffmpeg.org/download.html" }
}

# 3. Download the latest Robin
Say "Downloading Robin.ai"
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("robin-" + [guid]::NewGuid())
New-Item -ItemType Directory $tmp | Out-Null
$zip = Join-Path $tmp "robin.zip"
Invoke-WebRequest "https://github.com/$Repo/archive/refs/heads/$Branch.zip" -OutFile $zip -UseBasicParsing
Expand-Archive $zip -DestinationPath $tmp
$src = Get-ChildItem $tmp -Directory | Select-Object -First 1

# 4. Install / update, keeping the data folder
New-Item -ItemType Directory -Force $Dir | Out-Null
Get-ChildItem $Dir -Force | Where-Object { $_.Name -notin @("data", "node_modules") } | Remove-Item -Recurse -Force
Get-ChildItem $src.FullName -Force | Where-Object { $_.Name -ne "data" } | Copy-Item -Destination $Dir -Recurse -Force
Remove-Item $tmp -Recurse -Force

Say "Installing packages"
Push-Location $Dir
# npm.cmd, not npm: plain "npm" runs npm.ps1, which Windows blocks while running scripts is disabled.
npm.cmd ci --omit=dev --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { Pop-Location; throw "npm install failed." }
Pop-Location

if ($env:ROBIN_NO_START) { Say "Installed in $Dir"; return }

# 5. Desktop shortcut
try {
  $lnk = Join-Path ([Environment]::GetFolderPath("Desktop")) "Robin.ai.lnk"
  $s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
  $s.TargetPath = Join-Path $Dir "start.bat"
  $s.WorkingDirectory = $Dir
  $s.Save()
  Say "Added a Robin.ai shortcut to your desktop"
} catch {}

Say "Starting Robin at http://localhost:4477 (close this window to stop it)"
Set-Location $Dir
& (Join-Path $Dir "start.bat")
