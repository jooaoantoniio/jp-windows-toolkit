//! B5 — funções puras (sem acesso à rede ou ao sistema): máscara, classificação de endereços e escolha
//! dos alvos do teste de conectividade.

use std::net::{IpAddr, Ipv4Addr};

/// Alvos PÚBLICOS fixos do teste (o app nunca testa endereços informados pela interface).
pub const PUBLIC_PING: [(&str, &str); 2] = [("1.1.1.1", "Cloudflare"), ("8.8.8.8", "Google")];
pub const PUBLIC_TCP: (&str, u16, &str) = ("1.1.1.1", 443, "Cloudflare (HTTPS)");
pub const DNS_NAMES: [&str; 2] = ["www.microsoft.com", "www.google.com"];

/// Prefixo (/24) → máscara ("255.255.255.0"). Prefixo inválido (> 32) → `None`.
pub fn prefix_to_mask(prefix: u8) -> Option<String> {
    if prefix > 32 {
        return None;
    }
    let bits: u32 = if prefix == 0 { 0 } else { u32::MAX << (32 - prefix as u32) };
    Some(Ipv4Addr::from(bits).to_string())
}

/// 169.254.x.x: o adaptador não recebeu IP de um servidor DHCP.
pub fn is_apipa(ip: &Ipv4Addr) -> bool {
    ip.octets()[0] == 169 && ip.octets()[1] == 254
}

/// IPv6 que vale mostrar: ignora link-local (fe80::/10), loopback e não especificado.
pub fn is_listable_ipv6(ip: &std::net::Ipv6Addr) -> bool {
    let seg0 = ip.segments()[0];
    !(ip.is_loopback() || ip.is_unspecified() || (seg0 & 0xffc0) == 0xfe80)
}

/// Endereço utilizável como alvo de ping (nem 0.0.0.0, nem broadcast, nem APIPA, nem loopback).
pub fn is_pingable(ip: &Ipv4Addr) -> bool {
    !(ip.is_unspecified() || ip.is_broadcast() || ip.is_loopback() || ip.is_multicast() || is_apipa(ip))
}

/// Gateways e servidores DNS (IPv4) dos adaptadores conectados, sem repetição, na ordem de aparição.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Targets {
    pub gateways: Vec<Ipv4Addr>,
    pub dns: Vec<Ipv4Addr>,
}

pub const MAX_GATEWAYS: usize = 3;
pub const MAX_DNS: usize = 4;

pub fn pick_targets(adapters: &[(bool, Vec<IpAddr>, Vec<IpAddr>)]) -> Targets {
    let mut t = Targets::default();
    for (connected, gateways, dns) in adapters {
        if !connected {
            continue;
        }
        for g in gateways {
            if let IpAddr::V4(v4) = g {
                if is_pingable(v4) && !t.gateways.contains(v4) && t.gateways.len() < MAX_GATEWAYS {
                    t.gateways.push(*v4);
                }
            }
        }
        for d in dns {
            if let IpAddr::V4(v4) = d {
                if is_pingable(v4) && !t.dns.contains(v4) && t.dns.len() < MAX_DNS {
                    t.dns.push(*v4);
                }
            }
        }
    }
    t
}

/// Média dos tempos (ms), arredondada; `None` se não houve resposta.
pub fn average_ms(times: &[u32]) -> Option<u32> {
    (!times.is_empty()).then(|| ((times.iter().map(|&t| t as u64).sum::<u64>() as f64) / times.len() as f64).round() as u32)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v4(s: &str) -> IpAddr {
        IpAddr::V4(s.parse().unwrap())
    }

    #[test]
    fn mascaras() {
        assert_eq!(prefix_to_mask(24).as_deref(), Some("255.255.255.0"));
        assert_eq!(prefix_to_mask(16).as_deref(), Some("255.255.0.0"));
        assert_eq!(prefix_to_mask(23).as_deref(), Some("255.255.254.0"));
        assert_eq!(prefix_to_mask(32).as_deref(), Some("255.255.255.255"));
        assert_eq!(prefix_to_mask(0).as_deref(), Some("0.0.0.0"));
        assert_eq!(prefix_to_mask(33), None);
    }

    #[test]
    fn enderecos_especiais() {
        assert!(is_apipa(&"169.254.10.1".parse().unwrap()));
        assert!(!is_apipa(&"169.253.10.1".parse().unwrap()));
        assert!(!is_pingable(&"0.0.0.0".parse().unwrap()));
        assert!(!is_pingable(&"127.0.0.1".parse().unwrap()));
        assert!(!is_pingable(&"169.254.1.1".parse().unwrap()));
        assert!(is_pingable(&"192.168.0.1".parse().unwrap()));
        assert!(!is_listable_ipv6(&"fe80::1".parse().unwrap()));
        assert!(!is_listable_ipv6(&"::1".parse().unwrap()));
        assert!(is_listable_ipv6(&"2804:14d::1".parse().unwrap()));
    }

    #[test]
    fn alvos_so_de_adaptadores_conectados_sem_repeticao() {
        let adapters = vec![
            (true, vec![v4("192.168.0.1")], vec![v4("192.168.0.1"), v4("8.8.8.8"), "2001:4860:4860::8888".parse().unwrap()]),
            (false, vec![v4("10.0.0.1")], vec![v4("10.0.0.53")]),
            (true, vec![v4("192.168.0.1"), v4("0.0.0.0")], vec![v4("8.8.8.8"), v4("1.1.1.1")]),
        ];
        let t = pick_targets(&adapters);
        assert_eq!(t.gateways, vec!["192.168.0.1".parse::<Ipv4Addr>().unwrap()]);
        assert_eq!(t.dns.iter().map(|d| d.to_string()).collect::<Vec<_>>(), ["192.168.0.1", "8.8.8.8", "1.1.1.1"]);
    }

    #[test]
    fn limites_de_alvos() {
        let many: Vec<IpAddr> = (1..=9).map(|i| v4(&format!("10.0.{i}.1"))).collect();
        let t = pick_targets(&[(true, many.clone(), many)]);
        assert_eq!((t.gateways.len(), t.dns.len()), (MAX_GATEWAYS, MAX_DNS));
    }

    #[test]
    fn media_de_tempos() {
        assert_eq!(average_ms(&[]), None);
        assert_eq!(average_ms(&[10, 20, 31]), Some(20));
    }
}
