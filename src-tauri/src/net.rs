//! Where every outbound HTTP client is born, one seam so a TLS fix cannot miss a builder.

#[cfg(not(target_os = "android"))]
pub fn client_builder() -> reqwest::ClientBuilder {
    reqwest::Client::builder()
}

/// User-installed CAs are not honoured on Android; a self-signed Jellyfin needs plain HTTP there.
#[cfg(target_os = "android")]
pub fn client_builder() -> reqwest::ClientBuilder {
    reqwest::Client::builder().use_preconfigured_tls(android_tls_config())
}

/// Webpki roots in a preconfigured rustls config; rustls must stay in lockstep with reqwest's own or it fails at runtime.
#[cfg(target_os = "android")]
fn android_tls_config() -> rustls::ClientConfig {
    // A named aws-lc-rs provider, so a second provider entering the graph can never make the default lookup panic.
    let provider = std::sync::Arc::new(rustls::crypto::aws_lc_rs::default_provider());
    let roots = rustls::RootCertStore {
        roots: webpki_roots::TLS_SERVER_ROOTS.to_vec(),
    };
    let mut config = rustls::ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .expect("aws-lc-rs supports the default TLS protocol versions")
        .with_root_certificates(roots)
        .with_no_client_auth();
    // ALPN is the caller's job here: rustls offers nothing by default, and then every Android request ran HTTP/1.1.
    config.alpn_protocols = vec![b"h2".to_vec(), b"http/1.1".to_vec()];
    config
}

// URL validation sits beside the client seam because these questions are asked about the URLs those clients are handed.

/// Whether a host names this machine or its network, decided by parsing rather than by spelling.
pub fn host_is_local(host: &str) -> bool {
    let h = host
        .trim_start_matches('[')
        .trim_end_matches(']')
        .trim_end_matches('.')
        .to_ascii_lowercase();
    if h == "localhost" || h.ends_with(".localhost") || h.ends_with(".local") {
        return true;
    }
    h.parse::<std::net::IpAddr>().is_ok_and(ip_is_local)
}

/// Whether an address is this machine's or its network's: loopback, private, link-local and the ranges beside them.
pub fn ip_is_local(ip: std::net::IpAddr) -> bool {
    // Unwrap an IPv4-mapped address, never through `to_ipv4`, which also turns `::1` into `0.0.0.1` and passes every test.
    let ip = match ip {
        std::net::IpAddr::V6(v6) => match v6.to_ipv4_mapped() {
            Some(v4) => std::net::IpAddr::V4(v4),
            None => std::net::IpAddr::V6(v6),
        },
        v4 => v4,
    };
    match ip {
        std::net::IpAddr::V4(v4) => {
            let [a, b, ..] = v4.octets();
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_unspecified()
                || v4.is_broadcast()
                // Carrier-grade NAT and the benchmarking range: neither is public, both are routable where they are used.
                || (a == 100 && (64..128).contains(&b))
                || (a == 198 && (18..20).contains(&b))
        }
        std::net::IpAddr::V6(v6) => {
            v6.is_loopback()
                || v6.is_unspecified()
                // Unique-local (fc00::/7) and link-local (fe80::/10).
                || (v6.segments()[0] & 0xfe00) == 0xfc00
                || (v6.segments()[0] & 0xffc0) == 0xfe80
        }
    }
}

/// The addresses a name resolved to that lie on the public internet.
fn public_addrs(found: impl Iterator<Item = std::net::SocketAddr>) -> Vec<std::net::SocketAddr> {
    found.filter(|a| !ip_is_local(a.ip())).collect()
}

/// A resolver that answers with public addresses only, so no name can point a fetch at this machine or its network.
struct PublicOnly;

impl reqwest::dns::Resolve for PublicOnly {
    fn resolve(&self, name: reqwest::dns::Name) -> reqwest::dns::Resolving {
        Box::pin(async move {
            let public = public_addrs(tokio::net::lookup_host((name.as_str(), 0)).await?);
            if public.is_empty() {
                return Err("no public address".into());
            }
            Ok(Box::new(public.into_iter()) as reqwest::dns::Addrs)
        })
    }
}

