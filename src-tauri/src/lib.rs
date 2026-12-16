//! Backend do Toolkit Técnico (JP Windows Toolkit).
//!
//! Comandos expostos à interface:
//! - `ping`: teste de comunicação;
//! - `get_system_drive`: unidade onde o Windows está instalado (leitura);
//! - `get_system_snapshot`: leitura do computador para a aba B (leitura);
//! - `open_official_link`: abre no navegador padrão a página oficial de um
//!   programa da aba D, a partir de um identificador da lista fixa;
//! - `select_iso` / `clear_iso` / `list_media_candidates`: A5 (Pendrive Bootável),
//!   identifica a ISO e os discos (somente leitura; a gravação é feita no Rufus);
//! - `check_driver_backup` / `pick_backup_folder` / `export_drivers` /
//!   `open_driver_backup_folder`: A2, exportação dos drivers de terceiros com
//!   o DISM (apenas cópia; nenhum driver é removido ou alterado);
//! - `list_devices`: B2, inventário PnP de dispositivos e drivers (leitura);
//! - `open_activation_settings` / `try_online_activation`: B4 (Licença e Ativação), ativação SOMENTE oficial
//!   (Configurações > Ativação e `slmgr /ato`; nunca instala chave nem usa KMS);
//! - `download_anydesk` / `open_anydesk_folder`: B10, baixa o instalador OFICIAL do AnyDesk e confere a
//!   assinatura (não executa nem instala nada);
//! - `open_embedded_program`: AnyDesk e 3DP Chip INCLUÍDOS no app (sem download nem pasta): grava a cópia,
//!   confere a assinatura digital e abre o programa;
//! - `install_pack` / `cancel_pack_install`: A7, instala programas fixos pelo winget (administrador,
//!   confirmação e um por vez); `download_pack_installer` / `run_pack_installer`: instalador oficial do
//!   fabricante (só CCleaner) com assinatura conferida, quando o winget recusa por hash;
//! - `restart_pc` / `cancel_restart`: botão Reiniciar PC, agenda o reinício em 30 s (shutdown /r, sem /f) e
//!   permite cancelar (shutdown /a);
//! - `check_destination_folder`: confere uma pasta de destino (somente leitura; usado por B8 e pelo driver de rede do A2);
//! - `generate_battery_report`: B8, relatório oficial de bateria do Windows (powercfg) na pasta escolhida;
//! - `list_network_drivers` / `export_network_drivers`: A2 (modo só rede), copia o driver de rede (pnputil /export-driver,
//!   administrador) para uma subpasta nova do destino; nada é removido ou instalado;
//! - `check_app` / `launch_app`: B9 (HWMonitor), localiza o programa, confere a
//!   assinatura do fabricante e o abre (sem argumentos);
//! - `check_rufus` / `launch_rufus`: A5 (Pendrive Bootável), localiza o Rufus, confere a assinatura de "Akeo Consulting" e o
//!   abre (o app nunca grava nem formata pendrives);
//! - `analyze_cleanup`: C4, tamanho das categorias de limpeza (somente leitura;
//!   nenhum arquivo é apagado);
//! - `scan_user_folders` / `check_user_backup` / `export_user_backup` /
//!   `cancel_user_backup` / `open_user_backup_folder`: A1, CÓPIA das pastas do
//!   usuário (os originais nunca são alterados nem apagados).
//!
//! Novas operações devem ser adicionadas em módulos separados, começando pelas
//! de somente leitura, e registradas explicitamente em `generate_handler!`.
//!
//! Plugins: `opener` é usado apenas pelo Rust. A interface não recebe
//! permissões `opener:*` (ver capabilities/default.json).
//!
//! Organização (espelha a interface, `src/core` e `src/modules`):
//! - `shared/`: o que é usado por mais de um módulo (PowerShell, logs, unidade do sistema, leitura do
//!   computador, pastas de destino, downloads, programas incluídos, reinício…). Não se chama `core` porque
//!   esse nome é reservado no Rust;
//! - `modules/<módulo>/`: o backend das ferramentas de cada aba (A–F). F (Desempenho) expõe os comandos
//!   `perf_*`: painel em tempo real, diagnóstico, otimização, inicialização, serviços, rede, histórico e relatório.
//!
//! Os `use` abaixo mantêm os caminhos curtos (`crate::system`, `printers::…`) usados no código.

mod modules;
mod shared;

use modules::desempenho;
use modules::formatacao::{netdriver, userbackup};
use modules::impressoras::printers;
use modules::manutencao::{activation, anydesk, cleanup};
use modules::sistema::{battery, eventlog, health, license, memslots, programs};
use modules::uteis::{appkit, packapps, rufus};
use shared::{
    bitlocker, devices, drivers, embedded, installer_download, logging, media, netdiag, official_links, power, ps,
    system, system_drive, webview_data,
};

#[tauri::command]
fn ping() -> String {
    format!("Toolkit Técnico backend v{}", env!("CARGO_PKG_VERSION"))
}

#[tauri::command]
fn get_system_drive() -> Result<system_drive::SystemDriveInfo, String> {
    system_drive::read_system_drive()
}

