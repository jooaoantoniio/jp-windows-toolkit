//! E — scripts FIXOS do PowerShell. Nada é interpolado: os dados vêm das variáveis de ambiente
//! `JP_PRINTER`, `JP_IP`, `JP_PORT`, `JP_DRIVER` e `JP_DRIVERS` (lista separada por `|`), já validadas no Rust.
//! Impressoras e drivers são localizados por igualdade exata (`-eq`), nunca por curinga.
//!
//! Toda ação devolve JSON `{ ok, steps: [{ level, message }], ... }`: os passos vão para o registro de atividades.

/// Início comum: UTF-8, funções de passo, busca exata da impressora e controle do Spooler com limite de tempo.
const PRELUDE: &str = r#"
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$steps = New-Object System.Collections.Generic.List[object]
$extra = [ordered]@{}
function Step([string]$level, [string]$message) { $steps.Add([pscustomobject]@{ level = $level; message = $message }) }
function Find-Printer {
  $p = @(Get-Printer | Where-Object { $_.Name -eq $env:JP_PRINTER })
  if ($p.Count -eq 0) { throw "A impressora '$($env:JP_PRINTER)' não foi encontrada. Escaneie de novo." }
  return $p[0]
}
function Find-CimPrinter {
  $p = @(Get-CimInstance -ClassName Win32_Printer | Where-Object { $_.Name -eq $env:JP_PRINTER })
  if ($p.Count -eq 0) { throw "A impressora '$($env:JP_PRINTER)' não foi encontrada. Escaneie de novo." }
  return $p[0]
}
function Wait-Svc([string]$name, [string]$status, [int]$seconds) {
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while ($sw.Elapsed.TotalSeconds -lt $seconds) {
    if ((Get-Service -Name $name).Status -eq $status) { return $true }
    Start-Sleep -Milliseconds 300
  }
  return $false
}
function Stop-Spooler {
  Step 'info' 'Parando o serviço Spooler de Impressão...'
  Stop-Service -Name Spooler -Force -ErrorAction SilentlyContinue
  if (-not (Wait-Svc 'Spooler' 'Stopped' 20)) {
    Step 'warning' 'O Spooler não parou em 20 segundos. Último recurso: encerrando o processo spoolsv.exe.'
    Get-Process -Name spoolsv -ErrorAction SilentlyContinue | Stop-Process -Force
    if (-not (Wait-Svc 'Spooler' 'Stopped' 10)) { throw 'Não foi possível parar o Spooler.' }
  }
  Step 'success' 'Spooler parado.'
}
function Start-Spooler {
  Step 'info' 'Iniciando o serviço Spooler de Impressão...'
  Start-Service -Name Spooler
  if (-not (Wait-Svc 'Spooler' 'Running' 20)) { throw 'O Spooler não voltou a ficar em execução (Running).' }
  Step 'success' 'Spooler em execução (Running).'
}
function Port-Of($printer) {
  $port = @(Get-PrinterPort | Where-Object { $_.Name -eq $printer.PortName })
  if ($port.Count -eq 0) { return $null }
  return $port[0]
}
"#;

/// Fim comum: escreve o JSON de resultado (também quando houve erro, para os passos chegarem à interface).
fn wrap(body: &str) -> String {
    format!(
        "{PRELUDE}\ntry {{\n{body}\n  $out = [ordered]@{{ ok = $true; steps = $steps }}\n}} catch {{\n  Step 'error' $_.Exception.Message\n  $out = [ordered]@{{ ok = $false; steps = $steps }}\n}}\nforeach ($k in $extra.Keys) {{ $out[$k] = $extra[$k] }}\nConvertTo-Json -InputObject ([pscustomobject]$out) -Compress -Depth 5\n"
    )
}

