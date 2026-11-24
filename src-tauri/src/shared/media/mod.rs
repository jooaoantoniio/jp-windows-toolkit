//! A2 — Pendrive Virtual: FASE DE IDENTIFICAÇÃO (somente leitura).
//!
//! Este módulo seleciona e inspeciona uma ISO e identifica dispositivos
//! candidatos. NÃO existe operação de gravação, formatação ou particionamento:
//! a futura gravação ficará em um módulo separado e deverá revalidar o
//! dispositivo (número, modelo, tamanho) e as regras de elegibilidade.
//!
//! O caminho da ISO fica guardado no backend (`MediaState`); a interface recebe
//! apenas os dados para exibição e nunca envia caminhos de arquivo.

mod devices;
mod iso;
mod parse;
mod pnp;

use serde::Serialize;
use std::sync::Mutex;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IsoInfo {
    pub file_name: String,
    pub size_bytes: u64,
    /// "ISO 9660 + UDF" | "UDF" | "ISO 9660"
    pub format: &'static str,
    pub volume_label: Option<String>,
    /// Unidade onde a ISO está (ex.: "C:"); `None` para caminhos de rede.
    pub drive: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaVolume {
    pub letter: String,
    pub label: Option<String>,
    pub file_system: Option<String>,
    pub total_bytes: u64,
    pub free_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaDevice {
    pub number: u32,
    pub model: Option<String>,
    pub size_bytes: u64,
    pub bus: Option<String>,
    pub removable: Option<bool>,
    /// Número de série informado pelo dispositivo (`None` = não disponível).
    pub serial_number: Option<String>,
    /// ID da instância PnP do disco (`None` = não disponível).
    pub pnp_id: Option<String>,
    pub volumes: Vec<MediaVolume>,
    pub is_system_disk: bool,
    pub holds_iso: bool,
    pub eligible: bool,
    pub reasons: Vec<String>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaListing {
    pub read_at_ms: u64,
    pub system_disk: Option<u32>,
    pub iso_disk: Option<u32>,
    pub devices: Vec<MediaDevice>,
}

struct SelectedIso {
    #[allow(dead_code)] // usado pela futura gravação (não implementada)
    path: String,
    info: IsoInfo,
}

/// Estado do backend: a ISO selecionada (caminho + dados).
#[derive(Default)]
pub struct MediaState(Mutex<Option<SelectedIso>>);

/// Abre o seletor nativo e inspeciona a ISO escolhida. `Ok(None)` = cancelado.
/// Em caso de arquivo inválido, a seleção anterior é descartada.
#[tauri::command]
pub async fn select_iso(window: tauri::WebviewWindow, state: tauri::State<'_, MediaState>) -> Result<Option<IsoInfo>, String> {
    #[cfg(windows)]
    let owner = window.hwnd().ok().map(|h| h.0 as isize);
    #[cfg(not(windows))]
    let owner = {
        let _ = &window;
        None
    };

    let picked = tauri::async_runtime::spawn_blocking(move || iso::pick_file(owner))
        .await
        .map_err(|e| format!("Falha ao abrir o seletor de arquivos: {e}"))??;
    let Some(path) = picked else { return Ok(None) };

    let inspected = tauri::async_runtime::spawn_blocking({
        let path = path.clone();
        move || iso::inspect(&path)
    })
    .await
    .map_err(|e| format!("Falha ao inspecionar o arquivo: {e}"))?;

    let mut guard = state.0.lock().map_err(|_| "Estado interno indisponível.".to_string())?;
    match inspected {
        Ok(info) => {
            *guard = Some(SelectedIso { path, info: info.clone() });
            Ok(Some(info))
        }
        Err(e) => {
            *guard = None;
            Err(e)
        }
    }
}

/// Limpa a ISO selecionada.
#[tauri::command]
pub fn clear_iso(state: tauri::State<'_, MediaState>) -> Result<(), String> {
    *state.0.lock().map_err(|_| "Estado interno indisponível.".to_string())? = None;
    Ok(())
}

/// Lista discos e calcula a elegibilidade (considerando a ISO selecionada).
#[tauri::command]
pub async fn list_media_candidates(state: tauri::State<'_, MediaState>) -> Result<MediaListing, String> {
    let iso = state
        .0
        .lock()
        .map_err(|_| "Estado interno indisponível.".to_string())?
        .as_ref()
        .map(|s| s.info.clone());
    tauri::async_runtime::spawn_blocking(move || devices::list(iso.as_ref()))
        .await
        .map_err(|e| format!("Falha ao listar dispositivos: {e}"))
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    /// Conferência manual: `cargo test --lib imprime_listagem -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn imprime_listagem() {
        println!("{}", serde_json::to_string_pretty(&devices::list(None)).unwrap());
    }

    #[test]
    fn listagem_real_bloqueia_o_disco_do_sistema() {
        let l = devices::list(None);
        let sys = l.system_disk.expect("o disco do sistema deve ser identificado nesta máquina");
        let d = l.devices.iter().find(|d| d.number == sys).expect("disco do sistema listado");
        assert!(d.is_system_disk && !d.eligible, "{d:?}");
    }

    /// A A2 expõe número de série e ID PnP (identidade do destino); ausência vira `null`, nunca texto inventado.
    #[test]
    fn listagem_real_traz_identificadores_ou_null() {
        let l = devices::list(None);
        let json = serde_json::to_value(&l).unwrap();
        for d in json["devices"].as_array().unwrap() {
            for key in ["serialNumber", "pnpId"] {
                let v = &d[key];
                assert!(v.is_null() || v.as_str().is_some_and(|s| !s.trim().is_empty()), "{key}: {v}");
            }
        }
        // Nesta máquina o disco do sistema (SATA interno) tem ID PnP.
        let sys = l.system_disk.unwrap();
        assert!(l.devices.iter().find(|d| d.number == sys).unwrap().pnp_id.is_some());
    }

    #[test]
    fn inspecao_recusa_arquivo_que_nao_e_iso() {
        let dir = std::env::temp_dir().join("jp-toolkit-teste-a2");
        std::fs::create_dir_all(&dir).unwrap();
        let fake = dir.join("nao-e-iso.iso");
        std::fs::write(&fake, vec![b'x'; 64 * 1024]).unwrap();
        let err = iso::inspect(fake.to_str().unwrap()).unwrap_err();
        assert!(err.contains("não é uma imagem ISO"), "{err}");
        let txt = dir.join("nota.txt");
        std::fs::write(&txt, b"texto").unwrap();
        assert!(iso::inspect(txt.to_str().unwrap()).unwrap_err().contains("extensão .iso"));
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn inspecao_aceita_iso_sintetica_valida() {
        let dir = std::env::temp_dir().join("jp-toolkit-teste-a2-ok");
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("sintetica.iso");
        let mut data = vec![0u8; 64 * 1024];
        let pvd = 16 * 2048;
        data[pvd] = 1;
        data[pvd + 1..pvd + 6].copy_from_slice(b"CD001");
        data[pvd + 40..pvd + 47].copy_from_slice(b"TESTE_1");
        let nsr = 18 * 2048;
        data[nsr + 1..nsr + 6].copy_from_slice(b"NSR02");
        std::fs::write(&path, &data).unwrap();
        let info = iso::inspect(path.to_str().unwrap()).unwrap();
        assert_eq!(info.format, "ISO 9660 + UDF");
        assert_eq!(info.volume_label.as_deref(), Some("TESTE_1"));
        std::fs::remove_dir_all(&dir).ok();
    }
}
