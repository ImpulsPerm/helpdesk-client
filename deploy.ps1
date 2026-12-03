[CmdletBinding()]
param(
    [Parameter(Mandatory = $false)]
    [string]$ServerHost = $env:DEPLOY_HOST,
    [int]$Port = $(if ($env:DEPLOY_PORT) { [int]$env:DEPLOY_PORT } else { 0 }),
    [string]$User = $env:DEPLOY_USER,
    [string]$Password = $env:DEPLOY_PASSWORD,
    [string]$SudoPassword = $env:DEPLOY_SUDO_PASSWORD,

    [string]$ServiceName = $env:DEPLOY_SERVICE,
    [string]$RemoteDir = $env:DEPLOY_REMOTE_DIR,
    [string]$FileOwner = $env:DEPLOY_FILE_OWNER,
    [string]$HealthUrl = $env:DEPLOY_HEALTH_URL,
    [string]$HealthHost = $env:DEPLOY_HEALTH_HOST,
    [int]$HealthPort = $(if ($env:DEPLOY_HEALTH_PORT) { [int]$env:DEPLOY_HEALTH_PORT } else { 0 }),

    [switch]$InstallDeps,
    [switch]$WithLint,
    [switch]$SkipBuild,
    [switch]$SkipClean,
    [switch]$SkipReload,
    [switch]$Rollback
)

$ErrorActionPreference = "Stop"

function Invoke-CheckedCommand {
    param(
        [string]$FilePath,
        [string[]]$Arguments
    )
    & $FilePath @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "Command failed with exit code ${LASTEXITCODE}: $FilePath $($Arguments -join ' ')"
    }
}

$localConfig = Join-Path $PSScriptRoot "deploy.local.ps1"
if (Test-Path $localConfig) {
    $localValues = & {
        $ServerHost = $null
        $Port = $null
        $User = $null
        $Password = $null
        $SudoPassword = $null
        $ServiceName = $null
        $RemoteDir = $null
        $FileOwner = $null
        $HealthUrl = $null
        $HealthHost = $null
        $HealthPort = $null
        . $localConfig
        @{
            ServerHost   = $ServerHost
            Port         = $Port
            User         = $User
            Password     = $Password
            SudoPassword = $SudoPassword
            ServiceName  = $ServiceName
            RemoteDir    = $RemoteDir
            FileOwner    = $FileOwner
            HealthUrl    = $HealthUrl
            HealthHost   = $HealthHost
            HealthPort   = $HealthPort
        }
    }
    if ([string]::IsNullOrWhiteSpace($ServerHost) -and -not [string]::IsNullOrWhiteSpace($localValues.ServerHost)) {
        $ServerHost = [string]$localValues.ServerHost
    }
    if ($Port -le 0 -and $localValues.Port) {
        $Port = [int]$localValues.Port
    }
    if ([string]::IsNullOrWhiteSpace($User) -and -not [string]::IsNullOrWhiteSpace($localValues.User)) {
        $User = [string]$localValues.User
    }
    if ([string]::IsNullOrEmpty($Password) -and -not [string]::IsNullOrEmpty($localValues.Password)) {
        $Password = [string]$localValues.Password
    }
    if ([string]::IsNullOrEmpty($SudoPassword) -and -not [string]::IsNullOrEmpty($localValues.SudoPassword)) {
        $SudoPassword = [string]$localValues.SudoPassword
    }
    if ([string]::IsNullOrWhiteSpace($ServiceName) -and -not [string]::IsNullOrWhiteSpace($localValues.ServiceName)) {
        $ServiceName = [string]$localValues.ServiceName
    }
    if ([string]::IsNullOrWhiteSpace($RemoteDir) -and -not [string]::IsNullOrWhiteSpace($localValues.RemoteDir)) {
        $RemoteDir = [string]$localValues.RemoteDir
    }
    if ([string]::IsNullOrWhiteSpace($FileOwner) -and -not [string]::IsNullOrWhiteSpace($localValues.FileOwner)) {
        $FileOwner = [string]$localValues.FileOwner
    }
    if ([string]::IsNullOrWhiteSpace($HealthUrl) -and -not [string]::IsNullOrWhiteSpace($localValues.HealthUrl)) {
        $HealthUrl = [string]$localValues.HealthUrl
    }
    if ([string]::IsNullOrWhiteSpace($HealthHost) -and -not [string]::IsNullOrWhiteSpace($localValues.HealthHost)) {
        $HealthHost = [string]$localValues.HealthHost
    }
    if ($HealthPort -le 0 -and $localValues.HealthPort) {
        $HealthPort = [int]$localValues.HealthPort
    }
}