/// Varredura (somente leitura): impressoras, porta/IP, status, fila, SNMP e serviços.
pub const SCAN: &str = r#"
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
  $cim = @{}
  foreach ($c in @(Get-CimInstance -ClassName Win32_Printer)) { $cim[$c.Name] = $c }
  $tcp = @{}
  foreach ($t in @(Get-CimInstance -ClassName Win32_TCPIPPrinterPort -ErrorAction SilentlyContinue)) { $tcp[$t.Name] = $t }
  $rows = @()
  foreach ($p in @(Get-Printer)) {
    $c = $cim[$p.Name]
    $port = @(Get-PrinterPort -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq $p.PortName })
    $address = $null
    if ($port.Count -gt 0 -and $port[0].PrinterHostAddress) { $address = [string]$port[0].PrinterHostAddress }
    elseif ($tcp.ContainsKey($p.PortName)) { $address = [string]$tcp[$p.PortName].HostAddress }
    $jobs = @(Get-PrintJob -PrinterObject $p -ErrorAction SilentlyContinue)
    $problem = @($jobs | Where-Object { [string]$_.JobStatus -match 'Error|Offline|PaperOut|Blocked|UserIntervention|Deleting' }).Count
    $snmp = $null
    if ($tcp.ContainsKey($p.PortName)) { $snmp = [bool]$tcp[$p.PortName].SNMPEnabled }
    $rows += [pscustomobject]@{
      name = [string]$p.Name
      driver = [string]$p.DriverName
      port = [string]$p.PortName
      address = $address
      shared = [bool]$p.Shared
      network = [bool]($p.Type -eq 'Connection')
      isDefault = [bool]($c -and $c.Default)
      workOffline = [bool]($c -and $c.WorkOffline)
      status = [string]$p.PrinterStatus
      printerStatus = $(if ($c) { [int]$c.PrinterStatus } else { $null })
      errorState = $(if ($c) { [int]$c.DetectedErrorState } else { $null })
      jobs = $jobs.Count
      problemJobs = $problem
      snmp = $snmp
    }
  }
  $services = @()
  foreach ($n in @('Spooler', 'PrintNotify', 'FDResPub', 'fdPHost', 'SSDPSRV', 'upnphost')) {
    $s = Get-Service -Name $n -ErrorAction SilentlyContinue
    if ($s) { $services += [pscustomobject]@{ name = $n; displayName = [string]$s.DisplayName; status = [string]$s.Status; startType = [string]$s.StartType } }
    else { $services += [pscustomobject]@{ name = $n; status = 'NotFound' } }
  }
  $spoolFiles = $null
  try { $spoolFiles = @(Get-ChildItem -LiteralPath (Join-Path $env:SystemRoot 'System32\spool\PRINTERS') -File -Force -ErrorAction Stop).Count } catch {}
  ConvertTo-Json -InputObject ([pscustomobject]@{ printers = @($rows); services = @($services); spoolFiles = $spoolFiles }) -Compress -Depth 4
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
"#;

/// Lista os drivers instalados e quantas impressoras usam cada um (somente leitura).
pub const LIST_DRIVERS: &str = r#"
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
  $printers = @(Get-Printer)
  $rows = @()
  foreach ($d in @(Get-PrinterDriver)) {
    $rows += [pscustomobject]@{ name = [string]$d.Name; usedBy = @($printers | Where-Object { $_.DriverName -eq $d.Name }).Count; builtin = [bool]([string]$d.Manufacturer -eq 'Microsoft') }
  }
  ConvertTo-Json -InputObject ([pscustomobject]@{ drivers = @($rows) }) -Compress -Depth 3
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
"#;

pub fn restart_spooler() -> String {
    wrap("  Stop-Spooler\n  Start-Spooler")
}

