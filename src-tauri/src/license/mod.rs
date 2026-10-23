//! B4 — Licença do Windows: edição e estado de ativação, SOMENTE LEITURA.
//!
//! Consulta o serviço de licenciamento do próprio Windows (o mesmo usado pelo `slmgr`), sem
//! executar programas externos, sem administrador e SEM ler a chave de produto: nem a completa,
//! nem os últimos caracteres. Também informa se existe uma chave gravada no firmware (apenas a
//! existência da tabela; o conteúdo nunca é lido). Nada é ativado, alterado ou removido.

mod parse;
mod win;

use parse::{best_index, channel_from_description, reason_code, status_kind};
use serde::Serialize;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LicenseInfo {
    pub read_at_ms: u64,
    /// Nome do computador (para identificar o arquivo salvo).
    pub computer: Option<String>,
    /// Ex.: "Windows 11 Pro".
    pub product_name: Option<String>,
    pub edition_id: Option<String>,
    pub display_version: Option<String>,
    pub build: Option<String>,
    /// "licensed" | "unlicensed" | "grace" | "notification" | "unknown"
    pub status: &'static str,
    /// Código bruto do Windows (`SLLICENSINGSTATUS`).
    pub status_code: u32,
    /// Ex.: "RETAIL", "OEM_DM", "VOLUME_KMSCLIENT".
    pub channel_raw: Option<String>,
    /// Ex.: "Varejo (Retail)".
    pub channel: Option<String>,
    /// Minutos até a licença expirar (KMS, avaliação) ou até o fim da carência; `None` = sem prazo.
    pub remaining_minutes: Option<u32>,
    /// Código (`HRESULT`) do motivo quando o Windows não está licenciado.
    pub reason_code: Option<u32>,
    /// Existe chave OEM no firmware (BIOS/UEFI)? Só a existência é verificada.
    pub firmware_key: Option<bool>,
    /// Quantos itens de licenciamento o Windows informou.
    pub items: u32,
}

fn collect() -> Result<LicenseInfo, String> {
    let items = win::read_licensing()?;
    let statuses: Vec<u32> = items.iter().map(|i| i.status).collect();
    let best = best_index(&statuses).map(|i| &items[i]).ok_or("O Windows não informou nenhum item de licenciamento.")?;
    let (channel_raw, channel) = best.description.as_deref().and_then(channel_from_description).unzip();
    let windows = crate::system::windows_info::read_windows().ok();
    let read_at_ms = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);

    Ok(LicenseInfo {
        read_at_ms,
        computer: crate::system::identity::read_computer_name().ok(),
        product_name: windows.as_ref().map(|w| w.product_name.clone()),
        edition_id: windows.as_ref().and_then(|w| w.edition.clone()),
        display_version: windows.as_ref().and_then(|w| w.display_version.clone()),
        build: windows.as_ref().and_then(|w| w.build.clone()),
        status: status_kind(best.status),
        status_code: best.status,
        channel_raw,
        channel,
        remaining_minutes: (best.grace_minutes > 0).then_some(best.grace_minutes),
        reason_code: if best.status == 1 { None } else { reason_code(best.reason) },
        firmware_key: win::firmware_key_present(),
        items: items.len() as u32,
    })
}

/// Lê a licença do Windows (somente leitura), em uma thread de bloqueio.
#[tauri::command]
pub async fn read_license() -> Result<LicenseInfo, String> {
    tauri::async_runtime::spawn_blocking(collect)
        .await
        .map_err(|e| format!("Falha ao ler a licença do Windows: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    #[test]
    fn leitura_real_nao_expoe_chave_de_produto() {
        let info = collect().expect("o serviço de licenciamento deve responder");
        assert!(info.items > 0);
        let json = serde_json::to_string(&info).unwrap().to_lowercase();
        for proibido in ["productkey", "partialproductkey", "password", "pkey"] {
            assert!(!json.contains(proibido), "campo proibido: {proibido}");
        }
        assert!(info.firmware_key.is_some());
    }

    /// Conferência manual: `cargo test --lib imprime_licenca -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn imprime_licenca() {
        println!("{:#?}", win::read_licensing());
        println!("{:#?}", collect());
    }
}
