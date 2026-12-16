//! Limpeza e otimização das unidades (telas: F4 — Limpeza de Sistema; C1 usa só o `script`). Este arquivo é a fase de ANÁLISE: mede o tamanho de cada categoria, SOMENTE LEITURA.
//! A remoção está em `clean` e a otimização das unidades em `optimize`.
//! Aqui nenhum arquivo é apagado, movido ou alterado. Os locais vêm de uma lista fixa (sem nenhum dado
//! da interface), são resolvidos por variáveis de ambiente do Windows e percorridos sem seguir
//! links simbólicos nem junções. A varredura tem limite de itens e de tempo, para nunca travar.

pub(crate) mod clean;
pub(crate) mod recycle;
pub(crate) mod optimize;
pub(crate) mod script;

use crate::drivers::OpError;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const MAX_ENTRIES: u64 = 500_000;
const MAX_TIME: Duration = Duration::from_secs(40);

/// Categorias da tela C1 (mesmos `id` de `cleanupPlan.ts`): é o que a análise mede quando nada é pedido.
pub(super) const CATEGORY_IDS: [&str; 5] = ["temp-usuario", "temp-sistema", "wu-cache", "miniaturas", "relatorios-erro"];

/// Todas as categorias que o backend sabe limpar, na ordem fixa. As três últimas são usadas pela Limpeza de
/// Sistema do módulo Desempenho (F4): só são medidas ou limpas quando pedidas pelo `id`.
/// - `cache-shaders`: cache de shaders do DirectX (o Windows recria quando precisa);
/// - `logs-antigos`: arquivos de `%SystemRoot%Logs` com mais de 30 dias (os recentes ficam para diagnóstico);
/// - `lixeira`: a Lixeira de todas as unidades, pela API do Windows (exige autorização explícita na interface).
pub(crate) const ALL_IDS: [&str; 8] = ["temp-usuario", "temp-sistema", "wu-cache", "miniaturas", "relatorios-erro", "cache-shaders", "logs-antigos", "lixeira"];