/// The builder for fetching a URL somebody else wrote: names are resolved here and local answers are dropped.
pub fn public_client_builder() -> reqwest::ClientBuilder {
    client_builder().dns_resolver(std::sync::Arc::new(PublicOnly))
}

/// Whether this is a URL worth fetching from the public internet.
pub fn is_public_http_url(url: &reqwest::Url) -> bool {
    matches!(url.scheme(), "http" | "https")
        && url.host_str().is_some_and(|h| !host_is_local(h))
}

/// Whether this is usable as the base of a server the user chose; private is fine, a non-HTTP or hostless URL is not.
pub fn is_usable_base_url(raw: &str) -> bool {
    reqwest::Url::parse(raw)
        .is_ok_and(|u| matches!(u.scheme(), "http" | "https") && u.host_str().is_some())
}

/// The most a small answer may weigh: a sign-in, a server's name, an update manifest.
pub const SMALL_BODY: u64 = 1024 * 1024;

/// What the readers below answer when a body passes its cap.
pub const TOO_LARGE: &str = "too large";

/// Appends `chunk` to `buf` unless the result would pass `cap`, refusing before it grows rather than after.
pub fn push_capped(buf: &mut Vec<u8>, chunk: &[u8], cap: u64) -> Result<(), &'static str> {
    if buf.len() as u64 + chunk.len() as u64 > cap {
        return Err(TOO_LARGE);
    }
    buf.extend_from_slice(chunk);
    Ok(())
}

