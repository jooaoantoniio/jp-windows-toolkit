# Gera o executavel UNICO (sem instalador) do JP Windows Toolkit, mesmo sem internet e sem o WebView2 instalado.
#
#   npm run build:portable       -> release\JP Windows Toolkit.exe            (Windows 10/11 de 32 e de 64 bits)
#   npm run build:portable:x64   -> release\JP Windows Toolkit (64 bits).exe  (so Windows 10/11 de 64 bits; menor)
#
# Etapas:
#   1. app de 64 bits   (tauri build --no-bundle)
#   2. app de 32 bits   (tauri build --no-bundle --target i686-pc-windows-msvc)            [nao com -X64Only]
#   3. instaladores OFICIAIS do WebView2 Runtime, baixados uma vez e com a assinatura da Microsoft conferida
#   4. lancador (launcher\) e, anexados ao final dele, os arquivos acima + um bloco "JPTKPAY1".
#      Completo: lancador de 32 bits (roda em qualquer Windows). Com -X64Only: lancador nativo de 64 bits.
#
# Edicao de UM modulo (so 64 bits):  -Edition formatacao -EditionName "<nome>" -OutName Formatacao
#   -> release\Formatacao.exe, com so esse modulo no menu (VITE_TOOLKIT_MODULES) e o nome nos dados do .exe.
#
# Versoes leves (usadas nos .exe de modulo):
#   -OnlineWebView2      em vez do instalador completo do WebView2 (~205 MB, offline), leva o instalador pequeno
#                        oficial da Microsoft (Evergreen Bootstrapper, ~2 MB), que BAIXA o runtime se o PC nao tiver.
#   -NoEmbeddedPrograms  compila o app sem o AnyDesk e o 3DP Chip incluidos (~14 MB; so Formatacao e Sistema usam).
param([switch]$X64Only, [string]$Edition = '', [string]$EditionName = '', [string]$OutName = '',
  [switch]$OnlineWebView2, [switch]$NoEmbeddedPrograms)
if ($Edition) { $X64Only = $true }

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$payload = Join-Path $root 'launcher\payload'

# Sempre definidas (vazias = app completo), para nao herdar a edicao de um build anterior.
$env:VITE_TOOLKIT_MODULES = $Edition
$env:JP_EDITION_NAME = $EditionName
$env:JP_EDITION_FILE = $OutName
$env:JP_WEBVIEW2_ONLINE = if ($OnlineWebView2) { '1' } else { '' }
# Argumentos repassados ao cargo pelo tauri (depois do --): sem a feature embedded-programs.
$cargoArgs = if ($NoEmbeddedPrograms) { @('--', '--no-default-features') } else { @() }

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

Invoke-Step 'App de 64 bits' { npm.cmd run tauri -- build --no-bundle @cargoArgs }
New-Item -ItemType Directory -Force -Path $payload | Out-Null
Copy-Item -LiteralPath 'src-tauri\target\release\jp-windows-toolkit.exe' -Destination (Join-Path $payload 'app-x64.exe') -Force
if (-not $X64Only) {
  Invoke-Step 'App de 32 bits' { npm.cmd run tauri -- build --no-bundle --target i686-pc-windows-msvc @cargoArgs }
  Copy-Item -LiteralPath 'src-tauri\target\i686-pc-windows-msvc\release\jp-windows-toolkit.exe' -Destination (Join-Path $payload 'app-x86.exe') -Force
}

Write-Host '==> WebView2 Runtime (instaladores oficiais da Microsoft)' -ForegroundColor Cyan
if ($OnlineWebView2) {
  # Evergreen Bootstrapper: programa de 32 bits que roda em qualquer Windows e baixa o runtime certo.
  $wv2x64 = Join-Path $payload 'webview2-bootstrapper.exe'
  Get-WebView2Installer 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' $wv2x64
} else {
  $wv2x64 = Join-Path $payload 'webview2-x64.exe'
  Get-WebView2Installer 'https://go.microsoft.com/fwlink/?linkid=2124701' $wv2x64
}
if (-not $X64Only) {
  Get-WebView2Installer 'https://go.microsoft.com/fwlink/?linkid=2099617' (Join-Path $payload 'webview2-x86.exe')
}

# Completo: lancador de 32 bits. So 64 bits: lancador nativo de 64 bits.
$launcherTarget = if ($X64Only) { 'x86_64-pc-windows-msvc' } else { 'i686-pc-windows-msvc' }
Invoke-Step "Lancador ($launcherTarget)" { cargo build --release --target $launcherTarget --manifest-path 'launcher\Cargo.toml' }

Write-Host '==> Montando o executavel unico' -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path 'release' | Out-Null
$outName = if ($OutName) { "$OutName.exe" } elseif ($X64Only) { 'JP Windows Toolkit (64 bits).exe' } else { 'JP Windows Toolkit.exe' }
$out = Join-Path $root "release\$outName"
$launcher = Join-Path $root "launcher\target\$launcherTarget\release\jp-windows-toolkit-portable.exe"
# Ordem fixa dos blocos: app x64, app x86, WebView2 x64, WebView2 x86. $null = bloco ausente (so 64 bits).
$parts = @(
  (Join-Path $payload 'app-x64.exe'),
  $(if ($X64Only) { $null } else { Join-Path $payload 'app-x86.exe' }),
  $wv2x64,
  $(if ($X64Only) { $null } else { Join-Path $payload 'webview2-x86.exe' })
)

$fs = [IO.File]::Create($out)
try {
  $in = [IO.File]::OpenRead($launcher); try { $in.CopyTo($fs) } finally { $in.Dispose() }
  $entries = @()
  foreach ($p in $parts) {
    if (-not $p) { $entries += , @([UInt64]0, [UInt64]0, '0000000000000000'); continue }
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

# Confere o arquivo final: blocos no lugar, cada um com a arquitetura certa (e, so 64 bits, sem blocos de 32).
$env:JP_PORTABLE_EXE = $out
$env:JP_PORTABLE_ONLY64 = if ($X64Only) { '1' } else { '0' }
$env:JP_PORTABLE_WV2_ONLINE = if ($OnlineWebView2) { '1' } else { '0' }
Invoke-Step 'Conferindo o executavel final' { cargo test --manifest-path 'launcher\Cargo.toml' --target-dir 'launcher\target\host-test' verify_package -- --ignored --nocapture }

$mb = [math]::Round((Get-Item -LiteralPath $out).Length / 1MB, 1)
Write-Host "Pronto: $out ($mb MB)" -ForegroundColor Green
