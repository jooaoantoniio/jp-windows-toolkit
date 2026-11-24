# Gera uma nova versao do Toolkit Tecnico (Windows 64 bits) com UM comando:  build.bat   (ou: npm run release)
#
#   dist\Toolkit Tecnico <versao> (64 bits).exe   -> executavel UNICO, sem instalar; pede administrador ao abrir
#                                                   e ja leva o WebView2 (funciona sem internet)
#   dist\Toolkit Tecnico <versao> - Instalador.exe -> instalador (NSIS) com atalho na Area de Trabalho e no Menu Iniciar
#   dist\Formatacao.exe, Sistema.exe, ...         -> um executavel unico por modulo (so esse modulo no menu),
#                                                   um para cada pasta de src\modules (nome = pasta). Versao LEVE:
#                                                   WebView2 pelo instalador pequeno (precisa de internet so se o PC
#                                                   nao tiver WebView2) e AnyDesk/3DP Chip so onde sao usados.
#                                                   O completo continua com tudo embutido (funciona sem internet).
#   dist\SHA256 <versao>.txt                       -> hash de todos os arquivos (para conferir depois de copiar)
#
# A versao vem do package.json (ver scripts\sync-version.mjs). Para mudar:  build.bat -Version 1.2.0
# Opcoes:  -SkipTests    (pula testes e checagem de tipos)
#          -SkipModules  (gera so o completo e o instalador; bem mais rapido)
#
# (Arquivo so com ASCII de proposito: o Windows PowerShell 5.1 le .ps1 sem BOM como ANSI.)
param([string]$Version = '', [switch]$SkipTests, [switch]$SkipModules)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$product = "Toolkit T$([char]0x00E9)cnico"

function Invoke-Step([string]$label, [scriptblock]$command) {
  Write-Host "==> $label" -ForegroundColor Cyan
  & $command
  if ($LASTEXITCODE -ne 0) { throw "Falhou: $label (codigo $LASTEXITCODE)" }
}

# 1. Versao unica em todos os arquivos
if ($Version) { Invoke-Step "Versao $Version" { node scripts/sync-version.mjs $Version } }
else { Invoke-Step 'Sincronizando a versao' { node scripts/sync-version.mjs } }
$ver = (Get-Content -Raw -LiteralPath 'package.json' | ConvertFrom-Json).version

# 2. Testes
if (-not $SkipTests) {
  Invoke-Step 'Testes' { npm.cmd test }
  Invoke-Step 'Checagem de tipos' { npm.cmd run typecheck }
}

$portableScript = Join-Path $PSScriptRoot 'build-portable.ps1'
$appPayload = Join-Path $root 'launcher\payload\app-x64.exe'
$appHashes = @{}
$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force -Path $dist | Out-Null
$env:VITE_TOOLKIT_MODULES = ''   # app completo (nao herda edicao do terminal)

# 3. Executavel unico de 64 bits, completo (app + lancador + WebView2 embutido) -> release\
Invoke-Step 'Executavel unico completo (64 bits)' { powershell -NoProfile -ExecutionPolicy Bypass -File $portableScript -X64Only }
$appHashes['completo'] = (Get-FileHash -LiteralPath $appPayload -Algorithm SHA256).Hash
$portableOut = Join-Path $dist "$product $ver (64 bits).exe"
Copy-Item -LiteralPath (Join-Path $root 'release\JP Windows Toolkit (64 bits).exe') -Destination $portableOut -Force

# 4. Instalador NSIS do app completo (reaproveita a compilacao do passo 3)
Invoke-Step 'Instalador (NSIS)' { npm.cmd run tauri -- build --bundles nsis }
$setup = Get-ChildItem -LiteralPath 'src-tauri\target\release\bundle\nsis' -Filter "*_${ver}_x64-setup.exe" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $setup) { throw "Instalador da versao $ver nao encontrado em src-tauri\target\release\bundle\nsis" }
$setupOut = Join-Path $dist "$product $ver - Instalador.exe"
Copy-Item -LiteralPath $setup.FullName -Destination $setupOut -Force
$outputs = @(@{ File = $portableOut; Edition = '' }, @{ File = $setupOut; Edition = '' })

