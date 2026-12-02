<#
.SYNOPSIS
  Inicia um tunel HTTPS publico via ngrok apontando para a porta real do backend NestJS do CineMatch.

.DESCRIPTION
  Uso:
    powershell -NoProfile -ExecutionPolicy Bypass -File apps/backend/scripts/start-tunnel.ps1
    npm run tunnel:backend
#>
param(
  [int]$Port = 0,
  [switch]$CheckOnly
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

function Resolve-NgrokExecutable {
  $cmd = Get-Command ngrok -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($cmd -and $cmd.Source) {
    return $cmd.Source
  }

  $wingetLink = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links\ngrok.exe'
  if (Test-Path $wingetLink) {
    return $wingetLink
  }

  $wingetPkg = Get-ChildItem -Path (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages') `
    -Filter 'ngrok.exe' -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($wingetPkg) {
    return $wingetPkg.FullName
  }

  return $null
}

function Read-RootEnvMap([string]$EnvFilePath) {
  $map = @{}
  if (-not (Test-Path $EnvFilePath)) {
    return $map
  }

  foreach ($rawLine in Get-Content -Path $EnvFilePath -Encoding UTF8) {
    $line = $rawLine.Trim()
    if (-not $line -or $line.StartsWith('#')) {
      continue
    }
    $eqIdx = $line.IndexOf('=')
    if ($eqIdx -le 0) {
      continue
    }
    $key = $line.Substring(0, $eqIdx).Trim()
    $val = $line.Substring($eqIdx + 1).Trim()
    if (
      ($val.StartsWith('"') -and $val.EndsWith('"') -and $val.Length -ge 2) -or
      ($val.StartsWith("'") -and $val.EndsWith("'") -and $val.Length -ge 2)
    ) {
      $val = $val.Substring(1, $val.Length - 2)
    }
    $map[$key] = $val
  }

  return $map
}

function Test-NgrokAuthConfigured {
  if ($env:NGROK_AUTHTOKEN -and $env:NGROK_AUTHTOKEN.Trim().Length -gt 0) {
    return $true
  }

  $candidateConfigs = @(
    (Join-Path $env:LOCALAPPDATA 'ngrok\ngrok.yml'),
    (Join-Path $env:APPDATA 'ngrok\ngrok.yml'),
    (Join-Path $env:USERPROFILE '.config\ngrok\ngrok.yml'),
    (Join-Path $env:USERPROFILE '.ngrok2\ngrok.yml')
  )

  foreach ($cfg in $candidateConfigs) {
    if (Test-Path $cfg) {
      if (Select-String -Path $cfg -Pattern '^\s*authtoken\s*:\s*\S+' -Quiet) {
        return $true
      }
    }
  }

  return $false
}

$backendRoot = Split-Path -Parent $PSScriptRoot
$appsRoot = Split-Path -Parent $backendRoot
$repoRoot = Split-Path -Parent $appsRoot
$rootEnvPath = Join-Path $repoRoot '.env'
$envMap = Read-RootEnvMap -EnvFilePath $rootEnvPath

# 1. Resolve porta real do backend (parametro -> $env:PORT -> .env PORT -> padrao 3001)
$resolvedPort = 0
if ($Port -gt 0) {
  $resolvedPort = $Port
} elseif ($env:PORT -and ($env:PORT -as [int]) -gt 0) {
  $resolvedPort = [int]$env:PORT
} elseif ($envMap.ContainsKey('PORT') -and ($envMap['PORT'] -as [int]) -gt 0) {
  $resolvedPort = [int]$envMap['PORT']
} else {
  $resolvedPort = 3001
}

$webhookSecretRaw = $env:CLERK_WEBHOOK_SIGNING_SECRET
if (-not $webhookSecretRaw -and $envMap.ContainsKey('CLERK_WEBHOOK_SIGNING_SECRET')) {
  $webhookSecretRaw = $envMap['CLERK_WEBHOOK_SIGNING_SECRET']
}
$hasWebhookSecret = (
  $null -ne $webhookSecretRaw -and
  $webhookSecretRaw.Trim().Length -gt 0 -and
  $webhookSecretRaw -notmatch 'replace_with' -and
  $webhookSecretRaw.StartsWith('whsec_')
)

Write-Host ''
Write-Host '=== CineMatch — Tunel ngrok para Webhooks do Clerk ===' -ForegroundColor Yellow
Write-Host ("Porta real do backend : {0}" -f $resolvedPort)
Write-Host ("Destino local         : http://127.0.0.1:{0}/api/v1/webhooks/clerk" -f $resolvedPort)

# 2. Verifica instalacao do ngrok
$ngrokExe = Resolve-NgrokExecutable
if (-not $ngrokExe) {
  Write-Host '[ERRO] ngrok nao encontrado nesta maquina.' -ForegroundColor Red
  Write-Host 'Instale usando winget: winget install --id Ngrok.Ngrok --exact'
  Write-Host 'Ou baixe pelo site oficial: https://ngrok.com/download'
  exit 1
}

$ngrokVersion = (& $ngrokExe version 2>$null | Out-String).Trim()
Write-Host ("ngrok instalado       : {0} ({1})" -f $ngrokExe, $ngrokVersion)

# 3. Verifica se o backend local esta respondendo
$healthUrl = "http://127.0.0.1:$resolvedPort/api/v1/health"
$backendOnline = $false
try {
  $healthRes = Invoke-RestMethod -Uri $healthUrl -Method Get -TimeoutSec 3
  if ($healthRes -and $healthRes.status -eq 'ok') {
    $backendOnline = $true
  }
} catch {
  $backendOnline = $false
}

if ($backendOnline) {
  Write-Host ("Backend local         : ONLINE em http://127.0.0.1:{0} (/api/v1/health OK)" -f $resolvedPort) -ForegroundColor Green
} else {
  Write-Host ("Backend local         : OFFLINE na porta {0}. Inicie com: npm run dev:backend" -f $resolvedPort) -ForegroundColor Yellow
}

if ($hasWebhookSecret) {
  Write-Host 'CLERK_WEBHOOK_SIGNING_SECRET : configurada (whsec_***)' -ForegroundColor Green
} else {
  Write-Host 'CLERK_WEBHOOK_SIGNING_SECRET : PENDENTE no .env (configure apos criar o endpoint no Clerk Dashboard)' -ForegroundColor Yellow
}

# 4. Verifica se o authtoken do ngrok esta configurado
if (-not (Test-NgrokAuthConfigured)) {
  Write-Host ''
  Write-Host '[ACAO NECESSARIA] O ngrok ainda nao esta autenticado com seu authtoken.' -ForegroundColor Yellow
  Write-Host '1. Crie/acesse sua conta gratuita em: https://dashboard.ngrok.com/get-started/your-authtoken'
  Write-Host '2. Execute localmente no PowerShell (sem enviar o token aqui):'
  Write-Host '   ngrok config add-authtoken <SEU_AUTHTOKEN>'
  Write-Host '3. Depois, inicie o tunel com:'
  Write-Host '   npm run tunnel:backend'
  exit 2
}

if ($CheckOnly) {
  Write-Host ''
  Write-Host '[OK] Pre-requisitos do tunel verificados (-CheckOnly).' -ForegroundColor Green
  exit 0
}

# 5. Reaproveita tunel ja ativo na API local do ngrok (se apontando para a mesma porta) ou inicia um novo
function Get-ActiveNgrokHttpsUrl([int]$TargetPort) {
  try {
    $api = Invoke-RestMethod -Uri 'http://127.0.0.1:4040/api/tunnels' -Method Get -TimeoutSec 2
    if (-not $api -or -not $api.tunnels) { return $null }
    foreach ($t in $api.tunnels) {
      if ($t.proto -eq 'https' -and $t.config -and $t.config.addr -match "(:|^)$TargetPort$") {
        return $t.public_url
      }
    }
    $firstHttps = $api.tunnels | Where-Object { $_.proto -eq 'https' } | Select-Object -First 1
    if ($firstHttps) { return $firstHttps.public_url }
  } catch {
    return $null
  }
  return $null
}

$existingUrl = Get-ActiveNgrokHttpsUrl -TargetPort $resolvedPort
if ($existingUrl) {
  $webhookUrl = "$($existingUrl.TrimEnd('/'))/api/v1/webhooks/clerk"
  Write-Host ''
  Write-Host '[OK] Tunel ngrok ja ativo!' -ForegroundColor Green
  Write-Host ("URL publica HTTPS       : {0}" -f $existingUrl) -ForegroundColor Cyan
  Write-Host ("Webhook Clerk completo  : {0}" -f $webhookUrl) -ForegroundColor Cyan
  Write-Host 'Inspector ngrok         : http://127.0.0.1:4040'
  exit 0
}

$errLog = Join-Path $env:TEMP ("cinematch-ngrok-{0}.err.log" -f $PID)
$ngrokProc = $null

try {
  $ngrokProc = Start-Process -FilePath $ngrokExe `
    -ArgumentList @('http', "$resolvedPort") `
    -PassThru `
    -WindowStyle Hidden `
    -RedirectStandardError $errLog

  $publicUrl = $null
  for ($i = 0; $i -lt 30; $i++) {
    if ($ngrokProc.HasExited) {
      break
    }
    Start-Sleep -Milliseconds 500
    $publicUrl = Get-ActiveNgrokHttpsUrl -TargetPort $resolvedPort
    if ($publicUrl) {
      break
    }
  }

  if (-not $publicUrl) {
    Write-Host ''
    Write-Host '[ERRO] Nao foi possivel estabelecer o tunel ngrok na API local (127.0.0.1:4040).' -ForegroundColor Red
    if (Test-Path $errLog) {
      $errPreview = Get-Content -Path $errLog -TotalCount 20 -ErrorAction SilentlyContinue
      foreach ($line in $errPreview) {
        if ($line -and $line -notmatch 'authtoken') {
          Write-Host $line -ForegroundColor Red
        }
      }
    }
    exit 1
  }

  $webhookUrl = "$($publicUrl.TrimEnd('/'))/api/v1/webhooks/clerk"

  Write-Host ''
  Write-Host '[OK] Tunel ngrok iniciado com sucesso!' -ForegroundColor Green
  Write-Host ("URL publica HTTPS       : {0}" -f $publicUrl) -ForegroundColor Cyan
  Write-Host ("Webhook Clerk completo  : {0}" -f $webhookUrl) -ForegroundColor Cyan
  Write-Host 'Inspector de requisicoes: http://127.0.0.1:4040'
  Write-Host ''
  Write-Host 'Eventos recomendados no Clerk Dashboard -> Webhooks:' -ForegroundColor Yellow
  Write-Host '  - user.created'
  Write-Host '  - user.updated'
  Write-Host '  - user.deleted'
  Write-Host ''
  Write-Host 'Pressione Ctrl+C para encerrar o tunel.' -ForegroundColor DarkGray

  Wait-Process -Id $ngrokProc.Id
} finally {
  if ($ngrokProc -and -not $ngrokProc.HasExited) {
    Stop-Process -Id $ngrokProc.Id -Force -ErrorAction SilentlyContinue
  }
  if (Test-Path $errLog) {
    Remove-Item -Path $errLog -Force -ErrorAction SilentlyContinue
  }
}