/// Coleta em uma thread de bloqueio, para não travar a interface.
#[tauri::command]
async fn get_system_snapshot() -> Result<system::SystemSnapshot, String> {
    tauri::async_runtime::spawn_blocking(system::collect)
        .await
        .map_err(|e| format!("Falha ao executar a leitura do sistema: {e}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // A janela é criada aqui (`"create": false` no tauri.conf.json) para escolher uma pasta de dados do
        // WebView2 em que se consegue gravar; ver `webview_data`.
        .setup(|app| {
            let config = app.config().app.windows.first().cloned().ok_or("nenhuma janela definida no tauri.conf.json")?;
            // Tenta cada pasta de dados em que se consegue gravar; se o WebView2 recusar uma, passa para a próxima.
            let mut last_err = None;
            for dir in webview_data::writable_dirs() {
                match tauri::WebviewWindowBuilder::from_config(app.handle(), &config)?.data_directory(dir).build() {
                    Ok(_) => return Ok(()),
                    Err(e) => last_err = Some(e),
                }
            }
            // Nenhuma serviu (ou nenhuma aceitou gravação): último recurso, o padrão do Tauri.
            match tauri::WebviewWindowBuilder::from_config(app.handle(), &config)?.build() {
                Ok(_) => Ok(()),
                Err(e) => Err(last_err.unwrap_or(e).into()),
            }
        })
        .plugin(tauri_plugin_opener::init())
        .manage(media::MediaState::default())
        .manage(drivers::DriverBackupState::default())
        .manage(userbackup::UserBackupState::default())
        .manage(cleanup::clean::CleanupState::default())
        .manage(installer_download::DownloadState::default())
        .manage(battery::BatteryState::default())
        .manage(netdriver::NetDriverState::default())
        .manage(packapps::PackState::default())
        .manage(desempenho::live::LiveState::default())
        .manage(desempenho::network::NetState::default())
        .manage(desempenho::optimize::OptimizeState::default())
        .manage(desempenho::report::ReportState::default())
        .invoke_handler(tauri::generate_handler![
            ping,
            get_system_drive,
            get_system_snapshot,
            official_links::open_official_link,
            media::select_iso,
            media::clear_iso,
            media::list_media_candidates,
            health::read_disk_health,
            drivers::check_driver_backup,
            drivers::pick_backup_folder,
            drivers::export_drivers,
            drivers::open_driver_backup_folder,
            devices::list_devices,
            system::report::save_text_report,
            programs::list_programs,
            license::read_license,
            memslots::read_memory_slots,
            printers::printers_scan,
            printers::printers_net_test,
            printers::printers_action,
            printers::printers_list_drivers,
            printers::printers_advanced,
            printers::printers_registry_fix,
            printers::printers_registry_revert,
            printers::printers_registry_last,
            printers::printers_open,
            netdiag::list_network_adapters,
            netdiag::run_connectivity_test,
            eventlog::read_critical_events,
            bitlocker::read_bitlocker,
            power::restart_pc,
            power::cancel_restart,
            drivers::check_destination_folder,
            battery::generate_battery_report,
            battery::open_battery_report,
            netdriver::list_network_drivers,
            netdriver::export_network_drivers,
            netdriver::open_netdriver_folder,
            appkit::check_app,
            appkit::launch_app,
            rufus::check_rufus,
            rufus::launch_rufus,
            packapps::install_pack,
            packapps::cancel_pack_install,
            packapps::download_pack_installer,
            packapps::run_pack_installer,
            anydesk::download_anydesk,
            anydesk::open_anydesk_folder,
            embedded::open_embedded_program,
            activation::open_activation_settings,
            activation::try_online_activation,
            activation::change_edition_to_pro,
            cleanup::analyze_cleanup,
            cleanup::clean::run_cleanup,
            cleanup::clean::cancel_cleanup,
            cleanup::script::run_cleanup_script,
            cleanup::optimize::list_optimization,
            cleanup::optimize::run_optimization,
            userbackup::scan_user_folders,
            userbackup::scan_browser_bookmarks,
            userbackup::check_user_backup,
            userbackup::export_user_backup,
            userbackup::cancel_user_backup,
            userbackup::open_user_backup_folder,
            userbackup::save_equipment_report,
            desempenho::live::perf_live,
            desempenho::live::perf_temperatures,
            desempenho::diag::perf_diagnose,
            desempenho::diag::perf_pending_updates,
            desempenho::startup::perf_startup_list,
            desempenho::startup::perf_startup_set,
            desempenho::startup::perf_startup_open,
            desempenho::services::perf_services_list,
            desempenho::services::perf_service_set,
            desempenho::network::perf_net_tool,
            desempenho::network::perf_net_cancel,
            desempenho::network::perf_net_quality,
            desempenho::optimize::perf_optimize,
            desempenho::optimize::perf_optimize_cancel,
            desempenho::history::perf_history,
            desempenho::history::perf_history_revert,
            desempenho::history::perf_restore_point,
            desempenho::history::perf_restore_points,
            desempenho::history::perf_open_system_restore,
            desempenho::report::perf_save_report,
            desempenho::report::perf_open_report
        ])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Toolkit Técnico");
}
