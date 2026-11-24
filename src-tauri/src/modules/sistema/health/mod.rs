//! A6 — Saúde do HD: leitura S.M.A.R.T. SOMENTE LEITURA.
//!
//! Cada disco é aberto com acesso 0 (nem leitura nem escrita de dados) e consultado apenas por
//! DeviceIoControl de consulta:
//! - ATA/SATA: IOCTL_STORAGE_PREDICT_FAILURE (indicador de falha prevista + tabela de atributos);
//! - NVMe: log de saúde 02h via IOCTL_STORAGE_QUERY_PROPERTY (StorageDeviceProtocolSpecificProperty);
//!   se falhar, tenta IOCTL_STORAGE_PREDICT_FAILURE.
//! Não há comandos SMART de execução (autoteste, offline), escrita, CHKDSK nem reparo.

mod parse;

use parse::{ata_metrics, classify_failure, parse_nvme_health, parse_predict_failure, HealthMetrics, QueryFailure, SmartAttribute};
use serde::Serialize;

/// Resultado da consulta S.M.A.R.T. de um disco.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartReading {
    /// "available" | "unsupported" | "needsAdmin" | "error"
    pub status: &'static str,
    /// Origem quando disponível: "ata-smart" | "nvme-log".
    pub source: Option<&'static str>,
    /// Indicador de falha prevista pelo próprio disco (`None` se a fonte não o informa).
    pub predict_failure: Option<bool>,
    pub metrics: HealthMetrics,
    pub attributes: Vec<SmartAttribute>,
    /// Explicação para os estados sem dados.
    pub detail: Option<String>,
    /// Código de erro do Windows (quando houve falha).
    pub error_code: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskHealth {
    pub number: u32,
    pub model: Option<String>,
    pub vendor: Option<String>,
    pub size_bytes: u64,
    pub bus: Option<String>,
    /// "HDD" | "SSD" | "Desconhecido" (pela penalidade de busca informada pelo Windows).
    pub media_type: &'static str,
    pub removable: Option<bool>,
    pub smart: SmartReading,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskHealthReport {
    pub read_at_ms: u64,
    /// O app está rodando como administrador? (`None` se não foi possível saber)
    pub elevated: Option<bool>,
    pub disks: Vec<DiskHealth>,
}

const BUS_NVME: u32 = 17;

fn reading(status: &'static str, detail: String, error_code: Option<u32>) -> SmartReading {
    SmartReading {
        status,
        source: None,
        predict_failure: None,
        metrics: HealthMetrics::default(),
        attributes: Vec::new(),
        detail: Some(detail),
        error_code,
    }
}

/// Converte a falha de consulta em um estado explícito (nunca em "saudável").
fn failure_reading(code: u32, bus: Option<&str>) -> SmartReading {
    match classify_failure(code) {
        QueryFailure::NeedsAdmin => reading(
            "needsAdmin",
            "O Windows negou a consulta: este dado exige executar o app como administrador (não solicitado nesta versão).".into(),
            Some(code),
        ),
        QueryFailure::Unsupported => {
            let why = match bus {
                Some("USB") => "a ponte USB deste dispositivo não repassa os dados S.M.A.R.T.",
                _ => "o disco, o driver ou a interface de armazenamento não oferece esta consulta.",
            };
            reading("unsupported", format!("Consulta não suportada: {why}"), Some(code))
        }
        QueryFailure::Error => reading("error", format!("Falha na consulta (erro do Windows {code})."), Some(code)),
    }
}

fn from_predict(buf: &[u8]) -> SmartReading {
    match parse_predict_failure(buf) {
        Some((fail, attrs)) => SmartReading {
            status: "available",
            source: Some("ata-smart"),
            predict_failure: Some(fail),
            metrics: ata_metrics(&attrs),
            attributes: attrs,
            detail: None,
            error_code: None,
        },
        None => reading("error", "Resposta S.M.A.R.T. vazia ou incompleta.".into(), None),
    }
}

#[cfg(windows)]
fn read_smart(number: u32, bus_code: u32, bus: Option<&str>) -> SmartReading {
    use crate::system::disks::device::QueryHandle;
    const IOCTL_STORAGE_PREDICT_FAILURE: u32 = 0x002D_1100;
    const IOCTL_STORAGE_QUERY_PROPERTY: u32 = 0x002D_1400;

    let Some(h) = QueryHandle::open(&format!(r"\\.\PhysicalDrive{number}")) else {
        return reading("error", "Não foi possível abrir o disco para consulta.".into(), None);
    };

    if bus_code == BUS_NVME {
        match h.ioctl_result(IOCTL_STORAGE_QUERY_PROPERTY, Some(&parse::nvme_health_query()), parse::NVME_QUERY_LEN) {
            Ok(out) => {
                if let Some(m) = parse::nvme_protocol_data(&out).and_then(parse_nvme_health) {
                    return SmartReading {
                        status: "available",
                        source: Some("nvme-log"),
                        predict_failure: None,
                        metrics: m,
                        attributes: Vec::new(),
                        detail: None,
                        error_code: None,
                    };
                }
            }
            Err(code) if classify_failure(code) == QueryFailure::NeedsAdmin => return failure_reading(code, bus),
            Err(_) => {} // tenta o indicador genérico abaixo
        }
    }

    match h.ioctl_result(IOCTL_STORAGE_PREDICT_FAILURE, None, 516) {
        Ok(buf) => from_predict(&buf),
        Err(code) => failure_reading(code, bus),
    }
}

#[cfg(not(windows))]
fn read_smart(_number: u32, _bus_code: u32, _bus: Option<&str>) -> SmartReading {
    reading("unsupported", "Disponível apenas no Windows.".into(), None)
}

/// Lê todos os discos físicos (somente consultas).
pub fn read_all() -> DiskHealthReport {
    use crate::system::parse::{bus_type_name, media_type_from_seek_penalty};
    let read_at_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let elevated = crate::system::identity::read_privileges().ok().map(|p| p.is_elevated);
    let disks = crate::system::disks::probe_disks()
        .into_iter()
        .map(|d| {
            let bus = bus_type_name(d.bus_code);
            DiskHealth {
                number: d.number,
                model: d.model,
                vendor: d.vendor,
                size_bytes: d.size_bytes,
                bus: bus.map(str::to_string),
                media_type: media_type_from_seek_penalty(d.seek_penalty),
                removable: d.removable,
                smart: read_smart(d.number, d.bus_code, bus),
            }
        })
        .collect();
    DiskHealthReport { read_at_ms, elevated, disks }
}

/// Comando "Ler discos" (A6).
#[tauri::command]
pub async fn read_disk_health() -> Result<DiskHealthReport, String> {
    tauri::async_runtime::spawn_blocking(read_all)
        .await
        .map_err(|e| format!("Falha ao ler os discos: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn falhas_viram_estados_explicitos() {
        assert_eq!(failure_reading(5, Some("NVMe")).status, "needsAdmin");
        let usb = failure_reading(1, Some("USB"));
        assert_eq!(usb.status, "unsupported");
        assert!(usb.detail.unwrap().contains("ponte USB"));
        assert_eq!(failure_reading(1117, Some("SATA")).status, "unsupported");
        let e = failure_reading(21, None);
        assert_eq!((e.status, e.error_code), ("error", Some(21)));
        // Nenhum estado de falha carrega indicadores ou atributos.
        for r in [failure_reading(5, None), failure_reading(1, None), failure_reading(21, None)] {
            assert_eq!(r.metrics, HealthMetrics::default());
            assert!(r.attributes.is_empty() && r.predict_failure.is_none());
        }
    }

    #[test]
    fn resposta_vazia_vira_erro_e_nao_disponivel() {
        let r = from_predict(&[]);
        assert_eq!(r.status, "error");
        assert!(r.predict_failure.is_none());
    }

    #[test]
    fn json_usa_null_para_dado_ausente() {
        let r = from_predict(&[0, 0, 0, 0]);
        let json = serde_json::to_value(&r).unwrap();
        assert_eq!(json["status"], "available");
        assert!(json["metrics"]["temperatureC"].is_null());
        assert!(json["metrics"]["reallocatedSectors"].is_null());
    }

    /// Conferência manual: `cargo test --lib imprime_saude -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn imprime_saude() {
        println!("{}", serde_json::to_string_pretty(&read_all()).unwrap());
    }

    #[cfg(windows)]
    #[test]
    fn leitura_real_lista_os_discos_sem_inventar_dados() {
        let r = read_all();
        assert!(!r.disks.is_empty());
        for d in &r.disks {
            if d.smart.status != "available" {
                assert_eq!(d.smart.metrics, HealthMetrics::default(), "disco {}", d.number);
                assert!(d.smart.detail.is_some());
            }
        }
    }
}
