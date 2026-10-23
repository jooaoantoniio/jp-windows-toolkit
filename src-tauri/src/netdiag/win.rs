//! B5 — leitura dos adaptadores (GetAdaptersAddresses) e ping ICMP (IcmpSendEcho).
//! O endereço MAC (PhysicalAddress) NÃO é lido.

use super::parse::{is_listable_ipv6, prefix_to_mask};
use super::{AdapterDetail, Ipv4Entry};
use std::net::{IpAddr, Ipv4Addr};

/// Lê o endereço de um SOCKET_ADDRESS (IPv4 ou IPv6). `None` se nulo, curto ou de outra família.
#[cfg(windows)]
unsafe fn socket_ip(sa: *const u8, len: i32) -> Option<IpAddr> {
    if sa.is_null() || len < 8 {
        return None;
    }
    let family = u16::from_le_bytes([*sa, *sa.add(1)]) as u32;
    match family {
        2 => Some(IpAddr::V4(Ipv4Addr::new(*sa.add(4), *sa.add(5), *sa.add(6), *sa.add(7)))),
        23 if len >= 24 => {
            let mut b = [0u8; 16];
            for (i, byte) in b.iter_mut().enumerate() {
                *byte = *sa.add(8 + i);
            }
            Some(IpAddr::V6(b.into()))
        }
        _ => None,
    }
}

#[cfg(windows)]
pub fn read_adapters() -> Result<Vec<AdapterDetail>, String> {
    use crate::system::parse::classify_network;
    use crate::system::win::pwstr_to_string;
    use windows_sys::Win32::NetworkManagement::IpHelper::{
        GetAdaptersAddresses, GAA_FLAG_INCLUDE_GATEWAYS, GAA_FLAG_SKIP_ANYCAST, GAA_FLAG_SKIP_MULTICAST, IP_ADAPTER_ADDRESSES_LH,
    };

    const AF_UNSPEC: u32 = 0;
    const ERROR_BUFFER_OVERFLOW: u32 = 111;
    const IF_OPER_STATUS_UP: i32 = 1;
    const DHCP_ENABLED: u32 = 0x4;

    let flags = GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_INCLUDE_GATEWAYS;
    let mut size: u32 = 32 * 1024;
    let mut buf: Vec<u64> = Vec::new();
    let mut status = ERROR_BUFFER_OVERFLOW;
    for _ in 0..4 {
        buf = vec![0u64; (size as usize).div_ceil(8)];
        status = unsafe { GetAdaptersAddresses(AF_UNSPEC, flags, std::ptr::null(), buf.as_mut_ptr().cast(), &mut size) };
        if status != ERROR_BUFFER_OVERFLOW {
            break;
        }
    }
    if status != 0 {
        return Err(format!("O Windows não listou os adaptadores de rede (código {status})."));
    }

    let mut list = Vec::new();
    let mut p = buf.as_ptr() as *const IP_ADAPTER_ADDRESSES_LH;
    while !p.is_null() {
        let a = unsafe { &*p };
        let name = unsafe { pwstr_to_string(a.FriendlyName) };
        let description = unsafe { pwstr_to_string(a.Description) };
        if let (Some(kind), false) = (classify_network(a.IfType, &description), name.is_empty()) {
            let mut ipv4 = Vec::new();
            let mut ipv6 = Vec::new();
            let mut u = a.FirstUnicastAddress;
            while !u.is_null() {
                let ua = unsafe { &*u };
                match unsafe { socket_ip(ua.Address.lpSockaddr as *const u8, ua.Address.iSockaddrLength) } {
                    Some(IpAddr::V4(ip)) => {
                        ipv4.push(Ipv4Entry { address: ip.to_string(), mask: prefix_to_mask(ua.OnLinkPrefixLength) });
                    }
                    Some(IpAddr::V6(ip)) if is_listable_ipv6(&ip) => ipv6.push(ip.to_string()),
                    _ => {}
                }
                u = ua.Next;
            }
            let mut gateways = Vec::new();
            let mut g = a.FirstGatewayAddress;
            while !g.is_null() {
                let ga = unsafe { &*g };
                if let Some(ip) = unsafe { socket_ip(ga.Address.lpSockaddr as *const u8, ga.Address.iSockaddrLength) } {
                    gateways.push(ip.to_string());
                }
                g = ga.Next;
            }
            let mut dns = Vec::new();
            let mut d = a.FirstDnsServerAddress;
            while !d.is_null() {
                let da = unsafe { &*d };
                if let Some(ip) = unsafe { socket_ip(da.Address.lpSockaddr as *const u8, da.Address.iSockaddrLength) } {
                    // Endereços de site-local fec0::/10 (legado) não são servidores reais.
                    let legacy = matches!(ip, IpAddr::V6(v6) if (v6.segments()[0] & 0xffc0) == 0xfec0);
                    if !legacy {
                        dns.push(ip.to_string());
                    }
                }
                d = da.Next;
            }
            let dhcp_enabled = unsafe { a.Anonymous2.Flags } & DHCP_ENABLED != 0;
            let dhcp_server = if dhcp_enabled {
                unsafe { socket_ip(a.Dhcpv4Server.lpSockaddr as *const u8, a.Dhcpv4Server.iSockaddrLength) }.map(|ip| ip.to_string())
            } else {
                None
            };
            let suffix = unsafe { pwstr_to_string(a.DnsSuffix) };
            list.push(AdapterDetail {
                name,
                description: Some(description).filter(|d| !d.is_empty()),
                kind,
                connected: Some(a.OperStatus as i32 == IF_OPER_STATUS_UP),
                ipv4,
                ipv6,
                gateways,
                dns,
                dhcp: Some(dhcp_enabled),
                dhcp_server,
                // 0 e u64::MAX significam "desconhecida".
                link_speed_bps: Some(a.TransmitLinkSpeed).filter(|&s| s > 0 && s != u64::MAX),
                dns_suffix: Some(suffix).filter(|s| !s.is_empty()),
            });
        }
        p = a.Next;
    }
    Ok(list)
}

