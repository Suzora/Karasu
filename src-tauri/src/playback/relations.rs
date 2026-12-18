//! Episode redirects from erengy/anime-relations, mapping a combined release's episode onto the right AniList entry.

use crate::sync::RwLockExt;
use std::sync::RwLock;

const SOURCE_URL: &str =
    "https://raw.githubusercontent.com/erengy/anime-relations/master/anime-relations.txt";
/// Cache lifetime: 7 days
const MAX_AGE_SECS: u64 = 7 * 24 * 60 * 60;

#[derive(Debug, Clone, PartialEq)]
pub struct Rule {
    pub src_id: i64,
    pub src_start: u32,
    /// None = open end ("26-?")
    pub src_end: Option<u32>,
    pub dst_id: i64,
    pub dst_start: u32,
}

pub struct Relations(pub RwLock<Vec<Rule>>);

fn parse_id(field: &str, fallback: Option<i64>) -> Option<i64> {
    match field {
        "~" => fallback,
        "?" => None,
        _ => field.parse().ok(),
    }
}

fn parse_range(field: &str) -> Option<(u32, Option<u32>)> {
    match field.split_once('-') {
        None => {
            let n = field.parse().ok()?;
            Some((n, Some(n)))
        }
        Some((a, "?")) => Some((a.parse().ok()?, None)),
        Some((a, b)) => Some((a.parse().ok()?, Some(b.parse().ok()?))),
    }
}

/// Parses one rule line; `0` as an episode spec (whole series) is treated as 1.
fn parse_line(line: &str) -> Option<Vec<Rule>> {
    let line = line.trim().strip_prefix("- ")?;
    let (src, dst) = line.split_once("->")?;
    let (src, dst) = (src.trim(), dst.trim());

    let self_redirect = dst.ends_with('!');
    let dst = dst.trim_end_matches('!');

    let (src_ids, src_range) = src.split_once(':')?;
    let (dst_ids, dst_range) = dst.split_once(':')?;

    let src_anilist = parse_id(src_ids.split('|').nth(2)?, None)?;
    let dst_anilist = parse_id(dst_ids.split('|').nth(2)?, Some(src_anilist))?;

    let (src_start, src_end) = parse_range(src_range)?;
    let (dst_start, _) = parse_range(dst_range)?;

    let mut rules = vec![Rule {
        src_id: src_anilist,
        src_start: src_start.max(1),
        src_end,
        dst_id: dst_anilist,
        dst_start: dst_start.max(1),
    }];
    if self_redirect && dst_anilist != src_anilist {
        rules.push(Rule {
            src_id: dst_anilist,
            src_start: src_start.max(1),
            src_end,
            dst_id: dst_anilist,
            dst_start: dst_start.max(1),
        });
    }
    Some(rules)
}

pub fn parse_rules(text: &str) -> Vec<Rule> {
    let mut in_rules = false;
    let mut out = Vec::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("::rules") {
            in_rules = true;
            continue;
        }
        if !in_rules || !trimmed.starts_with("- ") {
            continue;
        }
        if let Some(rules) = parse_line(trimmed) {
            out.extend(rules);
        }
    }
    out
}

/// Applies the first matching redirect.
pub fn redirect(rules: &[Rule], media_id: i64, episode: u32) -> Option<(i64, u32)> {
    rules.iter().find_map(|r| {
        let in_range = media_id == r.src_id
            && episode >= r.src_start
            && r.src_end.is_none_or(|end| episode <= end);
        in_range.then(|| (r.dst_id, r.dst_start + (episode - r.src_start)))
    })
}

/// How many times the one-shot fetch is attempted before giving up.
const RETRIES: u32 = 4;
/// Multiplied by the attempt number, so a laptop's wifi has time to associate after a cold start.
const RETRY_BACKOFF: std::time::Duration = std::time::Duration::from_secs(5);

/// The most the rule file may weigh, many times its real size.
const MAX_BODY: u64 = 8 * 1024 * 1024;

/// One download of the rules; an error page or a file without a rule is a failure, so the caller tries again.
async fn fetch_rules(client: &reqwest::Client, url: &str) -> Result<(String, Vec<Rule>), String> {
    let resp = client.get(url).send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
    }
    let bytes = crate::net::read_capped(resp, MAX_BODY).await?;
    let text = String::from_utf8_lossy(&bytes).into_owned();
    let rules = parse_rules(&text);
    if rules.is_empty() {
        return Err("the answer holds no rules".into());
    }
    Ok((text, rules))
}

