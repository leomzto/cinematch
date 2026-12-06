<#
.SYNOPSIS
  Inicia todo o CineMatch localmente (PostgreSQL + Backend + Frontend + Tunel ngrok unico)
  para testes externos com apenas um link HTTPS publico.

.DESCRIPTION
  Uso:
    npm run demo:public
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts/start-demo.ps1
#>
param(
  [int]$FrontendPort = 3000,
  [switch]$NoWait
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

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

function Test-TcpPort([string]$HostName, [int]$PortNumber) {
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $async = $client.BeginConnect($HostName, $PortNumber, $null, $null)
    $ok = $async.AsyncWaitHandle.WaitOne(700, $false)
    if ($ok) {
      $client.EndConnect($async)
      return $true
    }
    return $false
  } catch {
    return $false
  } finally {
    $client.Close()
  }
}

function Test-BackendHealth([int]$PortNumber) {
  try {
    $res = Invoke-RestMethod -Uri ("http://127.0.0.1:{0}/api/v1/health" -f $PortNumber) -Method Get -TimeoutSec 2
    return ($null -ne $res -and $res.status -eq 'ok')
  } catch {
    return $false
  }
}

function Test-FrontendReady([int]$PortNumber) {
  if (-not (Test-TcpPort '127.0.0.1' $PortNumber)) {
    return $false
  }
  try {
    $res = Invoke-WebRequest -Uri ("http://127.0.0.1:{0}/login" -f $PortNumber) -Method Get -UseBasicParsing -TimeoutSec 3
    return ($res.StatusCode -ge 200 -and $res.StatusCode -lt 500)
  } catch {
    return $false
  }
}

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

function Get-NgrokTunnels {
  try {
    $api = Invoke-RestMethod -Uri 'http://127.0.0.1:4040/api/tunnels' -Method Get -TimeoutSec 2
    if ($api -and $api.tunnels) {
      return @($api.tunnels)
    }
  } catch {
    return @()
  }
  return @()
}

function Stop-ProcessTree([int]$ProcessId) {
  if ($ProcessId -le 0) { return }
  try {
    & taskkill /T /F /PID $ProcessId 2>$null | Out-Null
  } catch {
    Stop-Process -Id $ProcessId -Force -ErrorAction SilentlyContinue
  }
}

$repoRoot = Split-Path -Parent $PSScriptRoot
$envMap = Read-RootEnvMap -EnvFilePath (Join-Path $repoRoot '.env')

$backendPort = 3001
if ($env:PORT -and ($env:PORT -as [int]) -gt 0) {
  $backendPort = [int]$env:PORT
} elseif ($envMap.ContainsKey('PORT') -and ($envMap['PORT'] -as [int]) -gt 0) {
  $backendPort = [int]$envMap['PORT']
}

$ngrokExe = Resolve-NgrokExecutable
if (-not $ngrokExe) {
  Write-Host '[ERRO] ngrok nao encontrado. Instale com: winget install --id Ngrok.Ngrok --exact' -ForegroundColor Red
  exit 1
}

if (-not (Test-NgrokAuthConfigured)) {
  Write-Host '[ERRO] ngrok ainda nao esta autenticado. Execute localmente:' -ForegroundColor Red
  Write-Host '  ngrok config add-authtoken <SEU_AUTHTOKEN>'
  exit 2
}

$logsDir = Join-Path $env:TEMP ("cinematch-demo-{0}" -f $PID)
New-Item -ItemType Directory -Path $logsDir -Force | Out-Null
$startedProcs = New-Object System.Collections.Generic.List[System.Diagnostics.Process]

Write-Host ''
Write-Host '=== CineMatch — Inicializacao do Ambiente Publico (Link Unico) ===' -ForegroundColor Yellow

