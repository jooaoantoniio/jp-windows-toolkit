# Gera o executavel UNICO (sem instalador) do JP Windows Toolkit: release\JP Windows Toolkit.exe
# Funciona em Windows 10 e 11, de 32 e de 64 bits, mesmo sem internet e sem o WebView2 instalado.
#   1. app de 64 bits   (tauri build --no-bundle)
#   2. app de 32 bits   (tauri build --no-bundle --target i686-pc-windows-msvc)
#   3. instaladores OFICIAIS do WebView2 Runtime (x64 e x86), baixados uma vez e com a assinatura da Microsoft conferida
#   4. lancador de 32 bits (launcher\) e, anexados ao final dele, os 4 arquivos acima + um bloco "JPTKPAY1"
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$payload = Join-Path $root 'launcher\payload'

function Invoke-Step([string]$label, [scriptblock]$command) {
  Write-Host "==> $label" -ForegroundColor Cyan
  & $command
  if ($LASTEXITCODE -ne 0) { throw "Falhou: $label (codigo $LASTEXITCODE)" }
}

# Baixa (se ainda nao existir) e SEMPRE confere a assinatura digital da Microsoft; arquivo invalido e apagado.
function Get-WebView2Installer([string]$url, [string]$dest) {
  if (-not (Test-Path -LiteralPath $dest)) {
    Write-Host "    baixando $(Split-Path -Leaf $dest) ..."
    $ProgressPreference = 'SilentlyContinue'
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile "$dest.download"
    Move-Item -LiteralPath "$dest.download" -Destination $dest -Force
  }
  $sig = Get-AuthenticodeSignature -LiteralPath $dest
  $subject = if ($sig.SignerCertificate) { [string]$sig.SignerCertificate.Subject } else { '' }
  if ($sig.Status -ne 'Valid' -or $subject -notmatch '(^|, )CN=Microsoft Corporation(,|$)') {
    Remove-Item -LiteralPath $dest -Force
    throw "Assinatura da Microsoft invalida em $(Split-Path -Leaf $dest) (situacao: $($sig.Status)). O arquivo foi apagado."
  }
  Write-Host "    $(Split-Path -Leaf $dest): assinatura da Microsoft valida"
}

Invoke-Step 'App de 64 bits' { npm.cmd run tauri -- build --no-bundle }
Invoke-Step 'App de 32 bits' { npm.cmd run tauri -- build --no-bundle --target i686-pc-windows-msvc }

New-Item -ItemType Directory -Force -Path $payload | Out-Null
Copy-Item -LiteralPath 'src-tauri\target\release\jp-windows-toolkit.exe' -Destination (Join-Path $payload 'app-x64.exe') -Force
Copy-Item -LiteralPath 'src-tauri\target\i686-pc-windows-msvc\release\jp-windows-toolkit.exe' -Destination (Join-Path $payload 'app-x86.exe') -Force

Write-Host '==> WebView2 Runtime (instaladores oficiais da Microsoft)' -ForegroundColor Cyan
Get-WebView2Installer 'https://go.microsoft.com/fwlink/?linkid=2124701' (Join-Path $payload 'webview2-x64.exe')
Get-WebView2Installer 'https://go.microsoft.com/fwlink/?linkid=2099617' (Join-Path $payload 'webview2-x86.exe')

Invoke-Step 'Lancador de 32 bits' { cargo build --release --target i686-pc-windows-msvc --manifest-path 'launcher\Cargo.toml' }

Write-Host '==> Montando o executavel unico' -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path 'release' | Out-Null
$out = Join-Path $root 'release\JP Windows Toolkit.exe'
$launcher = Join-Path $root 'launcher\target\i686-pc-windows-msvc\release\jp-windows-toolkit-portable.exe'
$parts = 'app-x64.exe', 'app-x86.exe', 'webview2-x64.exe', 'webview2-x86.exe' | ForEach-Object { Join-Path $payload $_ }

$fs = [IO.File]::Create($out)
try {
  $in = [IO.File]::OpenRead($launcher); try { $in.CopyTo($fs) } finally { $in.Dispose() }
  $entries = @()
  foreach ($p in $parts) {
    $offset = $fs.Position
    $in = [IO.File]::OpenRead($p); try { $in.CopyTo($fs) } finally { $in.Dispose() }
    $id = (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.Substring(0, 16).ToLowerInvariant()
    $entries += , @($offset, ($fs.Position - $offset), $id)
  }
  $bw = New-Object IO.BinaryWriter($fs)
  foreach ($e in $entries) {
    $bw.Write([UInt64]$e[0]); $bw.Write([UInt64]$e[1]); $bw.Write([Text.Encoding]::ASCII.GetBytes($e[2]))
  }
  $bw.Write([Text.Encoding]::ASCII.GetBytes('JPTKPAY1'))
  $bw.Flush()
} finally { $fs.Dispose() }

# Confere o arquivo final: 4 blocos no lugar, cada um com a arquitetura certa.
$env:JP_PORTABLE_EXE = $out
Invoke-Step 'Conferindo o executavel final' { cargo test --manifest-path 'launcher\Cargo.toml' --target-dir 'launcher\target\host-test' verify_package -- --ignored --nocapture }

$mb = [math]::Round((Get-Item -LiteralPath $out).Length / 1MB, 1)
Write-Host "Pronto: $out ($mb MB)" -ForegroundColor Green