foreach ($req in @(
    @{ Name = "ServerHost"; Value = $ServerHost; Placeholder = "your-server-ip-or-host" },
    @{ Name = "User"; Value = $User; Placeholder = "your-ssh-user" },
    @{ Name = "RemoteDir"; Value = $RemoteDir; Placeholder = "" }
)) {
    if ([string]::IsNullOrWhiteSpace($req.Value) -or ($req.Placeholder -and $req.Value -eq $req.Placeholder)) {
        throw "Missing or unconfigured required setting '$($req.Name)'. Configure it in deploy.local.ps1 or pass -$($req.Name)."
    }
}

$RemoteDir = $RemoteDir.TrimEnd('/')
if ([string]::IsNullOrWhiteSpace($RemoteDir)) {
    throw "RemoteDir cannot be '/'."
}

if ($Port -le 0) {
    $Port = 22
}
if ($HealthPort -le 0 -and -not [string]::IsNullOrWhiteSpace($HealthUrl)) {
    try {
        $uri = [Uri]$HealthUrl
        if ($uri.Port -gt 0) { $HealthPort = $uri.Port }
    } catch { }
}
if ([string]::IsNullOrWhiteSpace($FileOwner)) {
    $FileOwner = $User
}

$effectiveSudoPass = if (-not [string]::IsNullOrEmpty($SudoPassword)) { $SudoPassword } else { $Password }
$sudoPassB64 = if (-not [string]::IsNullOrEmpty($effectiveSudoPass)) {
    [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($effectiveSudoPass))
} else {
    ""
}

$sshTarget = "${User}@${ServerHost}"
$sshCommonOpts = @("-o", "StrictHostKeyChecking=accept-new")
if (-not [string]::IsNullOrEmpty($Password)) {
    $sshCommonOpts += @(
        "-o", "PubkeyAuthentication=no",
        "-o", "PreferredAuthentications=keyboard-interactive,password"
    )
}

$askpassFile = $null
$localArchive = $null
$prevAskpass = $env:SSH_ASKPASS
$prevAskpassReq = $env:SSH_ASKPASS_REQUIRE
$prevDisplay = $env:DISPLAY
$prevDeployPass = $env:__DEPLOY_PASS