try {
  # 1. PostgreSQL
  if (Test-TcpPort '127.0.0.1' 5432) {
    Write-Host '[PostgreSQL] Ja estava ativo na porta 5432 (reutilizado).' -ForegroundColor Green
  } else {
    Write-Host '[PostgreSQL] Iniciando banco local na porta 5432...' -ForegroundColor Cyan
    $pgProc = Start-Process -FilePath 'node' `
      -ArgumentList @('scripts/pg-local.mjs') `
      -WorkingDirectory $repoRoot `
      -WindowStyle Hidden `
      -RedirectStandardOutput (Join-Path $logsDir 'pg.out.log') `
      -RedirectStandardError (Join-Path $logsDir 'pg.err.log') `
      -PassThru
    $startedProcs.Add($pgProc)

    $pgReady = $false
    for ($i = 0; $i -lt 60; $i++) {
      Start-Sleep -Milliseconds 500
      if (Test-TcpPort '127.0.0.1' 5432) {
        $pgReady = $true
        break
      }
      if ($pgProc.HasExited) { break }
    }
    if (-not $pgReady) {
      throw 'PostgreSQL local nao respondeu na porta 5432 dentro do tempo limite.'
    }
    Write-Host '[PostgreSQL] ONLINE em 127.0.0.1:5432.' -ForegroundColor Green
  }

  # 2. Backend NestJS
  if (Test-BackendHealth -PortNumber $backendPort) {
    Write-Host ("[Backend] Ja estava ativo na porta {0} (reutilizado)." -f $backendPort) -ForegroundColor Green
  } else {
    Write-Host ("[Backend] Iniciando NestJS na porta {0}..." -f $backendPort) -ForegroundColor Cyan
    $beProc = Start-Process -FilePath 'npm.cmd' `
      -ArgumentList @('run', 'dev:backend') `
      -WorkingDirectory $repoRoot `
      -WindowStyle Hidden `
      -RedirectStandardOutput (Join-Path $logsDir 'backend.out.log') `
      -RedirectStandardError (Join-Path $logsDir 'backend.err.log') `
      -PassThru
    $startedProcs.Add($beProc)

    $beReady = $false
    for ($i = 0; $i -lt 120; $i++) {
      Start-Sleep -Milliseconds 500
      if (Test-BackendHealth -PortNumber $backendPort) {
        $beReady = $true
        break
      }
      if ($beProc.HasExited) { break }
    }
    if (-not $beReady) {
      throw ("Backend NestJS nao respondeu em http://127.0.0.1:{0}/api/v1/health." -f $backendPort)
    }
    Write-Host ("[Backend] ONLINE em http://127.0.0.1:{0}." -f $backendPort) -ForegroundColor Green
  }

  # 3. Frontend Next.js
  if (Test-FrontendReady -PortNumber $FrontendPort) {
    Write-Host ("[Frontend] Ja estava ativo na porta {0} (reutilizado)." -f $FrontendPort) -ForegroundColor Green
  } else {
    Write-Host ("[Frontend] Iniciando Next.js na porta {0}..." -f $FrontendPort) -ForegroundColor Cyan
    $feProc = Start-Process -FilePath 'npm.cmd' `
      -ArgumentList @('run', 'dev:frontend') `
      -WorkingDirectory $repoRoot `
      -WindowStyle Hidden `
      -RedirectStandardOutput (Join-Path $logsDir 'frontend.out.log') `
      -RedirectStandardError (Join-Path $logsDir 'frontend.err.log') `
      -PassThru
    $startedProcs.Add($feProc)

    $feReady = $false
    for ($i = 0; $i -lt 120; $i++) {
      Start-Sleep -Milliseconds 500
      if (Test-FrontendReady -PortNumber $FrontendPort) {
        $feReady = $true
        break
      }
      if ($feProc.HasExited) { break }
    }
    if (-not $feReady) {
      throw ("Frontend Next.js nao respondeu em http://127.0.0.1:{0}/login." -f $FrontendPort)
    }
    Write-Host ("[Frontend] ONLINE em http://127.0.0.1:{0}." -f $FrontendPort) -ForegroundColor Green
  }

  # 4. Tunel ngrok unico apontando para o Frontend (porta 3000)
  $existingTunnels = Get-NgrokTunnels
  $publicUrl = $null

  if ($existingTunnels.Count -gt 0) {
    $matching = $existingTunnels | Where-Object {
      $_.proto -eq 'https' -and $_.config -and $_.config.addr -match "(:|^)$FrontendPort$"
    } | Select-Object -First 1

    if ($matching) {
      $publicUrl = $matching.public_url
      Write-Host ("[ngrok] Tunel para porta {0} ja estava ativo (reutilizado)." -f $FrontendPort) -ForegroundColor Green
    } else {
      $otherAddrs = ($existingTunnels | ForEach-Object { $_.config.addr }) -join ', '
      throw ("Ja existe outro tunel ngrok em execucao ({0}). Encerre-o antes para abrir o tunel unico do frontend (porta {1})." -f $otherAddrs, $FrontendPort)
    }
  } else {
    Write-Host ("[ngrok] Iniciando tunel HTTPS unico para http://127.0.0.1:{0}..." -f $FrontendPort) -ForegroundColor Cyan
    $ngErr = Join-Path $logsDir 'ngrok.err.log'
    $ngProc = Start-Process -FilePath $ngrokExe `
      -ArgumentList @('http', "$FrontendPort") `
      -WorkingDirectory $repoRoot `
      -WindowStyle Hidden `
      -RedirectStandardError $ngErr `
      -PassThru
    $startedProcs.Add($ngProc)

    for ($i = 0; $i -lt 30; $i++) {
      Start-Sleep -Milliseconds 500
      $tunnels = Get-NgrokTunnels
      $httpsTunnel = $tunnels | Where-Object { $_.proto -eq 'https' } | Select-Object -First 1
      if ($httpsTunnel -and $httpsTunnel.public_url) {
        $publicUrl = $httpsTunnel.public_url
        break
      }
      if ($ngProc.HasExited) {
        $errText = if (Test-Path $ngErr) { (Get-Content -Path $ngErr -TotalCount 10 -ErrorAction SilentlyContinue) -join "`n" } else { '' }
        throw ("ngrok encerrou prematuramente: {0}" -f $errText)
      }
    }

    if (-not $publicUrl) {
      throw 'Tunel ngrok nao expos uma URL HTTPS em 127.0.0.1:4040.'
    }
  }

  $cleanUrl = $publicUrl.TrimEnd('/')
  Write-Host ''
  Write-Host '========================================================================' -ForegroundColor Green
  Write-Host '  CINEMATCH PRONTO PARA TESTES EXTERNOS (LINK UNICO)' -ForegroundColor Green
  Write-Host '========================================================================' -ForegroundColor Green
  Write-Host ("  PostgreSQL      : ONLINE (127.0.0.1:5432)")
  Write-Host ("  Backend NestJS  : ONLINE (127.0.0.1:{0})" -f $backendPort)
  Write-Host ("  Frontend Next   : ONLINE (127.0.0.1:{0})" -f $FrontendPort)
  Write-Host ("  Tunel ngrok     : ONLINE ({0} -> 127.0.0.1:{1})" -f $cleanUrl, $FrontendPort)
  Write-Host ''
  Write-Host ("  ENVIE ESTE LINK PARA SEUS AMIGOS : {0}" -f $cleanUrl) -ForegroundColor Cyan
  Write-Host ("  Webhook Clerk (mesmo tunel)      : {0}/api/v1/webhooks/clerk" -f $cleanUrl) -ForegroundColor Yellow
  Write-Host '  Inspector de trafego ngrok       : http://127.0.0.1:4040'
  Write-Host '========================================================================' -ForegroundColor Green

  if ($NoWait -or $startedProcs.Count -eq 0) {
    exit 0
  }

  Write-Host ''
  Write-Host 'Servicos iniciados por este script permanecem ativos. Pressione Ctrl+C para encerrar.' -ForegroundColor DarkGray
  while ($true) {
    Start-Sleep -Seconds 2
    foreach ($p in $startedProcs) {
      if ($p.HasExited) {
        Write-Host ("[AVISO] Processo PID {0} encerrou com codigo {1}." -f $p.Id, $p.ExitCode) -ForegroundColor Yellow
        exit 1
      }
    }
  }
} finally {
  if (-not $NoWait -and $startedProcs.Count -gt 0) {
    Write-Host ''
    Write-Host 'Encerrando processos iniciados por start-demo.ps1...' -ForegroundColor Yellow
    for ($i = $startedProcs.Count - 1; $i -ge 0; $i--) {
      $proc = $startedProcs[$i]
      if ($proc -and -not $proc.HasExited) {
        Stop-ProcessTree -ProcessId $proc.Id
      }
    }
    if (Test-Path $logsDir) {
      Remove-Item -Path $logsDir -Recurse -Force -ErrorAction SilentlyContinue
    }
  }
}