/// Garante o Spooler em execução e automático (passo 1 da correção automática).
pub fn ensure_spooler() -> String {
    wrap(
        r#"
  $s = Get-Service -Name Spooler
  if ($s.StartType -eq 'Disabled') { Set-Service -Name Spooler -StartupType Automatic; Step 'warning' 'O Spooler estava desativado: tipo de inicialização trocado para Automático.' }
  if ($s.Status -ne 'Running') { Step 'warning' "O Spooler estava $($s.Status)."; Start-Spooler } else { Step 'success' 'Spooler já estava em execução.' }
  foreach ($n in @('PrintNotify')) {
    $d = Get-Service -Name $n -ErrorAction SilentlyContinue
    if ($d -and $d.StartType -ne 'Disabled' -and $d.Status -ne 'Running') {
      try { Start-Service -Name $n; Step 'success' "Serviço $n iniciado." } catch { Step 'info' "Serviço $n não iniciou (ele inicia sozinho quando é necessário)." }
    }
  }"#,
    )
}

/// Limpa a fila travada: para o Spooler, apaga SÓ os arquivos de spool\PRINTERS (nunca a pasta) e inicia de novo.
pub fn clear_queue() -> String {
    wrap(
        r#"
  $dir = Join-Path $env:SystemRoot 'System32\spool\PRINTERS'
  Stop-Spooler
  $removed = 0
  $failed = 0
  try {
    foreach ($f in @(Get-ChildItem -LiteralPath $dir -File -Force -ErrorAction Stop)) {
      try { Remove-Item -LiteralPath $f.FullName -Force -ErrorAction Stop; $removed++ } catch { $failed++ }
    }
  } finally {
    Start-Spooler
  }
  $extra['removed'] = $removed
  if ($failed -gt 0) { Step 'warning' "$failed arquivo(s) não puderam ser apagados (em uso)." }
  Step 'success' "$removed arquivo(s) de trabalhos presos removidos de $dir."
"#,
    )
}

pub fn cancel_jobs() -> String {
    wrap(
        r#"
  $p = Find-Printer
  $jobs = @(Get-PrintJob -PrinterObject $p -ErrorAction SilentlyContinue)
  foreach ($j in $jobs) { Remove-PrintJob -InputObject $j -ErrorAction SilentlyContinue }
  $left = @(Get-PrintJob -PrinterObject $p -ErrorAction SilentlyContinue).Count
  $extra['count'] = $jobs.Count - $left
  if ($left -gt 0) { Step 'warning' "$left trabalho(s) continuam na fila. Use 'Limpar fila travada'." }
  Step 'success' "$($jobs.Count - $left) trabalho(s) cancelado(s) em '$($p.Name)'."
"#,
    )
}

/// Tira do modo "Usar impressora offline". Com `JP_PRINTER` vazio, vale para todas.
pub fn set_online() -> String {
    wrap(
        r#"
  $all = [string]::IsNullOrEmpty($env:JP_PRINTER)
  $targets = if ($all) { @(Get-CimInstance -ClassName Win32_Printer | Where-Object { $_.WorkOffline }) } else { @(Find-CimPrinter) }
  $count = 0
  foreach ($p in $targets) {
    if ($p.WorkOffline) {
      Set-CimInstance -InputObject $p -Property @{ WorkOffline = $false }
      $n = [string]$p.Name
      $check = @(Get-CimInstance -ClassName Win32_Printer | Where-Object { $_.Name -eq $n })
      if ($check.Count -gt 0 -and $check[0].WorkOffline) { Step 'warning' "O Windows não tirou '$n' do modo offline. Desmarque 'Usar impressora offline' na fila dela."; continue }
      Step 'success' "'$n' saiu do modo offline (conferido)."
      $count++
    } elseif (-not $all) { Step 'info' "'$($p.Name)' já não estava no modo offline." }
  }
  if ($all -and $count -eq 0) { Step 'info' 'Nenhuma impressora estava no modo offline.' }
  $extra['count'] = $count
"#,
    )
}

