//! Adaptadores de rede: nome, tipo, estado e IPv4 locais.
//! O endereço MAC (PhysicalAddress) NÃO é lido.

use super::NetworkInterface;

#[cfg(windows)]
pub fn read_network() -> Result<Vec<NetworkInterface>, String> {
    use super::parse::{classify_network, ipv4_to_string};
    use super::win::pwstr_to_string;
    use windows_sys::Win32::NetworkManagement::IpHelper::{
        GetAdaptersAddresses, GAA_FLAG_SKIP_ANYCAST, GAA_FLAG_SKIP_DNS_SERVER, GAA_FLAG_SKIP_MULTICAST, IP_ADAPTER_ADDRESSES_LH,
    };

    const AF_INET: u32 = 2;
    const ERROR_BUFFER_OVERFLOW: u32 = 111;
    const IF_OPER_STATUS_UP: i32 = 1;

    let flags = GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER;
    let mut size: u32 = 16 * 1024;
    let mut buf: Vec<u64> = Vec::new();
    let mut status = ERROR_BUFFER_OVERFLOW;
    for _ in 0..3 {
        buf = vec![0u64; (size as usize).div_ceil(8)];
        status = unsafe { GetAdaptersAddresses(AF_INET, flags, std::ptr::null(), buf.as_mut_ptr().cast(), &mut size) };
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
        if let Some(kind) = classify_network(a.IfType, &description) {
            let mut ipv4 = Vec::new();
            let mut u = a.FirstUnicastAddress;
            while !u.is_null() {
                let ua = unsafe { &*u };
                let sa = ua.Address.lpSockaddr;
                // SOCKADDR_IN: família (u16) em 0, porta em 2, endereço IPv4 em 4..8.
                if !sa.is_null() && ua.Address.iSockaddrLength >= 8 {
                    let bytes = sa as *const u8;
                    let family = unsafe { u16::from_le_bytes([*bytes, *bytes.add(1)]) };
                    if family as u32 == AF_INET {
                        let ip = unsafe { [*bytes.add(4), *bytes.add(5), *bytes.add(6), *bytes.add(7)] };
                        ipv4.push(ipv4_to_string(ip));
                    }
                }
                u = ua.Next;
            }
            if !name.is_empty() {
                list.push(NetworkInterface {
                    name,
                    kind,
                    connected: Some(a.OperStatus as i32 == IF_OPER_STATUS_UP),
                    ipv4,
                });
            }
        }
        p = a.Next;
    }
    Ok(list)
}

#[cfg(not(windows))]
pub fn read_network() -> Result<Vec<NetworkInterface>, String> {
    Err("Disponível apenas no Windows.".into())
}