if (-not [string]::IsNullOrEmpty($Password)) {
    $askpassFile = Join-Path ([System.IO.Path]::GetTempPath()) ("askpass_" + [Guid]::NewGuid().ToString("N") + ".cmd")
    Set-Content -Path $askpassFile -Value "@echo off`r`npowershell -NoProfile -Command `"[Environment]::GetEnvironmentVariable('__DEPLOY_PASS')`"" -Encoding ASCII
    $env:__DEPLOY_PASS = $Password
    $env:SSH_ASKPASS = $askpassFile
    $env:SSH_ASKPASS_REQUIRE = "force"
    $env:DISPLAY = ":0"
}

Push-Location $PSScriptRoot
try {
    $effectiveService = if ($SkipReload) { "" } else { $ServiceName }

    if ($Rollback) {
        Write-Host "==> Rolling back $RemoteDir on $sshTarget..." -ForegroundColor Yellow
        $rollbackScript = @'
set -euo pipefail
SERVICE="__SERVICE__"
REMOTE_DIR="__REMOTE_DIR__"
BAK_DIR="${REMOTE_DIR}.bak"
HEALTH_URL="__HEALTH_URL__"
HEALTH_HOST="__HEALTH_HOST__"
HEALTH_PORT="__HEALTH_PORT__"
SUDO_PASS_B64="__SUDO_PASS_B64__"

SUDO_ASKPASS_SH=""
cleanup_askpass() { [ -n "$SUDO_ASKPASS_SH" ] && rm -f "$SUDO_ASKPASS_SH" || true; }
trap cleanup_askpass EXIT
if [ -n "$SUDO_PASS_B64" ]; then
    SUDO_ASKPASS_SH="/tmp/.sudo_askpass_$$.sh"
    (
        umask 077
        printf '#!/bin/sh\nprintf "%%s" "%s" | base64 -d\nprintf "\\n"\n' "$SUDO_PASS_B64" > "$SUDO_ASKPASS_SH"
        chmod 700 "$SUDO_ASKPASS_SH"
    )
    export SUDO_ASKPASS="$SUDO_ASKPASS_SH"
    sudo() {
        if command sudo -n true 2>/dev/null; then
            command sudo -n "$@"
        else
            command sudo -A "$@"
        fi
    }
fi

if [ ! -d "$BAK_DIR" ]; then
    echo "[remote] ERROR: Backup directory not found: $BAK_DIR"
    exit 1
fi

echo "[remote] Restoring backup $BAK_DIR -> $REMOTE_DIR"
if [ -d "$REMOTE_DIR" ]; then
    sudo rm -rf "${REMOTE_DIR}.rollback_tmp"
    sudo mv "$REMOTE_DIR" "${REMOTE_DIR}.rollback_tmp"
fi
sudo mv "$BAK_DIR" "$REMOTE_DIR"
sudo rm -rf "${REMOTE_DIR}.rollback_tmp"

if [ -n "$SERVICE" ]; then
    if [ "$SERVICE" = "nginx" ] && command -v nginx >/dev/null 2>&1; then
        echo "[remote] Validating nginx config..."
        sudo nginx -t
    fi
    echo "[remote] Reloading service $SERVICE..."
    if sudo systemctl is-active --quiet "$SERVICE"; then
        sudo systemctl reload "$SERVICE"
    else
        sudo systemctl start "$SERVICE"
    fi
    sudo systemctl status "$SERVICE" --no-pager -l | head -n 15
fi

if [ -n "$HEALTH_URL" ] && command -v curl >/dev/null 2>&1; then
    CURL_ARGS=(-fsSL --max-time 5)
    if [ -n "$HEALTH_HOST" ]; then
        CURL_ARGS+=(-H "Host: $HEALTH_HOST")
    fi
    case "$HEALTH_URL" in
        https://127.0.0.1*|https://localhost*)
            CURL_ARGS+=(-k)
            ;;
    esac
    for i in $(seq 1 5); do
        if curl "${CURL_ARGS[@]}" "$HEALTH_URL" >/dev/null 2>&1; then
            echo "[remote] SUCCESS: Site is UP and responding at $HEALTH_URL"
            exit 0
        fi
        sleep 1
    done
    echo "[remote] ERROR: Health check failed for $HEALTH_URL"
    exit 1
elif [ "${HEALTH_PORT:-0}" -gt 0 ]; then
    for i in $(seq 1 5); do
        if timeout 2 bash -c "cat < /dev/null > /dev/tcp/127.0.0.1/${HEALTH_PORT}" 2>/dev/null; then
            echo "[remote] SUCCESS: Port ${HEALTH_PORT} is listening"
            exit 0
        fi
        sleep 1
    done
    echo "[remote] ERROR: Port ${HEALTH_PORT} is not listening"
    exit 1
fi
'@
        $rollbackScript = $rollbackScript.
            Replace("__SERVICE__", $effectiveService).
            Replace("__REMOTE_DIR__", $RemoteDir).
            Replace("__HEALTH_URL__", $(if ($HealthUrl) { $HealthUrl } else { "" })).
            Replace("__HEALTH_HOST__", $(if ($HealthHost) { $HealthHost } else { "" })).
            Replace("__HEALTH_PORT__", "$HealthPort").
            Replace("__SUDO_PASS_B64__", $sudoPassB64) -replace "`r`n", "`n"

        $b64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($rollbackScript))
        $rbTs = Get-Date -Format "yyyyMMddHHmmss"
        $remoteRbScript = "/tmp/rollback_helpdesk_client_${rbTs}.sh"
        $remoteCmd = "umask 077 && echo $b64 | base64 -d > $remoteRbScript && bash $remoteRbScript; rc=`$?; rm -f $remoteRbScript; exit `$rc"
        Invoke-CheckedCommand -FilePath "ssh" -Arguments (@("-t", "-p", "$Port") + $sshCommonOpts + @($sshTarget, $remoteCmd))
        Write-Host "==> Rollback completed." -ForegroundColor Green
        return
    }

    $distDir = Join-Path $PSScriptRoot "dist"

    # 1. Install deps (if needed) & build Vite SPA (tsc -b && vite build)
    if (-not $SkipBuild) {
        $nodeModulesDir = Join-Path $PSScriptRoot "node_modules"
        if ($InstallDeps -or -not (Test-Path $nodeModulesDir)) {
            if (Test-Path (Join-Path $PSScriptRoot "package-lock.json")) {
                Write-Host "==> Installing dependencies: npm ci" -ForegroundColor Cyan
                Invoke-CheckedCommand -FilePath "npm.cmd" -Arguments @("ci")
            } else {
                Write-Host "==> Installing dependencies: npm install" -ForegroundColor Cyan
                Invoke-CheckedCommand -FilePath "npm.cmd" -Arguments @("install")
            }
        }

        if ($WithLint) {
            Write-Host "==> Running linter: npm run lint" -ForegroundColor Cyan
            Invoke-CheckedCommand -FilePath "npm.cmd" -Arguments @("run", "lint")
        }

        if (-not $SkipClean -and (Test-Path $distDir)) {
            Write-Host "==> Cleaning previous build: $distDir" -ForegroundColor Cyan
            Remove-Item -Path $distDir -Recurse -Force
        }

        Write-Host "==> Building project: npm run build" -ForegroundColor Cyan
        Invoke-CheckedCommand -FilePath "npm.cmd" -Arguments @("run", "build")
    } else {
        Write-Host "==> Skipping build (-SkipBuild)" -ForegroundColor Yellow
    }

    $indexFile = Join-Path $distDir "index.html"
    if (-not (Test-Path $distDir) -or -not (Test-Path $indexFile)) {
        throw "Build output not found or incomplete (expected $indexFile)"
    }

    $distFiles = Get-ChildItem -Path $distDir -Recurse -File
    if (-not $distFiles) {
        throw "Build directory is empty: $distDir"
    }

    $timestamp = Get-Date -Format "yyyyMMddHHmmss"
    $archiveName = "helpdesk-client.${timestamp}.tar.gz"
    $localArchive = Join-Path ([System.IO.Path]::GetTempPath()) $archiveName

    Write-Host "==> Packing dist/ into $archiveName..." -ForegroundColor Cyan
    Invoke-CheckedCommand -FilePath "tar" -Arguments @("-czf", $localArchive, "-C", $distDir, ".")

    $archiveInfo = Get-Item $localArchive
    if ($archiveInfo.Length -lt 1KB) {
        throw "Archive looks too small ($($archiveInfo.Length) bytes): $localArchive"
    }
    $sizeKb = [Math]::Round($archiveInfo.Length / 1KB, 1)
    Write-Host "==> Artifact ready: $archiveName ($sizeKb KB, $($distFiles.Count) files)" -ForegroundColor Green

    # 2. Upload archive to /tmp on remote server
    $remoteTmp = "/tmp/${archiveName}"
    $passHint = if ([string]::IsNullOrEmpty($Password)) { " (enter SSH password if prompted)" } else { "" }
    Write-Host "==> Uploading to ${sshTarget}:${remoteTmp}${passHint}..." -ForegroundColor Cyan
    Invoke-CheckedCommand -FilePath "scp" -Arguments (@("-O", "-P", "$Port") + $sshCommonOpts + @($localArchive, "${sshTarget}:${remoteTmp}"))

    # 3. Extract, swap dist directory atomically, reload nginx, and check health
    $deployScript = @'