/// Desativa o status SNMP da porta TCP/IP da impressora e reinicia o Spooler.
pub fn disable_snmp() -> String {
    wrap(
        r#"
  $p = Find-Printer
  $port = @(Get-CimInstance -ClassName Win32_TCPIPPrinterPort | Where-Object { $_.Name -eq $p.PortName })
  if ($port.Count -eq 0) { throw "A porta '$($p.PortName)' não é uma porta TCP/IP padrão: não há SNMP para desativar." }
  if (-not $port[0].SNMPEnabled) { Step 'info' "O SNMP já estava desativado na porta '$($p.PortName)'." }
  else {
    Set-CimInstance -InputObject $port[0] -Property @{ SNMPEnabled = $false }
    $check = @(Get-CimInstance -ClassName Win32_TCPIPPrinterPort | Where-Object { $_.Name -eq $p.PortName })
    if ($check.Count -gt 0 -and $check[0].SNMPEnabled) { throw "O Windows não desativou o SNMP da porta '$($p.PortName)'." }
    Step 'success' "Status SNMP desativado na porta '$($p.PortName)' (conferido)."
    Stop-Spooler
    Start-Spooler
  }
"#,
    )
}

/// Página de teste pelo mesmo caminho do botão do Windows (printui.dll /k), na sessão do usuário.
/// O `PrintTestPage` do WMI NÃO é usado: ele roda no WmiPrvSE (sessão 0), devolve 0 sem nada entrar na
/// fila e trava em impressoras que pedem arquivo (PDF/XPS). O sucesso só é dado quando um trabalho novo
/// aparece na fila (ou o contador de trabalhos impressos da fila sobe).
pub fn test_page() -> String {
    wrap(
        r#"
  $p = Find-Printer
  $name = [string]$p.Name
  if ($name.Contains('"')) { throw 'O nome desta impressora tem aspas: imprima a página de teste por Dispositivos e Impressoras.' }
  $toFile = [string]$p.PortName -match '^(PORTPROMPT|FILE):$'
  function Printed-Count {
    $q = @(Get-CimInstance -ClassName Win32_PerfRawData_Spooler_PrintQueue -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq $name })
    if ($q.Count -gt 0) { return [long]$q[0].TotalJobsPrinted } else { return $null }
  }
  $before = @(Get-PrintJob -PrinterObject $p -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
  $printed = Printed-Count
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = Join-Path $env:SystemRoot 'System32\rundll32.exe'
  $psi.Arguments = "printui.dll,PrintUIEntry /k /n `"$name`""
  $psi.UseShellExecute = $true
  $proc = [System.Diagnostics.Process]::Start($psi)
  Step 'info' "Página de teste do Windows solicitada para '$name'."
  $job = $null
  $counted = $false
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while ($sw.Elapsed.TotalSeconds -lt 25) {
    $job = @(Get-PrintJob -PrinterObject $p -ErrorAction SilentlyContinue | Where-Object { $before -notcontains $_.Id }) | Select-Object -First 1
    if ($job) { break }
    $now = Printed-Count
    if ($null -ne $printed -and $null -ne $now -and $now -gt $printed) { $counted = $true; break }
    if ($proc.HasExited -and $sw.Elapsed.TotalSeconds -gt 5) { break }
    Start-Sleep -Milliseconds 250
  }
  if ($job) {
    Step 'success' "A página de teste entrou na fila de '$name' (trabalho $($job.Id), situação: $($job.JobStatus)). Confira se saiu no papel."
  } elseif ($counted) {
    Step 'success' "A página de teste foi enviada para '$name'. Confira se saiu no papel."
  } elseif ($toFile) {
    Step 'success' "'$name' imprime em arquivo: o Windows abriu a janela para escolher onde salvar a página de teste."
  } elseif (-not $proc.HasExited) {
    Step 'warning' "O Windows ainda está preparando a página de teste para '$name' (janela do Windows aberta?). Se não sair, confira o driver e a fila."
  } else {
    throw "O Windows não colocou a página de teste na fila de '$name'. Confira o driver, se a impressora não está pausada e o Spooler."
  }
"#,
    )
}

/// Define a impressora padrão e confere. Se "Deixar o Windows gerenciar minha impressora padrão" estiver
/// ligado, ele é desligado (configuração do próprio usuário), senão o Windows troca a padrão de volta sozinho.
pub fn set_default() -> String {
    wrap(
        r#"
  $p = Find-CimPrinter
  $key = 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Windows'
  $legacy = (Get-ItemProperty -Path $key -Name LegacyDefaultPrinterMode -ErrorAction SilentlyContinue).LegacyDefaultPrinterMode
  if ($legacy -ne 1) {
    Set-ItemProperty -Path $key -Name LegacyDefaultPrinterMode -Value 1 -Type DWord
    Step 'warning' "'Deixar o Windows gerenciar minha impressora padrão' foi desligado, para o Windows não trocar a padrão sozinho."
  }
  $r = Invoke-CimMethod -InputObject $p -MethodName SetDefaultPrinter
  if ($r.ReturnValue -ne 0) { throw "O Windows não definiu a impressora padrão (código $($r.ReturnValue))." }
  $now = @(Get-CimInstance -ClassName Win32_Printer | Where-Object { $_.Default } | ForEach-Object { [string]$_.Name })
  if ($now -notcontains [string]$p.Name) { throw "O Windows aceitou o pedido, mas a padrão continua sendo '$($now -join ', ')'." }
  Step 'success' "'$($p.Name)' agora é a impressora padrão (conferido)."
"#,
    )
}

/// Reinstala a impressora: guarda nome, driver e IP; remove; recria a porta TCP/IP e adiciona de novo.
pub fn reinstall() -> String {
    wrap(
        r#"
  $p = Find-Printer
  $port = Port-Of $p
  $ip = if ($port) { [string]$port.PrinterHostAddress } else { '' }
  if (-not $ip) { throw "A reinstalação automática só funciona com impressoras em porta TCP/IP (esta usa '$($p.PortName)')." }
  $name = [string]$p.Name; $driver = [string]$p.DriverName; $portName = [string]$p.PortName
  Step 'info' "Guardado: nome '$name', driver '$driver', porta '$portName', IP $ip."
  Remove-Printer -InputObject $p
  Step 'success' "Impressora '$name' removida."
  if (@(Get-Printer | Where-Object { $_.PortName -eq $portName }).Count -eq 0) {
    Remove-PrinterPort -Name $portName -ErrorAction SilentlyContinue
  }
  if (@(Get-PrinterPort | Where-Object { $_.Name -eq $portName }).Count -eq 0) {
    Add-PrinterPort -Name $portName -PrinterHostAddress $ip
    Step 'success' "Porta TCP/IP '$portName' recriada para $ip."
  }
  Add-Printer -Name $name -DriverName $driver -PortName $portName
  Step 'success' "Impressora '$name' adicionada de novo com o driver '$driver'."
"#,
    )
}

/// Recria a porta TCP/IP com um IP novo (JP_IP / JP_PORT) e liga a impressora a ela.
pub fn recreate_port() -> String {
    wrap(
        r#"
  $p = Find-Printer
  $old = [string]$p.PortName
  if (@(Get-PrinterPort | Where-Object { $_.Name -eq $env:JP_PORT }).Count -eq 0) {
    Add-PrinterPort -Name $env:JP_PORT -PrinterHostAddress $env:JP_IP
    Step 'success' "Porta TCP/IP '$($env:JP_PORT)' criada para $($env:JP_IP)."
  } else { Step 'info' "A porta '$($env:JP_PORT)' já existia e foi reaproveitada." }
  Set-Printer -InputObject $p -PortName $env:JP_PORT
  Step 'success' "'$($p.Name)' agora usa a porta '$($env:JP_PORT)' (antes: '$old')."
  if ($old -ne $env:JP_PORT -and @(Get-Printer | Where-Object { $_.PortName -eq $old }).Count -eq 0) {
    $tcpOld = @(Get-CimInstance -ClassName Win32_TCPIPPrinterPort | Where-Object { $_.Name -eq $old })
    if ($tcpOld.Count -gt 0) { Remove-PrinterPort -Name $old -ErrorAction SilentlyContinue; Step 'info' "Porta antiga '$old' removida (nenhuma impressora usava)." }
  }
"#,
    )
}

/// Adiciona impressora por IP com um driver já instalado (JP_IP, JP_PORT, JP_DRIVER, JP_PRINTER = nome novo).
pub fn add_by_ip() -> String {
    wrap(
        r#"
  if (@(Get-PrinterDriver | Where-Object { $_.Name -eq $env:JP_DRIVER }).Count -eq 0) { throw "O driver '$($env:JP_DRIVER)' não está instalado." }
  if (@(Get-Printer | Where-Object { $_.Name -eq $env:JP_PRINTER }).Count -gt 0) { throw "Já existe uma impressora chamada '$($env:JP_PRINTER)'." }
  if (@(Get-PrinterPort | Where-Object { $_.Name -eq $env:JP_PORT }).Count -eq 0) {
    Add-PrinterPort -Name $env:JP_PORT -PrinterHostAddress $env:JP_IP
    Step 'success' "Porta TCP/IP '$($env:JP_PORT)' criada para $($env:JP_IP)."
  }
  Add-Printer -Name $env:JP_PRINTER -DriverName $env:JP_DRIVER -PortName $env:JP_PORT
  Step 'success' "Impressora '$($env:JP_PRINTER)' adicionada em $($env:JP_IP) com o driver '$($env:JP_DRIVER)'."
"#,
    )
}

/// Remove drivers órfãos da lista JP_DRIVERS (`|`), conferindo de novo que nenhuma impressora usa cada um.
pub fn remove_orphan_drivers() -> String {
    wrap(
        r#"
  $count = 0
  foreach ($name in @($env:JP_DRIVERS -split '\|' | Where-Object { $_ })) {
    if (@(Get-Printer | Where-Object { $_.DriverName -eq $name }).Count -gt 0) { Step 'warning' "'$name' está em uso por uma impressora e não foi removido."; continue }
    $d = @(Get-PrinterDriver | Where-Object { $_.Name -eq $name })
    if ($d.Count -eq 0) { Step 'info' "'$name' não está mais instalado."; continue }
    if (@($d | Where-Object { [string]$_.Manufacturer -eq 'Microsoft' }).Count -gt 0) { Step 'warning' "'$name' é um driver do próprio Windows e não é removido."; continue }
    try { foreach ($x in $d) { Remove-PrinterDriver -InputObject $x -ErrorAction Stop }; Step 'success' "Driver '$name' removido."; $count++ }
    catch { Step 'warning' "Não foi possível remover '$name': $($_.Exception.Message)" }
  }
  $extra['count'] = $count
"#,
    )
}

/// Serviços de descoberta de rede como Automático e em execução.
pub fn enable_discovery() -> String {
    wrap(
        r#"
  foreach ($n in @('FDResPub', 'fdPHost', 'SSDPSRV', 'upnphost')) {
    $s = Get-Service -Name $n -ErrorAction SilentlyContinue
    if (-not $s) { Step 'warning' "Serviço $n não existe neste Windows."; continue }
    Set-Service -Name $n -StartupType Automatic
    if ($s.Status -ne 'Running') { Start-Service -Name $n }
    if (Wait-Svc $n 'Running' 15) { Step 'success' "$n ($($s.DisplayName)): Automático e em execução." }
    else { Step 'warning' "$n foi configurado como Automático, mas não iniciou." }
  }
"#,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn all() -> Vec<(&'static str, String)> {
        vec![
            ("scan", SCAN.to_string()),
            ("drivers", LIST_DRIVERS.to_string()),
            ("restart", restart_spooler()),
            ("ensure", ensure_spooler()),
            ("clear", clear_queue()),
            ("cancel", cancel_jobs()),
            ("online", set_online()),
            ("snmp", disable_snmp()),
            ("test", test_page()),
            ("default", set_default()),
            ("reinstall", reinstall()),
            ("port", recreate_port()),
            ("add", add_by_ip()),
            ("orphans", remove_orphan_drivers()),
            ("discovery", enable_discovery()),
        ]
    }

    #[test]
    fn impressora_e_driver_sempre_por_igualdade_exata() {
        for (n, s) in all() {
            assert!(!s.contains("-Name $env:JP_PRINTER") || s.contains("Add-Printer -Name $env:JP_PRINTER"), "{n}: não use -Name com o nome vindo da interface (aceita curinga)");
            assert!(!s.contains("-like"), "{n}: sem comparação por curinga");
            assert!(!s.contains("Invoke-Expression") && !s.contains("iex "), "{n}: sem execução de texto");
        }
    }

    #[test]
    fn limpeza_apaga_so_arquivos_da_pasta_printers() {
        let s = clear_queue();
        assert!(s.contains("Get-ChildItem -LiteralPath $dir -File"), "só arquivos");
        assert!(s.contains("System32\\spool\\PRINTERS"));
        assert!(!s.contains("Remove-Item -LiteralPath $dir"), "nunca apaga a pasta");
        assert!(!s.contains("-Recurse"));
        assert!(s.contains("} finally {\n    Start-Spooler"), "o Spooler volta mesmo se a limpeza falhar");
    }

    #[test]
    fn spooler_mata_processo_so_como_ultimo_recurso() {
        let p = PRELUDE;
        let stop = p.find("Stop-Service -Name Spooler").unwrap();
        let kill = p.find("Get-Process -Name spoolsv").unwrap();
        assert!(kill > stop && p[stop..kill].contains("Wait-Svc 'Spooler' 'Stopped' 20"), "espera parar antes de encerrar o processo");
        assert!(p.contains("Último recurso"), "avisa no registro");
    }

    #[test]
    fn todas_as_acoes_devolvem_passos_mesmo_com_erro() {
        for (n, s) in all().into_iter().skip(2) {
            assert!(s.contains("} catch {\n  Step 'error'"), "{n}");
            assert!(s.contains("ConvertTo-Json -InputObject ([pscustomobject]$out)"), "{n}");
        }
    }

    #[test]
    fn pagina_de_teste_pelo_printui_e_conferida_na_fila() {
        let s = test_page();
        assert!(!s.contains("PrintTestPage"), "o PrintTestPage do WMI devolve 0 sem imprimir (sessão 0)");
        assert!(s.contains("printui.dll,PrintUIEntry /k /n"));
        assert!(s.contains("Get-PrintJob -PrinterObject $p") && s.contains("$before -notcontains $_.Id"), "só dá sucesso com trabalho novo na fila");
    }

    #[test]
    fn acoes_conferem_o_resultado() {
        assert!(set_default().contains("(conferido)") && set_default().contains("LegacyDefaultPrinterMode"));
        assert!(set_online().contains("(conferido)"));
        assert!(disable_snmp().contains("(conferido)"));
    }

    /// Sintaxe de todos os scripts no parser do PowerShell: `cargo test --lib scripts_sem_erro_de_sintaxe -- --ignored`
    #[test]
    #[ignore]
    fn scripts_sem_erro_de_sintaxe() {
        for (n, s) in all() {
            let check = "$e = $null; [void][System.Management.Automation.Language.Parser]::ParseInput($env:JP_SCRIPT, [ref]$null, [ref]$e); if ($e.Count) { $e | ForEach-Object { $_.Message } } else { 'OK' }";
            let out = crate::ps::run_powershell(check, std::time::Duration::from_secs(60), &[("JP_SCRIPT", s.as_str())]).unwrap();
            assert_eq!(out.trim(), "OK", "{n}: {out}");
        }
    }

    #[test]
    fn leitura_nao_altera_nada() {
        for s in [SCAN, LIST_DRIVERS] {
            for proibido in ["Set-", "Remove-", "Stop-", "Start-", "Add-", "Invoke-CimMethod"] {
                assert!(!s.contains(proibido), "leitura não pode conter {proibido}");
            }
        }
    }
}
