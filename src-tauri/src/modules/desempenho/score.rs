//! F1 — classificação do diagnóstico (funções puras, testadas sem o Windows).
//!
//! Começa em 100 e desconta por problema encontrado. Qualquer problema crítico (antivírus desligado, disco
//! com falha, pouco espaço no disco do sistema, imagem do Windows danificada) limita a nota a "Crítico".
//! Cada problema vem com uma recomendação específica e, quando existe, a ferramenta do app que resolve.

use super::diag::{Diagnosis, POWER_SAVER};
use serde::Serialize;

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Finding {
    /// "ok" | "atencao" | "critico"
    pub level: &'static str,
    /// Área: "Memória", "Armazenamento", "Segurança"...
    pub area: &'static str,
    pub message: String,
    pub recommendation: Option<String>,
    /// Cartão do app que ajuda a resolver (ex.: "desempenho-limpeza").
    pub tool: Option<&'static str>,
}

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Assessment {
    pub score: u32,
    /// "excelente" | "bom" | "atencao" | "critico"
    pub rating: &'static str,
    pub label: &'static str,
    pub findings: Vec<Finding>,
}

const GIB: u64 = 1024 * 1024 * 1024;

pub fn rating_of(score: u32, has_critical: bool) -> (&'static str, &'static str) {
    if has_critical || score < 50 {
        ("critico", "Crítico")
    } else if score < 70 {
        ("atencao", "Atenção")
    } else if score < 85 {
        ("bom", "Bom")
    } else {
        ("excelente", "Excelente")
    }
}

pub fn assess(d: &Diagnosis) -> Assessment {
    let mut f: Vec<Finding> = Vec::new();
    let mut penalty: u32 = 0;
    let mut add = |penalty_points: u32, level: &'static str, area: &'static str, message: String, rec: Option<&str>, tool: Option<&'static str>| {
        penalty += penalty_points;
        f.push(Finding { level, area, message, recommendation: rec.map(Into::into), tool });
    };

    // Memória
    if let (Some(total), Some(free)) = (d.ram_total_bytes, d.ram_free_bytes) {
        let used = 100.0 - (free as f64 / total as f64 * 100.0);
        if used >= 90.0 {
            add(20, "critico", "Memória", format!("Memória em uso: {used:.0}%."), Some("Feche programas pesados (veja os que mais usam memória) e revise a inicialização."), Some("desempenho-inicializacao"));
        } else if used >= 80.0 {
            add(10, "atencao", "Memória", format!("Memória em uso: {used:.0}%."), Some("Revise os programas abertos e os que iniciam com o Windows."), Some("desempenho-inicializacao"));
        }
        if total < 4 * GIB + GIB / 2 {
            add(15, "atencao", "Memória", format!("Pouca memória instalada ({:.1} GB).", total as f64 / GIB as f64), Some("Para Windows 10/11, recomenda-se 8 GB ou mais: considere ampliar a memória."), None);
        } else if total < 8 * GIB - GIB / 2 {
            add(5, "atencao", "Memória", format!("Memória instalada: {:.1} GB.", total as f64 / GIB as f64), Some("8 GB ou mais deixam o Windows 11 e navegadores mais fluidos."), None);
        }
    }

    // Armazenamento
    if let Some(v) = d.volumes.iter().find(|v| v.system) {
        let pct = if v.size_bytes > 0 { v.free_bytes as f64 / v.size_bytes as f64 * 100.0 } else { 100.0 };
        if pct < 10.0 || v.free_bytes < 10 * GIB {
            add(25, "critico", "Armazenamento", format!("Pouco espaço livre em {}: ({:.1} GB, {pct:.0}%).", v.letter, v.free_bytes as f64 / GIB as f64), Some("Faça a Limpeza de Sistema e mova arquivos pessoais grandes para outro disco."), Some("desempenho-limpeza"));
        } else if pct < 20.0 {
            add(10, "atencao", "Armazenamento", format!("Espaço livre em {}: {pct:.0}%.", v.letter), Some("Faça a Limpeza de Sistema para recuperar espaço."), Some("desempenho-limpeza"));
        }
    }
    for disk in d.disks.iter().filter(|x| x.health.as_deref().is_some_and(|h| h != "Healthy")) {
        add(30, "critico", "Armazenamento", format!("Disco '{}' com saúde: {}.", disk.model, disk.health.as_deref().unwrap_or("?")), Some("Faça backup imediatamente e confira a Saúde do HD (B7)."), Some("saude-hd"));
    }
    if d.system_disk_kind.as_deref() == Some("HDD") {
        add(10, "atencao", "Armazenamento", "O Windows está num HD mecânico.".into(), Some("Trocar por SSD é a melhoria de desempenho mais perceptível. Enquanto isso, desfragmente o HD."), Some("desempenho-limpeza"));
    }

    // Segurança
    let av_active = d.security.antivirus.iter().any(|(_, on)| *on) || d.security.defender_realtime == Some(true);
    if !av_active && (d.security.defender_realtime.is_some() || !d.security.antivirus.is_empty()) {
        add(30, "critico", "Segurança", "Nenhum antivírus com proteção em tempo real ativa.".into(), Some("Ative a proteção em tempo real do Microsoft Defender ou do antivírus instalado."), None);
    }
    if d.security.defender_signature_age_days.is_some_and(|a| a > 7) && d.security.defender_realtime == Some(true) {
        add(5, "atencao", "Segurança", format!("Definições do Defender com {} dias.", d.security.defender_signature_age_days.unwrap_or(0)), Some("Atualize pelo Windows Update ou pela Segurança do Windows."), None);
    }
    let off: Vec<&str> = d.security.firewall.iter().filter(|(_, on)| !on).map(|(n, _)| n.as_str()).collect();
    if !off.is_empty() {
        add(15, "atencao", "Segurança", format!("Firewall desligado nos perfis: {}.", off.join(", ")), Some("Ligue o Firewall do Windows (ou confirme que outro firewall corporativo está ativo)."), None);
    }

    // Integridade e atualizações
    match d.image_health.as_deref() {
        Some("Repairable") => add(20, "critico", "Integridade", "A imagem do Windows tem danos reparáveis (DISM).".into(), Some("Execute como administrador: DISM /Online /Cleanup-Image /RestoreHealth e depois sfc /scannow."), None),
        Some("NonRepairable") => add(35, "critico", "Integridade", "A imagem do Windows tem danos NÃO reparáveis.".into(), Some("Faça backup e considere reinstalar o Windows (aba Formatação)."), None),
        _ => {}
    }
    if !d.reboot_pending.is_empty() {
        add(5, "atencao", "Integridade", format!("Reinicialização pendente: {}.", d.reboot_pending.join(", ")), Some("Reinicie o computador para concluir atualizações e instalações."), None);
    }

    // Inicialização e uso
    if let Some(n) = d.startup_enabled {
        if n > 10 {
            add(10, "atencao", "Inicialização", format!("{n} programas iniciam com o Windows."), Some("Desligue os que não são usados logo ao ligar o PC."), Some("desempenho-inicializacao"));
        } else if n > 6 {
            add(5, "atencao", "Inicialização", format!("{n} programas iniciam com o Windows."), Some("Revise a lista de inicialização."), Some("desempenho-inicializacao"));
        }
    }
    if let Some(p) = d.top_cpu.first().filter(|p| p.cpu_percent.unwrap_or(0.0) >= 50.0) {
        add(5, "atencao", "Processos", format!("'{}' usando {:.0}% da CPU.", p.name, p.cpu_percent.unwrap_or(0.0)), Some("Confira se o programa travou ou está fazendo uma tarefa longa."), None);
    }
    if d.uptime_seconds.is_some_and(|s| s > 7 * 24 * 3600) {
        add(5, "atencao", "Sistema", format!("O PC está ligado há {} dias sem reiniciar.", d.uptime_seconds.unwrap_or(0) / 86400), Some("Reiniciar libera memória e aplica atualizações."), None);
    }
    if d.power_plan_guid.as_deref() == Some(POWER_SAVER) && !d.has_battery {
        add(5, "atencao", "Energia", "Plano 'Economia de energia' num computador de mesa.".into(), Some("Use o plano Equilibrado (Otimização Automática)."), Some("desempenho-otimizacao"));
    }

    let has_critical = f.iter().any(|x| x.level == "critico");
    let score = 100u32.saturating_sub(penalty);
    if f.is_empty() {
        f.push(Finding { level: "ok", area: "Geral", message: "Nenhum problema encontrado.".into(), recommendation: None, tool: None });
    }
    let (rating, label) = rating_of(score, has_critical);
    Assessment { score, rating, label, findings: f }
}