#[cfg(not(windows))]
pub fn read_adapters() -> Result<Vec<AdapterDetail>, String> {
    Err("Disponível apenas no Windows.".into())
}

/// Resultado de um ping: respostas recebidas de `sent`, tempos em ms.
#[derive(Debug, Clone)]
pub struct PingOutcome {
    pub sent: u32,
    pub times: Vec<u32>,
    /// Motivo quando nada respondeu (ex.: "Tempo esgotado.").
    pub error: Option<String>,
}

/// Ping ICMP (`sent` pacotes de 32 bytes, `timeout_ms` cada). Não usa programas externos.
#[cfg(windows)]
pub fn ping(ip: Ipv4Addr, sent: u32, timeout_ms: u32) -> PingOutcome {
    use windows_sys::Win32::Foundation::INVALID_HANDLE_VALUE;
    use windows_sys::Win32::NetworkManagement::IpHelper::{IcmpCloseHandle, IcmpCreateFile, IcmpSendEcho, ICMP_ECHO_REPLY, IP_SUCCESS};

    let handle = unsafe { IcmpCreateFile() };
    if handle.is_null() || handle == INVALID_HANDLE_VALUE {
        return PingOutcome { sent, times: vec![], error: Some("Não foi possível abrir o ICMP do Windows.".into()) };
    }
    // Endereço em ordem de rede, como a API espera (bytes na memória: a.b.c.d).
    let dest = u32::from_le_bytes(ip.octets());
    let payload = [b'J'; 32];
    let mut reply = vec![0u8; std::mem::size_of::<ICMP_ECHO_REPLY>() + payload.len() + 16];
    let (mut times, mut last_status) = (Vec::new(), 0u32);
    for _ in 0..sent {
        let n = unsafe {
            IcmpSendEcho(handle, dest, payload.as_ptr().cast(), payload.len() as u16, std::ptr::null(), reply.as_mut_ptr().cast(), reply.len() as u32, timeout_ms)
        };
        if n > 0 {
            let r = unsafe { std::ptr::read_unaligned(reply.as_ptr() as *const ICMP_ECHO_REPLY) };
            if r.Status == IP_SUCCESS {
                times.push(r.RoundTripTime);
            } else {
                last_status = r.Status;
            }
        }
    }
    unsafe { IcmpCloseHandle(handle) };
    let error = if times.is_empty() {
        Some(if last_status == 0 { "Tempo esgotado: sem resposta.".to_string() } else { format!("O destino respondeu com erro (código {last_status}).") })
    } else {
        None
    };
    PingOutcome { sent, times, error }
}

#[cfg(not(windows))]
pub fn ping(_ip: Ipv4Addr, sent: u32, _timeout_ms: u32) -> PingOutcome {
    PingOutcome { sent, times: vec![], error: Some("Disponível apenas no Windows.".into()) }
}
