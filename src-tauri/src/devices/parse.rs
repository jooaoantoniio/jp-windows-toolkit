//! B2 — funções puras: situação do dispositivo, texto dos códigos de problema do Gerenciador de
//! Dispositivos, data do driver (FILETIME) e listas REG_MULTI_SZ.

/// Bits de `CM_Get_DevNode_Status` usados aqui (cfg.h).
pub const DN_HAS_PROBLEM: u32 = 0x0000_0400;
pub const DN_PRIVATE_PROBLEM: u32 = 0x0000_8000;
pub const DN_NO_SHOW_IN_DM: u32 = 0x4000_0000;

/// Desativado pelo usuário (22) ou pelo firmware/hardware (29).
const CM_PROB_DISABLED: u32 = 22;
const CM_PROB_HARDWARE_DISABLED: u32 = 29;
/// "Este dispositivo não está conectado ao computador" (45).
const CM_PROB_PHANTOM: u32 = 45;

/// Situação exibida, com a mesma regra do Gerenciador de Dispositivos: presente e sem código de
/// problema = "funcionando corretamente". Dispositivos só de recursos (ex.: "Recursos da placa-mãe")
/// não ficam "iniciados" e mesmo assim estão normais. Sem leitura do estado, nunca vira "ok".
pub fn classify(present: bool, status: Option<u32>, problem: Option<u32>) -> &'static str {
    if !present || problem == Some(CM_PROB_PHANTOM) {
        return "disconnected";
    }
    let Some(st) = status else { return "unknown" };
    let code = problem.unwrap_or(0);
    if code == CM_PROB_DISABLED || code == CM_PROB_HARDWARE_DISABLED {
        "disabled"
    } else if st & (DN_HAS_PROBLEM | DN_PRIVATE_PROBLEM) != 0 || code != 0 {
        "problem"
    } else {
        "ok"
    }
}
/// Explicação do código de problema, nos termos do Gerenciador de Dispositivos ("Código N").
pub fn problem_text(code: u32) -> String {
    let t = match code {
        1 => "O dispositivo não está configurado corretamente.",
        3 => "O driver pode estar corrompido, ou o sistema está com pouca memória.",
        10 => "O dispositivo não pode ser iniciado.",
        12 => "Não há recursos livres suficientes para o dispositivo (conflito de recursos).",
        14 => "O dispositivo só funcionará depois que o computador for reiniciado.",
        16 => "O Windows não identificou todos os recursos usados pelo dispositivo.",
        18 => "Os drivers deste dispositivo precisam ser reinstalados.",
        19 => "Informações de configuração do registro incompletas ou danificadas.",
        21 => "O Windows está removendo este dispositivo.",
        22 => "O dispositivo está desativado.",
        24 => "O dispositivo não está presente, não funciona corretamente ou não tem todos os drivers instalados.",
        28 => "Os drivers deste dispositivo não estão instalados.",
        29 => "O dispositivo está desativado porque o firmware não forneceu os recursos necessários.",
        31 => "O Windows não conseguiu carregar os drivers necessários para este dispositivo.",
        32 => "O serviço do driver deste dispositivo foi desativado.",
        33 => "O Windows não determinou os recursos necessários para este dispositivo.",
        34 => "O Windows não determinou as configurações deste dispositivo.",
        35 => "O firmware do sistema não tem informações suficientes para configurar este dispositivo.",
        36 => "O dispositivo solicita uma interrupção PCI, mas está configurado para ISA (ou o contrário).",
        37 => "O Windows não conseguiu inicializar o driver do dispositivo.",
        38 => "O Windows não pode carregar o driver porque uma instância anterior ainda está na memória.",
        39 => "O Windows não pode carregar o driver: pode estar corrompido ou ausente.",
        40 => "As informações da chave de serviço do driver no registro estão ausentes ou incorretas.",
        41 => "O driver foi carregado, mas o dispositivo de hardware não foi encontrado.",
        42 => "Já existe um dispositivo duplicado em execução no sistema.",
        43 => "O Windows parou este dispositivo porque ele informou problemas.",
        44 => "Um aplicativo ou serviço desligou este dispositivo.",
        45 => "O dispositivo não está conectado ao computador.",
        46 => "O Windows não pode acessar o dispositivo porque o sistema está sendo desligado.",
        47 => "O dispositivo foi preparado para remoção segura e ainda não foi removido.",
        48 => "O software deste dispositivo foi bloqueado por ter problemas conhecidos com o Windows.",
        49 => "O Windows não pode iniciar novos dispositivos: o registro do sistema está grande demais.",
        50 => "O Windows não pode aplicar todas as propriedades deste dispositivo.",
        51 => "O dispositivo está aguardando outro dispositivo ou conjunto de dispositivos para iniciar.",
        52 => "O Windows não pode verificar a assinatura digital dos drivers deste dispositivo.",
        53 => "O dispositivo foi reservado para uso pelo depurador do kernel do Windows.",
        54 => "O dispositivo falhou e está sendo reiniciado.",
        56 => "O Windows ainda está configurando a classe deste dispositivo.",
        _ => "Problema informado pelo Windows sem descrição conhecida.",
    };
    format!("Código {code}: {t}")
}