# 5. Um executavel unico por modulo: cada pasta de src\modules com module.ts (nome do .exe = pasta, sem acento)
if (-not $SkipModules) {
  foreach ($dir in Get-ChildItem -LiteralPath (Join-Path $root 'src\modules') -Directory | Sort-Object Name) {
    $moduleTs = Join-Path $dir.FullName 'module.ts'
    if (-not (Test-Path -LiteralPath $moduleTs)) { continue }
    $id = $dir.Name
    $m = [regex]::Match((Get-Content -Raw -Encoding UTF8 -LiteralPath $moduleTs), 'label:\s*"([^"]+)"')
    if (-not $m.Success) { throw "label nao encontrado em $moduleTs" }
    # Nao usar $label aqui: dentro do bloco de Invoke-Step, $label e o parametro da propria funcao.
    $moduleLabel = $m.Groups[1].Value
    $file = $id.Substring(0, 1).ToUpper() + $id.Substring(1)
    # Versao leve: WebView2 pelo instalador pequeno (baixa se faltar) e, se o modulo nao usa o painel de
    # programas incluidos (AnyDesk/3DP Chip), app compilado sem eles.
    $usesEmbedded = [bool](Get-ChildItem -LiteralPath $dir.FullName -Recurse -Include *.ts, *.tsx | Select-String -SimpleMatch 'EmbeddedProgramPanel' -List)
    $light = @('-OnlineWebView2')
    if (-not $usesEmbedded) { $light += '-NoEmbeddedPrograms' }
    Invoke-Step "Modulo $file" { powershell -NoProfile -ExecutionPolicy Bypass -File $portableScript -Edition $id -EditionName $moduleLabel -OutName $file @light }
    $hash = (Get-FileHash -LiteralPath $appPayload -Algorithm SHA256).Hash
    # Cada edicao tem a interface propria embutida no app: binario igual a outro = o build nao trocou a interface.
    foreach ($k in $appHashes.Keys) { if ($appHashes[$k] -eq $hash) { throw "O app do modulo $id saiu igual ao de '$k' (interface nao foi recompilada)" } }
    $appHashes[$id] = $hash
    $out = Join-Path $dist "$file.exe"
    Copy-Item -LiteralPath (Join-Path $root "release\$file.exe") -Destination $out -Force
    $outputs += @{ File = $out; Edition = $moduleLabel }
  }
}

# 6. Confere nome e versao gravados nos .exe e gera os hashes
$lines = @()
foreach ($o in $outputs) {
  $f = $o.File
  $info = (Get-Item -LiteralPath $f).VersionInfo
  if ($info.ProductName -ne $product) { throw "Nome errado em $(Split-Path -Leaf $f): '$($info.ProductName)'" }
  if (-not ([string]$info.ProductVersion).StartsWith($ver)) { throw "Versao errada em $(Split-Path -Leaf $f): '$($info.ProductVersion)' (esperado $ver)" }
  if ($o.Edition -and -not ([string]$info.FileDescription).EndsWith($o.Edition)) { throw "Descricao errada em $(Split-Path -Leaf $f): '$($info.FileDescription)'" }
  $hash = (Get-FileHash -LiteralPath $f -Algorithm SHA256).Hash
  $lines += "$hash  $(Split-Path -Leaf $f)"
  $mb = [math]::Round((Get-Item -LiteralPath $f).Length / 1MB, 1)
  Write-Host ("    {0}  ({1} MB, versao {2})" -f (Split-Path -Leaf $f), $mb, $info.ProductVersion)
}
[IO.File]::WriteAllLines((Join-Path $dist "SHA256 $ver.txt"), $lines, (New-Object Text.UTF8Encoding($false)))

Write-Host "Pronto: $dist" -ForegroundColor Green