/// Loads rules from the file cache and refreshes them from GitHub in the background when they are stale.
pub fn spawn_loader(app: tauri::AppHandle) {
    use tauri::Manager;
    tauri::async_runtime::spawn(async move {
        // Through `portable::data_dir` like the database and the token, or portable mode writes outside its folder.
        let Ok(dir) = app.path().app_data_dir() else {
            return;
        };
        let dir = crate::portable::data_dir(dir);
        if let Err(e) = std::fs::create_dir_all(&dir) {
            crate::logging::error(
                "relations",
                format!("cannot create {}: {e}", dir.display()),
            );
            return;
        }
        let path = dir.join("anime-relations.txt");

        // 1) Load the existing cache immediately
        if let Ok(text) = std::fs::read_to_string(&path) {
            let rules = parse_rules(&text);
            *app.state::<Relations>().0.write_guard() = rules;
        }

        // 2) Refetch when the cache is stale or missing
        let stale = std::fs::metadata(&path)
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.elapsed().ok())
            .is_none_or(|age| age.as_secs() > MAX_AGE_SECS);
        if !stale {
            return;
        }
        // Through `net::client_builder`, never bare `reqwest::get`, and with a timeout so a stalled fetch cannot leak.
        let client = match crate::net::client_builder()
            .timeout(std::time::Duration::from_secs(20))
            .build()
        {
            Ok(c) => c,
            Err(e) => {
                crate::logging::warn("relations", format!("cannot build the client: {e}"));
                return;
            }
        };
        // Retried: with no rules `redirect` passes episodes through, and season 2's numbers land on season 1.
        let mut fetched = None;
        for attempt in 0..RETRIES {
            if attempt > 0 {
                tokio::time::sleep(RETRY_BACKOFF * attempt).await;
            }
            match fetch_rules(&client, SOURCE_URL).await {
                Ok(found) => {
                    fetched = Some(found);
                    break;
                }
                Err(e) => crate::logging::warn(
                    "relations",
                    format!("cannot fetch the rules (attempt {}): {e}", attempt + 1),
                ),
            }
        }
        let Some((text, rules)) = fetched else {
            crate::logging::error(
                "relations",
                "gave up fetching the episode-redirect rules; detection will not redirect this session",
            );
            return;
        };
        // Logged, not discarded: a silent cache failure re-downloads the file on every launch with nothing to say why.
        if let Err(e) = std::fs::write(&path, &text) {
            crate::logging::error(
                "relations",
                format!("cannot cache {}: {e}", path.display()),
            );
        }
        *app.state::<Relations>().0.write_guard() = rules;
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fetch(status: &str, body: &str) -> Result<(String, Vec<Rule>), String> {
        let raw = format!("HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
        let url = crate::net::serve_once(raw.into_bytes());
        tauri::async_runtime::block_on(async {
            let client = crate::net::client_builder().no_proxy().build().unwrap();
            fetch_rules(&client, &url).await
        })
    }

    /// An error page used to count as an answer, which ended the retries without a word in the log.
    #[test]
    fn only_a_file_with_rules_counts_as_fetched() {
        let file = "::rules\n- 1|1|1:13-24 -> 2|2|2:1-12\n";
        let (text, rules) = fetch("200 OK", file).unwrap();
        assert_eq!((text.as_str(), rules.len()), (file, 1));
        assert!(fetch("404 Not Found", file).unwrap_err().contains("404"));
        assert!(fetch("500 Internal Server Error", "oops").unwrap_err().contains("500"));
        assert_eq!(fetch("200 OK", "<html></html>").unwrap_err(), "the answer holds no rules");
    }

    const SAMPLE: &str = "
::meta
- version: 1.3.0

::rules

# Fullmetal Alchemist: Brotherhood
- 1575|1575|1575:26-51 -> 2759|2759|2759:1-26
# Open end
- 100|100|500:13-? -> 101|101|501:1-?
# Self redirect
- 200|200|600:25-48 -> 201|201|601:1-24!
# Same id (~)
- 300|300|700:14 -> ~|~|~:1
# Unknown AniList id is ignored
- 400|400|?:1-12 -> 401|401|?:1-12
";

    #[test]
    fn parses_basic_rule() {
        let rules = parse_rules(SAMPLE);
        assert!(rules.contains(&Rule {
            src_id: 1575,
            src_start: 26,
            src_end: Some(51),
            dst_id: 2759,
            dst_start: 1,
        }));
    }

    #[test]
    fn redirect_maps_episode() {
        let rules = parse_rules(SAMPLE);
        assert_eq!(redirect(&rules, 1575, 26), Some((2759, 1)));
        assert_eq!(redirect(&rules, 1575, 40), Some((2759, 15)));
        assert_eq!(redirect(&rules, 1575, 25), None);
        assert_eq!(redirect(&rules, 1575, 52), None);
    }

    #[test]
    fn open_ended_range() {
        let rules = parse_rules(SAMPLE);
        assert_eq!(redirect(&rules, 500, 13), Some((501, 1)));
        assert_eq!(redirect(&rules, 500, 999), Some((501, 987)));
    }

    #[test]
    fn self_redirect_flag() {
        let rules = parse_rules(SAMPLE);
        // Rule also applies to the destination ID itself
        assert_eq!(redirect(&rules, 601, 25), Some((601, 1)));
    }

    #[test]
    fn tilde_uses_source_id() {
        let rules = parse_rules(SAMPLE);
        assert_eq!(redirect(&rules, 700, 14), Some((700, 1)));
    }

    #[test]
    fn unknown_ids_skipped() {
        let rules = parse_rules(SAMPLE);
        assert!(redirect(&rules, 400, 5).is_none());
    }
}