/// FILETIME (intervalos de 100 ns desde 01/01/1601 UTC) → "AAAA-MM-DD". `None` se fora do razoável.
pub fn filetime_to_date(ft: u64) -> Option<String> {
    let days = (ft / 10_000_000 / 86_400) as i64;
    // Dias desde 1601-01-01 → dias desde 1970-01-01.
    let z = days - 134_774;
    // Algoritmo civil (Howard Hinnant).
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + if m <= 2 { 1 } else { 0 };
    (1980..=2200).contains(&y).then(|| format!("{y:04}-{m:02}-{d:02}"))
}

/// REG_MULTI_SZ (UTF-16, separado por zeros) → lista sem itens vazios.
pub fn split_multi_sz(buf: &[u16]) -> Vec<String> {
    buf.split(|&c| c == 0)
        .map(String::from_utf16_lossy)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classificacao() {
        assert_eq!(classify(true, Some(0x0000_000A), Some(0)), "ok"); // DN_DRIVER_LOADED | DN_STARTED
        assert_eq!(classify(true, Some(DN_HAS_PROBLEM), Some(22)), "disabled");
        assert_eq!(classify(true, Some(DN_HAS_PROBLEM), Some(29)), "disabled");
        assert_eq!(classify(true, Some(DN_HAS_PROBLEM), Some(28)), "problem");
        assert_eq!(classify(true, Some(DN_HAS_PROBLEM), Some(43)), "problem");
        assert_eq!(classify(true, Some(DN_PRIVATE_PROBLEM), Some(0)), "problem");
        assert_eq!(classify(true, Some(0), Some(0)), "ok", "dispositivo só de recursos, sem problema, está normal");
        assert_eq!(classify(false, None, None), "disconnected");
        assert_eq!(classify(true, Some(DN_HAS_PROBLEM), Some(45)), "disconnected");
        assert_eq!(classify(true, None, None), "unknown", "sem leitura do estado nunca vira \"ok\"");
    }

    #[test]
    fn textos_de_problema() {
        assert!(problem_text(28).starts_with("Código 28: Os drivers"));
        assert!(problem_text(43).contains("parou"));
        assert!(problem_text(999).contains("sem descrição conhecida"));
    }

    #[test]
    fn data_do_driver() {
        // 2006-06-21 (data típica dos drivers da caixa do Windows) e 2023-05-12.
        assert_eq!(filetime_to_date(127_953_216_000_000_000).as_deref(), Some("2006-06-21"));
        assert_eq!(filetime_to_date(133_283_232_000_000_000).as_deref(), Some("2023-05-12"));
        assert_eq!(filetime_to_date(0), None);
    }

    #[test]
    fn multi_sz() {
        let v: Vec<u16> = "PCI\\VEN_8086\0PCI\\CC_0C03\0\0".encode_utf16().collect();
        assert_eq!(split_multi_sz(&v), vec!["PCI\\VEN_8086", "PCI\\CC_0C03"]);
        assert!(split_multi_sz(&[0, 0]).is_empty());
    }
}