set -euo pipefail
SERVICE="__SERVICE__"
OWNER="__OWNER__"
REMOTE_DIR="__REMOTE_DIR__"
TMP_UPLOAD="__TMP_UPLOAD__"
TIMESTAMP="__TIMESTAMP__"
HEALTH_URL="__HEALTH_URL__"
HEALTH_HOST="__HEALTH_HOST__"
HEALTH_PORT="__HEALTH_PORT__"
SUDO_PASS_B64="__SUDO_PASS_B64__"

SUDO_ASKPASS_SH=""
cleanup_askpass() { [ -n "$SUDO_ASKPASS_SH" ] && rm -f "$SUDO_ASKPASS_SH" || true; }
trap cleanup_askpass EXIT
if [ -n "$SUDO_PASS_B64" ]; then
    SUDO_ASKPASS_SH="/tmp/.sudo_askpass_$$.sh"
    (
        umask 077
        printf '#!/bin/sh\nprintf "%%s" "%s" | base64 -d\nprintf "\\n"\n' "$SUDO_PASS_B64" > "$SUDO_ASKPASS_SH"
        chmod 700 "$SUDO_ASKPASS_SH"
    )
    export SUDO_ASKPASS="$SUDO_ASKPASS_SH"
    sudo() {
        if command sudo -n true 2>/dev/null; then
            command sudo -n "$@"
        else
            command sudo -A "$@"
        fi
    }