/// Reads a body up to `cap` bytes, counted as they arrive and after decompression, since `Content-Length` is a claim.
pub async fn read_capped(mut resp: reqwest::Response, cap: u64) -> Result<Vec<u8>, String> {
    if resp.content_length().is_some_and(|n| n > cap) {
        return Err(TOO_LARGE.into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = resp.chunk().await.map_err(|e| e.to_string())? {
        push_capped(&mut bytes, &chunk, cap)?;
    }
    Ok(bytes)
}

/// `read_capped`, parsed as JSON.
pub async fn read_json(resp: reqwest::Response, cap: u64) -> Result<serde_json::Value, String> {
    serde_json::from_slice(&read_capped(resp, cap).await?).map_err(|e| e.to_string())
}

/// A loopback server for tests: answers one request with the raw response given and returns its address.
#[cfg(test)]
pub(crate) fn serve_once(response: Vec<u8>) -> String {
    use std::io::{Read, Write};
    let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
    let url = format!("http://{}/", listener.local_addr().expect("addr"));
    std::thread::spawn(move || {
        if let Ok((mut stream, _)) = listener.accept() {
            let _ = stream.read(&mut [0u8; 4096]);
            let _ = stream.write_all(&response);
        }
    });
    url
}

/// A loopback server for tests that answers every request with what `answer` makes of its body, until the process ends.
#[cfg(test)]
pub(crate) fn serve_with(mut answer: impl FnMut(&str) -> String + Send + 'static) -> String {
    use std::io::{BufRead, BufReader, Read, Write};
    let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
    let url = format!("http://{}/", listener.local_addr().expect("addr"));
    std::thread::spawn(move || {
        for mut stream in listener.incoming().flatten() {
            let mut reader = BufReader::new(stream.try_clone().expect("clone"));
            let (mut length, mut line) = (0, String::new());
            while reader.read_line(&mut line).is_ok_and(|n| n > 2) {
                if let Some(n) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                    length = n.trim().parse().unwrap_or(0);
                }
                line.clear();
            }
            let mut body = vec![0; length];
            let _ = reader.read_exact(&mut body);
            let _ = stream.write_all(answer(&String::from_utf8_lossy(&body)).as_bytes());
        }
    });
    url
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(response: &str, cap: u64) -> Result<Vec<u8>, String> {
        let url = serve_once(response.as_bytes().to_vec());
        tauri::async_runtime::block_on(async {
            let resp = client_builder().no_proxy().build().unwrap().get(url).send().await.unwrap();
            read_capped(resp, cap).await
        })
    }

    #[test]
    fn a_body_is_read_up_to_its_cap_and_no_further() {
        let declared = "HTTP/1.1 200 OK\r\nContent-Length: 10\r\nConnection: close\r\n\r\n0123456789";
        assert_eq!(read(declared, 10).unwrap(), b"0123456789");
        assert_eq!(read(declared, 9), Err("too large".into()));
        // No length declared, so only counting the bytes can refuse it.
        let silent = "HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n0123456789";
        assert_eq!(read(silent, 10).unwrap(), b"0123456789");
        assert_eq!(read(silent, 9), Err("too large".into()));
    }

    /// Each of these reached the guard as a spelling it did not know.
    #[test]
    fn loopback_in_every_costume_is_local() {
        for host in [
            "127.0.0.1",
            "localhost",
            "localhost.",
            "LOCALHOST",
            "[::1]",
            "::1",
            // IPv4-mapped and IPv4-compatible IPv6: `is_loopback` says false.
            "::ffff:127.0.0.1",
            "[::ffff:127.0.0.1]",
            "::ffff:7f00:1",
            "0.0.0.0",
            "printer.local",
            "printer.local.",
        ] {
            assert!(host_is_local(host), "{host} should be refused");
        }
    }

    #[test]
    fn private_ranges_are_local() {
        for host in [
            "10.0.0.5",
            "172.16.3.1",
            "192.168.1.1",
            "169.254.169.254",
            "100.64.0.1",
            "198.18.0.1",
            "fc00::1",
            "fe80::1",
            "::ffff:192.168.1.1",
        ] {
            assert!(host_is_local(host), "{host} should be refused");
        }
    }

    #[test]
    fn ordinary_public_hosts_are_not() {
        for host in [
            "example.com",
            "i.imgur.com",
            "8.8.8.8",
            "2606:4700::1111",
            "100.128.0.1",
            "198.20.0.1",
            "172.32.0.1",
        ] {
            assert!(!host_is_local(host), "{host} should be allowed");
        }
    }

    /// A public name may answer with any address, so the answer is judged as well as the name.
    #[test]
    fn a_name_that_resolves_inward_keeps_only_its_public_addresses() {
        let addr = |s: &str| s.parse::<std::net::SocketAddr>().expect("parses");
        let mixed = [addr("127.0.0.1:0"), addr("93.184.216.34:0"), addr("[::1]:0"), addr("192.168.1.10:0")];
        assert_eq!(public_addrs(mixed.into_iter()), vec![addr("93.184.216.34:0")]);
        let inward = [addr("10.0.0.5:0"), addr("[::ffff:127.0.0.1]:0"), addr("169.254.169.254:0"), addr("[fe80::1]:0")];
        assert!(public_addrs(inward.into_iter()).is_empty());
    }

    #[test]
    fn only_http_urls_are_fetchable() {
        for raw in ["file:///etc/passwd", "data:text/html,x", "ftp://example.com/x"] {
            let url = reqwest::Url::parse(raw).expect("parses");
            assert!(!is_public_http_url(&url), "{raw} should be refused");
        }
        assert!(is_public_http_url(
            &reqwest::Url::parse("https://example.com/a.png").unwrap()
        ));
    }

    /// A user's own server may be on the LAN, but it still has to be somewhere a token can be sent.
    #[test]
    fn a_base_url_may_be_private_but_must_be_http() {
        assert!(is_usable_base_url("http://192.168.1.50:8096"));
        assert!(is_usable_base_url("https://jellyfin.example.com"));
        assert!(!is_usable_base_url("file:///etc"));
        assert!(!is_usable_base_url("not a url"));
        assert!(!is_usable_base_url(""));
        assert!(!is_usable_base_url("https://"));
    }
}