/// Idade mínima dos arquivos removidos em logs antigos.
pub(super) const LOG_MIN_AGE: Duration = Duration::from_secs(30 * 24 * 60 * 60);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CategorySize {
    pub id: &'static str,
    /// "ok" | "missing" | "denied" | "partial" (limite de itens/tempo atingido)
    pub status: &'static str,
    pub bytes: u64,
    pub files: u64,
    /// Itens que não puderam ser lidos (em uso ou sem permissão).
    pub unreadable: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupAnalysis {
    pub read_at_ms: u64,
    pub categories: Vec<CategorySize>,
}

fn env_path(name: &str) -> Option<PathBuf> {
    std::env::var_os(name).filter(|v| !v.is_empty()).map(PathBuf::from)
}

/// Pasta (e filtro de nome opcional) de cada categoria.
pub(super) fn location(id: &str) -> Option<(PathBuf, Option<&'static str>)> {
    match id {
        "temp-usuario" => env_path("TEMP").map(|p| (p, None)),
        "temp-sistema" => env_path("SystemRoot").map(|p| (p.join("Temp"), None)),
        "wu-cache" => env_path("SystemRoot").map(|p| (p.join("SoftwareDistribution").join("Download"), None)),
        "miniaturas" => env_path("LOCALAPPDATA").map(|p| (p.join("Microsoft").join("Windows").join("Explorer"), Some("thumbcache_"))),
        "relatorios-erro" => env_path("ProgramData").map(|p| (p.join("Microsoft").join("Windows").join("WER"), None)),
        "cache-shaders" => env_path("LOCALAPPDATA").map(|p| (p.join("D3DSCache"), None)),
        "logs-antigos" => env_path("SystemRoot").map(|p| (p.join("Logs"), None)),
        // A Lixeira não é uma pasta comum: é medida e esvaziada pela API do Windows (ver `recycle`).
        _ => None,
    }
}

#[cfg(windows)]
pub(super) fn is_reparse_point(md: &std::fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    md.file_attributes() & 0x400 != 0
}

#[cfg(not(windows))]
pub(super) fn is_reparse_point(md: &std::fs::Metadata) -> bool {
    md.file_type().is_symlink()
}

/// Idade mínima dos arquivos considerados em cada categoria (`None` = todos).
pub(super) fn min_age(id: &str) -> Option<Duration> {
    (id == "logs-antigos").then_some(LOG_MIN_AGE)
}

/// O arquivo é mais velho que `age` (pela data de modificação)? Sem data legível, é considerado recente.
pub(super) fn old_enough(md: &std::fs::Metadata, age: Option<Duration>) -> bool {
    match age {
        None => true,
        Some(age) => md.modified().ok().and_then(|m| SystemTime::now().duration_since(m).ok()).is_some_and(|d| d >= age),
    }
}

/// Soma os arquivos de `root`. Com `prefix`, considera só arquivos da própria pasta com esse início de nome;
/// com `age`, só arquivos mais velhos que isso.
fn measure(root: &Path, prefix: Option<&str>, age: Option<Duration>) -> CategorySize {
    let mut size = CategorySize { id: "", status: "ok", bytes: 0, files: 0, unreadable: 0 };
    let started = Instant::now();
    let mut seen: u64 = 0;
    let mut stack = vec![root.to_path_buf()];
    let mut first = true;
    while let Some(dir) = stack.pop() {
        let entries = match std::fs::read_dir(&dir) {
            Ok(e) => e,
            Err(e) => {
                if first {
                    size.status = if e.kind() == std::io::ErrorKind::NotFound { "missing" } else { "denied" };
                    return size;
                }
                size.unreadable += 1;
                continue;
            }
        };
        first = false;
        for entry in entries {
            seen += 1;
            if seen > MAX_ENTRIES || started.elapsed() > MAX_TIME {
                size.status = "partial";
                return size;
            }
            let Ok(entry) = entry else {
                size.unreadable += 1;
                continue;
            };
            let Ok(md) = std::fs::symlink_metadata(entry.path()) else {
                size.unreadable += 1;
                continue;
            };
            if is_reparse_point(&md) {
                continue; // nunca segue links nem junções
            }
            if md.is_dir() {
                if prefix.is_none() {
                    stack.push(entry.path());
                }
            } else if md.is_file() {
                let matches = prefix.map_or(true, |p| entry.file_name().to_string_lossy().to_lowercase().starts_with(p)) && old_enough(&md, age);
                if matches {
                    size.bytes += md.len();
                    size.files += 1;
                }
            }
        }
    }
    size
}

fn analyze(ids: &[&'static str]) -> CleanupAnalysis {
    let categories = ids
        .iter()
        .map(|&id| match (id, location(id)) {
            ("lixeira", _) => match recycle::query() {
                Some((bytes, files)) => CategorySize { id, status: "ok", bytes, files, unreadable: 0 },
                None => CategorySize { id, status: "denied", bytes: 0, files: 0, unreadable: 0 },
            },
            (_, Some((path, prefix))) => CategorySize { id, ..measure(&path, prefix, min_age(id)) },
            (_, None) => CategorySize { id, status: "missing", bytes: 0, files: 0, unreadable: 0 },
        })
        .collect();
    CleanupAnalysis { read_at_ms: SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0), categories }
}

/// Mede as categorias de limpeza (somente leitura), em uma thread de bloqueio. Sem `ids`, mede as
/// categorias da tela C1; com `ids`, só as pedidas (validadas contra a lista fixa).
#[tauri::command]
pub async fn analyze_cleanup(ids: Option<Vec<String>>) -> Result<CleanupAnalysis, OpError> {
    let ids: Vec<&'static str> = match ids {
        None => CATEGORY_IDS.to_vec(),
        Some(list) => clean::normalize_ids(&list).map_err(|m| OpError { code: "INVALID_REQUEST", message: m, recoverable: false })?,
    };
    tauri::async_runtime::spawn_blocking(move || analyze(&ids))
        .await
        .map_err(|e| OpError { code: "READ_FAILED", message: format!("Falha ao analisar a limpeza: {e}"), recoverable: true })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn temp_tree(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("jp-cleanup-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(p.join("sub")).unwrap();
        p
    }

    #[test]
    fn soma_recursiva_sem_alterar_nada() {
        let root = temp_tree("soma");
        fs::write(root.join("a.tmp"), [0u8; 100]).unwrap();
        fs::write(root.join("sub").join("b.tmp"), [0u8; 50]).unwrap();
        let r = measure(&root, None, None);
        assert_eq!((r.status, r.bytes, r.files), ("ok", 150, 2));
        assert!(root.join("a.tmp").exists() && root.join("sub").join("b.tmp").exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn filtro_de_prefixo_ignora_outros_arquivos_e_subpastas() {
        let root = temp_tree("prefixo");
        fs::write(root.join("thumbcache_32.db"), [0u8; 10]).unwrap();
        fs::write(root.join("outro.db"), [0u8; 99]).unwrap();
        fs::write(root.join("sub").join("thumbcache_x.db"), [0u8; 99]).unwrap();
        let r = measure(&root, Some("thumbcache_"), None);
        assert_eq!((r.bytes, r.files), (10, 1));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn logs_antigos_so_conta_arquivos_com_mais_de_30_dias() {
        let root = temp_tree("idade");
        fs::write(root.join("novo.log"), [0u8; 10]).unwrap();
        let r = measure(&root, None, Some(LOG_MIN_AGE));
        assert_eq!((r.bytes, r.files), (0, 0), "arquivo de hoje não entra");
        assert_eq!(measure(&root, None, None).files, 1);
        assert_eq!(min_age("logs-antigos"), Some(LOG_MIN_AGE));
        assert_eq!(min_age("temp-usuario"), None);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn pasta_inexistente_e_informada() {
        let r = measure(&std::env::temp_dir().join("jp-cleanup-nao-existe-xyz"), None, None);
        assert_eq!(r.status, "missing");
    }

    #[test]
    fn todas_as_categorias_tem_local_fixo() {
        for id in ALL_IDS.iter().filter(|&&id| id != "lixeira") {
            assert!(location(id).is_some() || cfg!(not(windows)), "sem local para {id}");
        }
        assert!(location("lixeira").is_none(), "a Lixeira só pela API do Windows");
        assert!(ALL_IDS.starts_with(&CATEGORY_IDS), "as categorias da C1 continuam as mesmas");
        assert!(location("documentos").is_none());
    }
}