fi

if [ ! -f "$TMP_UPLOAD" ]; then
    echo "[remote] ERROR: Uploaded archive not found: $TMP_UPLOAD"
    exit 1
fi

PARENT_DIR="$(dirname "$REMOTE_DIR")"
NEW_DIR="${REMOTE_DIR}.new.${TIMESTAMP}"
BAK_DIR="${REMOTE_DIR}.bak"

echo "[remote] Deploying static build to $REMOTE_DIR..."
sudo mkdir -p "$PARENT_DIR"
sudo rm -rf "$NEW_DIR"
sudo mkdir -p "$NEW_DIR"
sudo tar -xzf "$TMP_UPLOAD" -C "$NEW_DIR"
rm -f "$TMP_UPLOAD"

if [ ! -f "${NEW_DIR}/index.html" ]; then
    echo "[remote] ERROR: index.html missing in extracted archive!"
    sudo rm -rf "$NEW_DIR"
    exit 1
fi

sudo chmod -R u=rwX,go=rX "$NEW_DIR"
if [ -n "$OWNER" ]; then
    sudo chown -R "${OWNER}:${OWNER}" "$NEW_DIR" 2>/dev/null || sudo chown -R "$OWNER" "$NEW_DIR" 2>/dev/null || true
fi

if [ -n "$SERVICE" ] && [ "$SERVICE" = "nginx" ] && command -v nginx >/dev/null 2>&1; then
    echo "[remote] Validating nginx config..."
    sudo nginx -t
fi

if [ -d "$REMOTE_DIR" ]; then
    sudo rm -rf "$BAK_DIR"
    sudo mv "$REMOTE_DIR" "$BAK_DIR"
fi
sudo mv "$NEW_DIR" "$REMOTE_DIR"

if [ -n "$SERVICE" ]; then
    echo "[remote] Reloading systemd service: $SERVICE"
    if sudo systemctl is-active --quiet "$SERVICE"; then
        sudo systemctl reload "$SERVICE"
    else
        sudo systemctl start "$SERVICE"
    fi
    sudo systemctl status "$SERVICE" --no-pager -l | head -n 15
fi

