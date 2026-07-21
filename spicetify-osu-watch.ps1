# spicetify-osu-watch.ps1
# Lance le backend quand Spotify demarre, le tue quand Spotify se ferme
# A placer dans le dossier du projet et lancer au demarrage Windows

$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, "Local\spicetify-osu-watcher", [ref]$createdNew)
if (-not $createdNew) { exit 0 }

$backendPath = Join-Path $PSScriptRoot "backend.py"
$python = (Get-Command pythonw.exe -ErrorAction SilentlyContinue).Source
if (-not $python) { $python = (Get-Command python.exe -ErrorAction Stop).Source }
$backendProcess = $null

function Start-Backend {
    if (-not $script:backendProcess -or $script:backendProcess.HasExited) {
        Write-Host "[spicetify-osu] Starting backend..."
        $script:backendProcess = Start-Process $python -ArgumentList "`"$backendPath`"" -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru
    }
}

function Stop-Backend {
    if ($script:backendProcess -and -not $script:backendProcess.HasExited) {
        Write-Host "[spicetify-osu] Stopping backend..."
        Stop-Process -Id $script:backendProcess.Id -Force -ErrorAction SilentlyContinue
        $script:backendProcess.WaitForExit(3000)
    }
    $script:backendProcess = $null
}

Write-Host "[spicetify-osu] Watcher started. Monitoring Spotify..."

try {
    while ($true) {
        $spotify = Get-Process Spotify -ErrorAction SilentlyContinue

        if ($spotify -and (-not $backendProcess -or $backendProcess.HasExited)) {
            Start-Backend
        }
        elseif (-not $spotify -and $backendProcess) {
            Stop-Backend
        }

        Start-Sleep -Seconds 3
    }
}
finally {
    Stop-Backend
    $mutex.ReleaseMutex()
    $mutex.Dispose()
}