#[cfg(test)]
mod tests {
    use super::super::diag::{DiskInfo, SecurityInfo, VolumeInfo};
    use super::*;

    fn healthy() -> Diagnosis {
        Diagnosis {
            ram_total_bytes: Some(16 * GIB),
            ram_free_bytes: Some(10 * GIB),
            volumes: vec![VolumeInfo { letter: "C".into(), size_bytes: 500 * GIB, free_bytes: 300 * GIB, system: true, ..Default::default() }],
            disks: vec![DiskInfo { model: "SSD".into(), kind: "SSD".into(), size_bytes: None, health: Some("Healthy".into()) }],
            system_disk_kind: Some("SSD".into()),
            security: SecurityInfo { defender_realtime: Some(true), defender_signature_age_days: Some(1), antivirus: vec![], firewall: vec![("Domain".into(), true)] },
            startup_enabled: Some(3),
            uptime_seconds: Some(3600),
            ..Default::default()
        }
    }

    #[test]
    fn computador_saudavel_e_excelente() {
        let a = assess(&healthy());
        assert_eq!((a.score, a.rating), (100, "excelente"));
        assert_eq!(a.findings[0].level, "ok");
    }

    #[test]
    fn problema_critico_forca_critico() {
        let mut d = healthy();
        d.security.defender_realtime = Some(false);
        let a = assess(&d);
        assert_eq!(a.rating, "critico");
        assert!(a.findings.iter().any(|x| x.area == "Segurança"));
    }

    #[test]
    fn antivirus_de_terceiros_ativo_nao_e_problema() {
        let mut d = healthy();
        d.security.defender_realtime = Some(false);
        d.security.antivirus = vec![("ESET".into(), true)];
        assert_eq!(assess(&d).rating, "excelente");
    }

    #[test]
    fn pouco_espaco_e_hd_mecanico() {
        let mut d = healthy();
        d.volumes[0].free_bytes = 5 * GIB;
        d.system_disk_kind = Some("HDD".into());
        let a = assess(&d);
        assert_eq!(a.rating, "critico");
        assert!(a.findings.iter().any(|x| x.tool == Some("desempenho-limpeza")));
        assert!(a.findings.iter().any(|x| x.message.contains("HD mecânico")));
    }

    #[test]
    fn faixas_da_classificacao() {
        assert_eq!(rating_of(90, false).0, "excelente");
        assert_eq!(rating_of(75, false).0, "bom");
        assert_eq!(rating_of(60, false).0, "atencao");
        assert_eq!(rating_of(40, false).0, "critico");
        assert_eq!(rating_of(95, true).0, "critico");
    }
}