if [ -n "$HEALTH_URL" ] && command -v curl >/dev/null 2>&1; then
    CURL_ARGS=(-fsSL --max-time 5)
    if [ -n "$HEALTH_HOST" ]; then
        CURL_ARGS+=(-H "Host: $HEALTH_HOST")
    fi
    case "$HEALTH_URL" in
        https://127.0.0.1*|https://localhost*)
            CURL_ARGS+=(-k)
            ;;
    esac

    echo "[remote] Checking health at $HEALTH_URL..."
    for i in $(seq 1 5); do
        if curl "${CURL_ARGS[@]}" "$HEALTH_URL" >/dev/null 2>&1; then
            echo "[remote] SUCCESS: Site is UP and responding at $HEALTH_URL"
            exit 0
        fi
        sleep 1
    done

    echo "[remote] ERROR: Site did not respond cleanly at $HEALTH_URL"
    FAIL_CURL_ARGS=(-iL --max-time 5)
    if [ -n "$HEALTH_HOST" ]; then
        FAIL_CURL_ARGS+=(-H "Host: $HEALTH_HOST")
    fi
    case "$HEALTH_URL" in
        https://127.0.0.1*|https://localhost*)
            FAIL_CURL_ARGS+=(-k)
            ;;
    esac
    curl "${FAIL_CURL_ARGS[@]}" "$HEALTH_URL" 2>&1 | head -n 30 || true
    exit 1
elif [ "${HEALTH_PORT:-0}" -gt 0 ]; then
    for i in $(seq 1 5); do
        if timeout 2 bash -c "cat < /dev/null > /dev/tcp/127.0.0.1/${HEALTH_PORT}" 2>/dev/null; then
            echo "[remote] SUCCESS: Service is listening on port ${HEALTH_PORT}"
            exit 0
        fi
        sleep 1
    done
    echo "[remote] ERROR: Port ${HEALTH_PORT} is not listening!"
    exit 1
else
    echo "[remote] SUCCESS: Static files deployed to $REMOTE_DIR"
fi
'@

    $deployScript = $deployScript.
        Replace("__SERVICE__", $effectiveService).
        Replace("__OWNER__", $FileOwner).
        Replace("__REMOTE_DIR__", $RemoteDir).
        Replace("__TMP_UPLOAD__", $remoteTmp).
        Replace("__TIMESTAMP__", $timestamp).
        Replace("__HEALTH_URL__", $(if ($HealthUrl) { $HealthUrl } else { "" })).
        Replace("__HEALTH_HOST__", $(if ($HealthHost) { $HealthHost } else { "" })).
        Replace("__HEALTH_PORT__", "$HealthPort").
        Replace("__SUDO_PASS_B64__", $sudoPassB64) -replace "`r`n", "`n"

    $b64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($deployScript))
    $remoteScript = "/tmp/deploy_helpdesk_client_${timestamp}.sh"
    $remoteCmd = "umask 077 && echo $b64 | base64 -d > $remoteScript && bash $remoteScript; rc=`$?; rm -f $remoteScript; exit `$rc"

    $sudoHint = if ([string]::IsNullOrEmpty($Password)) { " (enter SSH / sudo password if prompted)" } else { "" }
    Write-Host "==> Deploying to $RemoteDir & checking health${sudoHint}..." -ForegroundColor Cyan
    Invoke-CheckedCommand -FilePath "ssh" -Arguments (@("-t", "-p", "$Port") + $sshCommonOpts + @($sshTarget, $remoteCmd))

    Write-Host "==> Deploy finished successfully!" -ForegroundColor Green
}
finally {
    $env:__DEPLOY_PASS = $prevDeployPass
    $env:SSH_ASKPASS = $prevAskpass
    $env:SSH_ASKPASS_REQUIRE = $prevAskpassReq
    $env:DISPLAY = $prevDisplay
    if ($askpassFile -and (Test-Path $askpassFile)) {
        Remove-Item -Path $askpassFile -Force -ErrorAction SilentlyContinue
    }
    if ($localArchive -and (Test-Path $localArchive)) {
        Remove-Item -Path $localArchive -Force -ErrorAction SilentlyContinue
    }
    Pop-Location
}
