//! 外部 Agent 端点的**来源边界**与**鉴权**（P1-9）。
//!
//! 为什么要有这个模块：端点只绑 `127.0.0.1`（不进网络栈），但「本机可达」
//! ≠「可信」。外部面其实有两条，之前的实现一条都没挡：
//!
//! 1. **DNS rebinding**（最危险）：攻击者网页把一个**自己控制的域名**
//!    解析到 `127.0.0.1`，浏览器按「同源」放行 `fetch` —— 跨源限制对
//!    rebinding **无效**（origin 字符串两边都是 `http://evil.com`）。
//!    唯一可靠的防线是 **Host 头校验**：请求必须自称 `127.0.0.1` /
//!    `localhost` / `[::1]`，否则它压根不是打给本服务的。
//! 2. **本机其它进程 / 本机恶意插件**：任何本机程序都能打这个端口。
//!    防线是 **token**。
//!
//! 旧实现的两个洞：
//!   - token 未配置时**全放行**，且**没有任何替代防线**（连 Host 都没校验）；
//!   - token 比较用普通 `==`，**会提前返回** ⇒ 时序侧信道可逐字节试探。
//!
//! 本模块给出三件事：
//!   - `ct_eq`：恒定时间字节比较（不引新依赖 —— 固定迭代上限 + XOR 累加 +
//!     `black_box` 防 LLVM 把循环折叠回 `memcmp`）。
//!   - `check_source`：Host / Origin / `Sec-Fetch-Site` 三重来源校验，
//!     **默认开着**。
//!   - `check_auth`：token 鉴权（可配 `WEBCRAFT_AGENT_ALLOW_ANON=1` 显式降级）。
//!
//! **默认可用性不变**：没配 `WEBCRAFT_AGENT_TOKEN` 时仍然匿名可用（不打断
//! 现有用户的「装好就能调」体验），只是补上了来源边界这道真正的防线。

use std::collections::HashMap;
use std::sync::Arc;

use axum::{
    body::Body,
    extract::{Request, State},
    http::{header::{AUTHORIZATION, CONTENT_TYPE, HOST}, HeaderMap, HeaderValue, StatusCode},
    middleware::Next,
    response::Response,
};
use serde_json::json;

use crate::app::licensing::LicensingService;

/// 恒定时间字节比较。
///
/// **不提前返回**：迭代次数只取决于 `max(len)`，与「前 i 个字节是否相同」无关；
/// 长度不同也走完整个循环（长度差并入 diff）。
///
/// `std::hint::black_box` 是关键的一步：没有它，LLVM 会把这段循环识别成
/// `memcmp` 并替换成 libc 的 `memcmp` —— 那个函数是**提前返回**的，
/// 恒定时间保证当场失效。
pub fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    let mut diff: u8 = u8::from(a.len() != b.len());
    let n = a.len().max(b.len());
    for i in 0..n {
        let x = a.get(i).copied().unwrap_or(0);
        let y = b.get(i).copied().unwrap_or(0);
        diff |= x ^ y;
    }
    std::hint::black_box(diff) == 0
}

/// 来源边界策略。
#[derive(Clone, Debug, Default)]
pub struct SourcePolicy {
    /// **实际**监听端口（端口被占用时会 +1…+10 递增，必须用实际值）。
    pub port: u16,
    /// 额外放行的主机名白名单（`WEBCRAFT_AGENT_ALLOW_HOSTS`）——
    /// 给「本机反向代理 / 自定义域名」场景留的逃生门，默认空。
    pub extra_hosts: Vec<String>,
}

/// 鉴权配置。
#[derive(Clone, Debug, Default)]
pub struct AuthConfig {
    /// 配置的 token；`None` = 未配置 ⇒ 匿名放行。
    pub token: Option<Arc<str>>,
    /// 显式降级：即使配了 token 也允许匿名（`WEBCRAFT_AGENT_ALLOW_ANON=1`）。
    pub allow_anon: bool,
    /// 是否允许用 `?token=<token>` 查询参数传 token（**默认关**）。
    ///
    /// 为什么默认关：token 落在 URL 里就会进浏览器历史、代理/服务器访问日志、
    /// shell history、Referer 头 —— 泄露面比 header 大一个量级。
    /// 官方 stdio 桥本来就用 `Authorization: Bearer`，查串对官方路径零价值；
    /// 只有「手工 curl 调试」这种一次性场景才需要它 ⇒ 显式开启。
    pub allow_token_query: bool,
}

impl AuthConfig {
    /// 从环境变量读配置。
    ///
    /// - `WEBCRAFT_AGENT_TOKEN`：非空则启用 Bearer 鉴权。
    /// - `WEBCRAFT_AGENT_ALLOW_ANON`：`1` / `true` ⇒ 配了 token 也放行匿名
    ///   （显式降级开关；**不**会放宽 Host / Origin 来源校验）。
    /// - `WEBCRAFT_AGENT_TOKEN_QUERY`：`1` / `true` ⇒ 额外允许 `?token=` 查询参数
    ///   （默认关：token 落 URL 的泄露面比 header 大得多）。
    pub fn from_env() -> Self {
        let token = std::env::var("WEBCRAFT_AGENT_TOKEN")
            .ok()
            .filter(|s| !s.is_empty())
            .map(|s| Arc::<str>::from(s.as_str()));
        let allow_anon = std::env::var("WEBCRAFT_AGENT_ALLOW_ANON")
            .map(|v| parse_allow_anon(&v))
            .unwrap_or(false);
        let allow_token_query = std::env::var("WEBCRAFT_AGENT_TOKEN_QUERY")
            .map(|v| parse_allow_anon(&v))
            .unwrap_or(false);
        Self {
            token,
            allow_anon,
            allow_token_query,
        }
    }

    /// 是否**必须**带 token。
    pub fn auth_required(&self) -> bool {
        self.token.is_some() && !self.allow_anon
    }
}

/// 解析 `WEBCRAFT_AGENT_ALLOW_ANON` 的真值（纯函数，便于单测）。
pub fn parse_allow_anon(raw: &str) -> bool {
    let v = raw.trim();
    matches!(v, "1" | "true" | "TRUE" | "True" | "yes" | "on")
}

/// 解析 `WEBCRAFT_AGENT_ALLOW_HOSTS`（逗号分隔，纯函数，便于单测）。
pub fn parse_extra_hosts(raw: &str) -> Vec<String> {
    raw.split(',')
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .collect()
}

/// 从环境变量读额外放行的 Host 白名单。
pub fn extra_hosts_from_env() -> Vec<String> {
    std::env::var("WEBCRAFT_AGENT_ALLOW_HOSTS")
        .map(|v| parse_extra_hosts(&v))
        .unwrap_or_default()
}

/// 拆 `host[:port]`（IPv6 的 `[::1]:18755` 也认）。
///
/// 返回 `(小写主机名, 可选端口)`。端口不是合法数字时视为「没带端口」。
fn split_host_port(host: &str) -> (String, Option<u16>) {
    let h = host.trim();
    if let Some(rest) = h.strip_prefix('[') {
        if let Some(end) = rest.find(']') {
            let name = rest[..end].to_ascii_lowercase();
            let after = &rest[end + 1..];
            let port = after
                .strip_prefix(':')
                .and_then(|p| p.trim().parse::<u16>().ok());
            return (name, port);
        }
    }
    match h.rsplit_once(':') {
        // `::1`（无括号）会落到 lhs 为空 ⇒ 不能当 host:port 拆
        Some((lhs, rhs)) if !lhs.is_empty() && rhs.chars().all(|c| c.is_ascii_digit()) => (
            lhs.to_ascii_lowercase(),
            rhs.parse::<u16>().ok(),
        ),
        _ => (h.to_ascii_lowercase(), None),
    }
}

/// 主机名是否属于「本机」。
fn is_local_hostname(host: &str) -> bool {
    matches!(host, "127.0.0.1" | "localhost" | "::1")
}

/// **Host 头**校验（DNS rebinding 主防线）。
///
/// 只接受 `127.0.0.1` / `localhost` / `[::1]`，且端口必须与实际监听端口
/// 一致（没带端口时接受）。`extra_hosts` 里的主机名**跳过端口检查** ——
/// 反向代理场景下 Host 是域名（如 `agent.example.com`），端口不是本地端口。
///
/// 刻意**不信任** `X-Forwarded-Host`：那是给代理用的，任何客户端都能自己伪造。
pub fn host_is_local(host: &str, port: u16, extra_hosts: &[String]) -> bool {
    let (h, p) = split_host_port(host);
    if extra_hosts.iter().any(|e| e.eq_ignore_ascii_case(&h)) {
        return true;
    }
    if !is_local_hostname(&h) {
        return false;
    }
    match p {
        Some(pp) => pp == port,
        None => true,
    }
}

/// **Origin 头**校验（挡跨站网页直连）。
///
/// - 不带 Origin（curl / MCP 客户端 / HTTP→HTTPS 跳转）⇒ **放行**。
/// - `Origin: null`（sandboxed iframe / `file://` 页面）⇒ 放行。
/// - 其余：主机名必须本机。**端口不限** —— 本机开发者起在 `localhost:3000`
///   的调试页面调本机端点是正常场景，不该被拦（跨源攻击的 origin 主机名
///   不会落在本机集合里）。
pub fn origin_is_local(origin: &str, extra_hosts: &[String]) -> bool {
    let o = origin.trim();
    if o.is_empty() {
        return true;
    }
    if o.eq_ignore_ascii_case("null") {
        return true;
    }
    let Some((scheme, rest)) = o.split_once("://") else {
        return false;
    };
    let scheme = scheme.to_ascii_lowercase();
    if !matches!(scheme.as_str(), "http" | "https" | "ws" | "wss") {
        return false;
    }
    let authority = rest.split('/').next().unwrap_or("");
    let (h, _p) = split_host_port(authority);
    if extra_hosts.iter().any(|e| e.eq_ignore_ascii_case(&h)) {
        return true;
    }
    is_local_hostname(&h)
}

/// **`Sec-Fetch-Site`** 校验。
///
/// 浏览器发起的请求会带这个头。`cross-site` 明确表示「来自其他站点」。
///
/// 判定要配合 Origin：`cross-site` + **没有可用 Origin**（Origin 缺失或
/// `null`）才是拒绝依据 —— 因为 Origin 本机时（`localhost:3000` 调试页）
/// 浏览器也会标 `cross-site`，那不是攻击。
pub fn sec_fetch_site_is_cross_site(headers: &HeaderMap) -> bool {
    headers
        .get("sec-fetch-site")
        .and_then(|v| v.to_str().ok())
        .map(|v| v.trim().eq_ignore_ascii_case("cross-site"))
        .unwrap_or(false)
}

/// 取出本次请求的「主机标识」：HTTP/1.1 用 `Host` 头，HTTP/2 用 `:authority`
/// （hyper 把 `:authority` 放进 URI，**不会**补 Host 头 —— 只查 Host 会把
/// 合法 h2 客户端全误杀）。
fn host_identity(headers: &HeaderMap, authority: Option<&str>) -> Option<String> {
    headers
        .get(HOST)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or_else(|| authority.map(|s| s.trim().to_string()))
        .filter(|s| !s.is_empty())
}

/// 来源边界总闸。返回 `Err(reason)` = 拒绝（reason 自解释，可直接回给调用方）。
///
/// 三道判定，按「信号强度」排序：
///   1. **Host** —— DNS rebinding 的唯一可靠防线（rebinding 时 origin 两边
///      字符串相同，跨源限制与 `Sec-Fetch-Site` 全都失效）。
///   2. **Origin** —— 跨站网页直连（`Origin` 主机名不是本机）。
///   3. **`Sec-Fetch-Site`** —— 补漏：浏览器跨站且没给出可用 Origin。
pub fn check_source(
    headers: &HeaderMap,
    authority: Option<&str>,
    policy: &SourcePolicy,
) -> Result<(), String> {
    let host = host_identity(headers, authority).ok_or_else(|| {
        "请求缺少主机标识（HTTP/1.1 需要 Host 头，HTTP/2 使用 :authority）—— 无法确认请求目标为本服务，拒绝"
            .to_string()
    })?;
    if !host_is_local(&host, policy.port, &policy.extra_hosts) {
        return Err(format!(
            "Host 标识 {host:?} 不是本机地址（只接受 127.0.0.1 / localhost / [::1]，且端口需为 {}）—— 拒绝跨站 / DNS rebinding 请求",
            policy.port
        ));
    }

    let origin = headers.get("origin").and_then(|v| v.to_str().ok()).map(|s| s.trim().to_string());
    let origin_usable = match origin.as_deref() {
        None => false,
        Some(o) if o.eq_ignore_ascii_case("null") => false,
        Some(_) => true,
    };
    if origin_usable && !origin_is_local(origin.as_deref().unwrap_or(""), &policy.extra_hosts) {
        return Err(format!(
            "Origin {:?} 不是本机来源 —— 拒绝跨站网页直连",
            origin.as_deref().unwrap_or("")
        ));
    }
    if !origin_usable && sec_fetch_site_is_cross_site(headers) {
        return Err(
            "Sec-Fetch-Site: cross-site 且无可用 Origin —— 拒绝浏览器跨站请求".to_string(),
        );
    }
    Ok(())
}

/// token 鉴权。
///
/// - 未配置 token ⇒ 匿名放行（**保持默认可用性**；真正的防线是来源校验）。
/// - 配了 token ⇒ 必须带 `Authorization: Bearer <token>`；
///   比较走 `ct_eq`（恒定时间，不泄露前缀匹配进度）。
/// - `?token=<token>` 查询参数**默认不认**（`allow_token_query` 需显式开启）——
///   token 落 URL 会进浏览器历史 / 访问日志 / shell history，泄露面比 header 大一个量级。
/// - `allow_anon` ⇒ 显式降级，配了 token 也放行匿名。
pub fn check_auth(
    headers: &HeaderMap,
    query: &HashMap<String, String>,
    auth: &AuthConfig,
) -> bool {
    let Some(token) = auth.token.as_deref() else {
        return true;
    };
    if auth.allow_anon {
        return true;
    }
    let bearer = format!("Bearer {token}");
    if let Some(h) = headers.get(AUTHORIZATION) {
        if let Ok(s) = h.to_str() {
            if ct_eq(s.as_bytes(), bearer.as_bytes()) {
                return true;
            }
        }
    }
    if auth.allow_token_query {
        if let Some(q) = query.get("token") {
            if ct_eq(q.as_bytes(), token.as_bytes()) {
                return true;
            }
        }
    }
    false
}

/// 403 拒绝响应（JSON，自解释）。
pub fn forbidden_response(reason: &str) -> Response<Body> {
    let mut r = Response::new(Body::from(
        json!({
            "ok": false,
            "error": format!("WC_AGENT_FORBIDDEN: {reason}"),
        })
        .to_string(),
    ));
    *r.status_mut() = StatusCode::FORBIDDEN;
    r.headers_mut().insert(
        CONTENT_TYPE,
        HeaderValue::from_static("application/json; charset=utf-8"),
    );
    r
}

/// 当前保护边界的人类可读描述（`/health` 返回给调用方，无需外部 Agent 猜测）。
pub fn protection_summary(auth: &AuthConfig, policy: &SourcePolicy) -> Vec<String> {
    let mut v = vec![
        "仅监听 127.0.0.1（不经过网络栈，不暴露给局域网）".to_string(),
        "Host 标识必须为本机地址且端口匹配 —— 挡住 DNS rebinding（跨源限制对 rebinding 无效）".to_string(),
        "Origin 存在时其主机必须为本机 —— 挡住跨站网页直连".to_string(),
    ];
    if auth.auth_required() {
        v.push("已配置 token：/canvas-ops 与 /mcp 必须带 Authorization: Bearer（恒定时间比较）".to_string());
    } else if auth.allow_anon {
        v.push("WEBCRAFT_AGENT_ALLOW_ANON=1：已显式降级为免鉴权（配了 token 也不校验）".to_string());
    } else {
        v.push("未配置 token：/canvas-ops 与 /mcp 免鉴权，由上述来源边界防护（建议配置 WEBCRAFT_AGENT_TOKEN）".to_string());
    }
    if auth.allow_token_query {
        v.push("WEBCRAFT_AGENT_TOKEN_QUERY=1：额外接受 ?token= 查询参数（token 会进入 URL/访问日志/历史记录 —— 仅限本机调试，请勿在共享环境启用）".to_string());
    } else if auth.auth_required() {
        v.push("查询参数 ?token= 不被接受：token 出现在 URL 中会进入浏览器历史/访问日志/shell history，请改用 Authorization: Bearer".to_string());
    }
    if !policy.extra_hosts.is_empty() {
        v.push(format!(
            "额外放行的 Host/Origin 主机名（WEBCRAFT_AGENT_ALLOW_HOSTS）：{}",
            policy.extra_hosts.join(", ")
        ));
    }
    v
}

/// 来源边界中间件：**在 body 解析之前**挡住「不是本机来源」的写请求。
///
/// 为什么必须排在 extractor 之前：axum 的 `Json` extractor 失败会先返回 415，
/// 那样恶意来源拿到的是「格式不对」而不是「被拒绝」，语义不诚实；更关键的是
/// 一旦将来有人把 `Json` 换成 `Bytes`（放宽 content-type 要求），浏览器跨站
/// 简单请求就能打进来 —— 校验必须**独立于** body 解析存在。
///
/// 只依赖 `SourcePolicy`（不依赖 `AgentApiState`）：这样它能被独立测试，
/// 也能被其他入口复用。
pub async fn source_guard_middleware(
    State(policy): State<SourcePolicy>,
    req: Request,
    next: Next,
) -> Response<Body> {
    // HTTP/2 没有 Host 头，:authority 落在 URI 上 —— 两个来源都要看。
    let authority = req.uri().authority().map(|a| a.as_str().to_string());
    if let Err(reason) = check_source(req.headers(), authority.as_deref(), &policy) {
        return forbidden_response(&reason);
    }
    next.run(req).await
}

/// Pro 门禁的拒绝响应体。给第三方 AI 客户端一个明确原因，
/// 而不是让它对着静默失败猜谜。
pub const PRO_REQUIRED_MESSAGE: &str =
    "WebCraft Pro required: the free trial has ended. Upgrade in the app to unlock the Agent API.";

/// Pro 门禁判定。`premium` 为真则放行（返回 `None`），否则返回 402 响应。
///
/// 抽成纯函数的原因：中间件本身要构造 `Next`，在测试里很难造；
/// 而 402 这条分支是**付费墙的最后一道防线**，必须有测试覆盖。
/// 把判定参数化后，任何平台都能测到（Windows 的"试用到期"语义由
/// `LicensingService` 的单测负责）。
pub fn pro_gate_response(premium: bool) -> Option<Response<Body>> {
    if premium {
        return None;
    }
    let mut r = Response::new(Body::from(PRO_REQUIRED_MESSAGE));
    *r.status_mut() = StatusCode::PAYMENT_REQUIRED;
    Some(r)
}

/// Reject Pro write endpoints once the trial has expired without a Pro license.
/// Returns 402 with an actionable upgrade message so third-party AI clients get
/// a clear reason instead of a silent failure. Uses a synchronous, fail-closed
/// license check so it works inside the axum middleware chain.
pub async fn pro_guard_middleware(
    State(licensing): State<Arc<LicensingService>>,
    req: Request,
    next: Next,
) -> Response<Body> {
    if let Some(resp) = pro_gate_response(licensing.is_premium_access()) {
        return resp;
    }
    next.run(req).await
}

/// 401 响应（沿用旧口径：带 `WWW-Authenticate: Bearer`）。
pub fn unauthorized_response() -> Response<Body> {
    let mut r = Response::new(Body::from("unauthorized"));
    *r.status_mut() = StatusCode::UNAUTHORIZED;
    r.headers_mut().insert(
        axum::http::header::WWW_AUTHENTICATE,
        HeaderValue::from_static("Bearer"),
    );
    r
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    fn hm(pairs: &[(&str, &str)]) -> HeaderMap {
        let mut m = HeaderMap::new();
        for (k, v) in pairs {
            m.insert(
                axum::http::HeaderName::from_bytes(k.as_bytes()).unwrap(),
                HeaderValue::from_str(v).unwrap(),
            );
        }
        m
    }

    fn policy() -> SourcePolicy {
        SourcePolicy {
            port: 18755,
            extra_hosts: Vec::new(),
        }
    }

    // ── Pro 门禁（付费墙最后一道防线）────────────────────────────────────
    #[test]
    fn pro_gate_passes_premium_users() {
        assert!(pro_gate_response(true).is_none());
    }

    #[tokio::test]
    async fn pro_gate_blocks_expired_users_with_402() {
        let resp = pro_gate_response(false).expect("expired user must be blocked");
        assert_eq!(resp.status(), StatusCode::PAYMENT_REQUIRED);
        let body = resp.into_body();
        // 响应体要给第三方 AI 客户端一个明确原因，而不是静默失败。
        assert_eq!(
            axum::body::to_bytes(body, usize::MAX)
                .await
                .expect("read body"),
            PRO_REQUIRED_MESSAGE.as_bytes()
        );
    }

    // ── ct_eq ────────────────────────────────────────────────────────────
    #[test]
    fn ct_eq_is_exact() {
        assert!(ct_eq(b"abc", b"abc"));
        assert!(ct_eq(b"", b""));
        assert!(!ct_eq(b"abc", b"abd"));
        assert!(!ct_eq(b"abc", b"ab"));
        assert!(!ct_eq(b"ab", b"abc"));
        // 长度差 256 时不得因 `as u8` 截断折叠而被吞没（历史缺陷）
        assert!(!ct_eq(b"a", &b"a\0".repeat(256)[..]));
    }

    // ── Host ─────────────────────────────────────────────────────────────
    #[test]
    fn host_must_be_local_and_port_matched() {
        let p = policy();
        assert!(host_is_local("127.0.0.1:18755", p.port, &p.extra_hosts));
        assert!(host_is_local("localhost:18755", p.port, &p.extra_hosts));
        assert!(host_is_local("[::1]:18755", p.port, &p.extra_hosts));
        assert!(host_is_local("127.0.0.1", p.port, &p.extra_hosts));
        // 端口不符 = 不是打给本服务
        assert!(!host_is_local("127.0.0.1:8080", p.port, &p.extra_hosts));
        // rebinding 场景：Host 自称攻击者域名
        assert!(!host_is_local("evil.com:18755", p.port, &p.extra_hosts));
        assert!(!host_is_local("evil.com:18755.evil.com", p.port, &p.extra_hosts));
        // 假 Host 头绕过
        assert!(!host_is_local("127.0.0.1.evil.com:18755", p.port, &p.extra_hosts));
    }

    #[test]
    fn extra_hosts_escape_hatch_skips_port_check() {
        let p = SourcePolicy {
            port: 18755,
            extra_hosts: vec!["agent.example.com".to_string()],
        };
        assert!(host_is_local("agent.example.com", p.port, &p.extra_hosts));
        assert!(host_is_local("AGENT.EXAMPLE.COM", p.port, &p.extra_hosts));
        assert!(!host_is_local("other.example.com", p.port, &p.extra_hosts));
    }

    // ── Origin ───────────────────────────────────────────────────────────
    #[test]
    fn origin_rules() {
        let e: Vec<String> = Vec::new();
        // 无 Origin（curl / MCP 客户端）放行
        assert!(origin_is_local("", &e));
        // null（file:// / sandboxed iframe）放行
        assert!(origin_is_local("null", &e));
        // 本机 origin 放行（端口不限：本机调试页 localhost:3000 也要能用）
        assert!(origin_is_local("http://localhost:3000", &e));
        assert!(origin_is_local("http://127.0.0.1:8080", &e));
        assert!(origin_is_local("https://localhost", &e));
        // 跨站 origin 拒绝
        assert!(!origin_is_local("http://evil.com", &e));
        assert!(!origin_is_local("https://evil.com:18755", &e));
        // 畸形 / 非 http scheme 拒绝
        assert!(!origin_is_local("evil.com", &e));
        assert!(!origin_is_local("file://evil.com", &e));
    }

    // ── check_source ─────────────────────────────────────────────────────
    #[test]
    fn dns_rebinding_is_rejected_by_host_check() {
        // 攻击者域名解析到 127.0.0.1，浏览器认为同源 ⇒ Origin/Sec-Fetch 全失效
        let h = hm(&[("host", "evil.com:18755"), ("origin", "http://evil.com:18755")]);
        let err = check_source(&h, None, &policy()).expect_err("rebinding 必须被拒");
        assert!(err.contains("Host"));
        assert!(err.contains("DNS rebinding"));
    }

    #[test]
    fn cross_site_web_page_is_rejected_by_origin_check() {
        let h = hm(&[
            ("host", "127.0.0.1:18755"),
            ("origin", "http://evil.com"),
            ("sec-fetch-site", "cross-site"),
        ]);
        let err = check_source(&h, None, &policy()).expect_err("跨站必须被拒");
        assert!(err.contains("Origin"));
    }

    #[test]
    fn local_client_passes_source_check() {
        let h = hm(&[("host", "127.0.0.1:18755")]);
        assert!(check_source(&h, None, &policy()).is_ok());
    }

    #[test]
    fn missing_host_identity_is_rejected() {
        let h = hm(&[]);
        let err = check_source(&h, None, &policy()).expect_err("缺主机标识必须被拒");
        assert!(err.contains("主机标识"));
    }

    #[test]
    fn http2_authority_is_accepted_instead_of_host() {
        // h2 没有 Host 头，只有 :authority（hyper 放进 URI）
        let h = hm(&[]);
        assert!(check_source(&h, Some("127.0.0.1:18755"), &policy()).is_ok());
        assert!(check_source(&h, Some("evil.com:18755"), &policy()).is_err());
    }

    #[test]
    fn cross_site_without_usable_origin_is_rejected_by_sec_fetch_site() {
        let h = hm(&[("host", "127.0.0.1:18755"), ("sec-fetch-site", "cross-site")]);
        let err = check_source(&h, None, &policy()).expect_err("cross-site 必须被拒");
        assert!(err.contains("Sec-Fetch-Site"));
    }

    #[test]
    fn cross_site_with_local_origin_is_allowed() {
        // 本机调试页（localhost:3000）访问本机端点：浏览器标 cross-site，
        // 但 Origin 是本机 ⇒ 不是攻击，放行。
        let h = hm(&[
            ("host", "127.0.0.1:18755"),
            ("origin", "http://localhost:3000"),
            ("sec-fetch-site", "cross-site"),
        ]);
        assert!(check_source(&h, None, &policy()).is_ok());
    }

    // ── check_auth ───────────────────────────────────────────────────────
    #[test]
    fn auth_without_token_allows_anonymous() {
        let cfg = AuthConfig {
            token: None,
            allow_anon: false,
            allow_token_query: false,
        };
        assert!(check_auth(&hm(&[]), &HashMap::new(), &cfg));
        assert!(!cfg.auth_required());
    }

    #[test]
    fn auth_with_token_requires_bearer() {
        let cfg = AuthConfig {
            token: Some(Arc::from("s3cr3t")),
            allow_anon: false,
            allow_token_query: false,
        };
        assert!(cfg.auth_required());
        assert!(!check_auth(&hm(&[]), &HashMap::new(), &cfg));
        // 错误 token / 错误前缀都不放行
        assert!(!check_auth(
            &hm(&[("authorization", "Bearer s3cr3tX")]),
            &HashMap::new(),
            &cfg
        ));
        assert!(!check_auth(
            &hm(&[("authorization", "Basic s3cr3t")]),
            &HashMap::new(),
            &cfg
        ));
        // 正确 Bearer 放行
        assert!(check_auth(
            &hm(&[("authorization", "Bearer s3cr3t")]),
            &HashMap::new(),
            &cfg
        ));
    }

    /// P2-11：token 落 URL 的泄露面（浏览器历史 / 访问日志 / shell history / Referer）
    /// 比 header 大一个量级 ⇒ 查询参数**默认不认**，必须显式开启。
    #[test]
    fn token_query_is_rejected_by_default() {
        let cfg = AuthConfig {
            token: Some(Arc::from("s3cr3t")),
            allow_anon: false,
            allow_token_query: false,
        };
        let mut q = HashMap::new();
        q.insert("token".to_string(), "s3cr3t".to_string());
        // 正确的 token 放在 URL 里也不放行（默认关）
        assert!(!check_auth(&hm(&[]), &q, &cfg));
        // 但 Bearer 头照常放行（这条路径不受影响）
        assert!(check_auth(
            &hm(&[("authorization", "Bearer s3cr3t")]),
            &q,
            &cfg
        ));
    }

    #[test]
    fn token_query_works_when_explicitly_enabled() {
        let cfg = AuthConfig {
            token: Some(Arc::from("s3cr3t")),
            allow_anon: false,
            allow_token_query: true,
        };
        let mut q = HashMap::new();
        q.insert("token".to_string(), "s3cr3t".to_string());
        assert!(check_auth(&hm(&[]), &q, &cfg));
        // 错误 query 仍不放行
        let mut q2 = HashMap::new();
        q2.insert("token".to_string(), "s3cr3tX".to_string());
        assert!(!check_auth(&hm(&[]), &q2, &cfg));
    }

    #[test]
    fn protection_summary_states_the_query_policy() {
        let policy = SourcePolicy {
            port: 18755,
            extra_hosts: vec![],
        };
        // 默认：明说"查串不被接受"
        let cfg = AuthConfig {
            token: Some(Arc::from("s3cr3t")),
            allow_anon: false,
            allow_token_query: false,
        };
        let s = protection_summary(&cfg, &policy);
        assert!(s.iter().any(|x| x.contains("?token=") && x.contains("不被接受")));
        // 开启：明说"已被接受 + 风险"
        let cfg2 = AuthConfig {
            token: Some(Arc::from("s3cr3t")),
            allow_anon: false,
            allow_token_query: true,
        };
        let s2 = protection_summary(&cfg2, &policy);
        assert!(s2.iter().any(|x| x.contains("TOKEN_QUERY") && x.contains("接受")));
    }

    #[test]
    fn allow_anon_downgrades_token_requirement() {
        let cfg = AuthConfig {
            token: Some(Arc::from("s3cr3t")),
            allow_anon: true,
            allow_token_query: false,
        };
        assert!(!cfg.auth_required());
        assert!(check_auth(&hm(&[]), &HashMap::new(), &cfg));
    }

    #[test]
    fn env_parsers_are_pure() {
        assert!(parse_allow_anon("1"));
        assert!(parse_allow_anon(" true "));
        assert!(!parse_allow_anon("0"));
        assert!(!parse_allow_anon(""));
        assert_eq!(
            parse_extra_hosts("A.com, b.com ,,c.com"),
            vec!["a.com", "b.com", "c.com"]
        );
    }

    // ── 端到端：真实 HTTP 请求（raw TCP，可精确伪造 Host） ────────────────
    //
    // 为什么用 raw TCP 而不是 reqwest：rebinding 攻击的要点就是 Host 头
    // **不等于** URL 里的主机 —— reqwest 会用 URL 的 authority 覆盖 Host，
    // 根本构造不出这种请求。
    mod e2e {
        use super::*;
        use axum::{
            Router,
            extract::Json,
            routing::{get, post},
        };
        use tokio::io::{AsyncReadExt, AsyncWriteExt};

        /// 起一个只挂来源边界中间件的服务，返回实际端口。
        /// 策略里的 port 用**实际**端口（真实端点也是这么做的 —— 端口被占用
        /// 时会 +1…+10 递增，用配置端口校验会将合法请求全部误判）。
        async fn serve() -> u16 {
            let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
                .await
                .expect("bind");
            let port = listener.local_addr().unwrap().port();
            let policy = SourcePolicy {
                port,
                extra_hosts: Vec::new(),
            };
            let app = Router::new()
                .route(
                    "/canvas-ops",
                    post(|| async { Json(json!({ "ok": true })) }).route_layer(
                        axum::middleware::from_fn_with_state(
                            policy,
                            super::source_guard_middleware,
                        ),
                    ),
                )
                .route("/health", get(|| async { Json(json!({ "ok": true })) }));
            tokio::spawn(async move {
                let _ = axum::serve(listener, app).await;
            });
            // 让 accept 循环先跑起来
            tokio::time::sleep(std::time::Duration::from_millis(30)).await;
            port
        }

        async fn raw(port: u16, request: &str) -> String {
            let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port))
                .await
                .expect("connect");
            stream.write_all(request.as_bytes()).await.expect("write");
            let mut buf = Vec::new();
            let mut chunk = [0u8; 2048];
            loop {
                let n = stream.read(&mut chunk).await.expect("read");
                if n == 0 {
                    break;
                }
                buf.extend_from_slice(&chunk[..n]);
                let s = String::from_utf8_lossy(&buf);
                if let Some(pos) = s.find("\r\n\r\n") {
                    let body = &buf[pos + 4..];
                    let want = s
                        .split("\r\n\r\n")
                        .nth(1)
                        .map(|b| b.len())
                        .unwrap_or(0);
                    if body.len() >= want {
                        break;
                    }
                }
            }
            String::from_utf8_lossy(&buf).to_string()
        }

        fn post_req(host: &str, port: u16, extra: &str) -> String {
            format!(
                "POST /canvas-ops HTTP/1.1\r\nHost: {host}:{port}\r\nContent-Type: application/json\r\n{extra}Content-Length: 2\r\nConnection: close\r\n\r\n{{}}"
            )
        }

        #[tokio::test]
        async fn local_host_reaches_the_endpoint() {
            let port = serve().await;
            let resp = raw(port, &post_req("127.0.0.1", port, "")).await;
            assert!(
                resp.starts_with("HTTP/1.1 200"),
                "本机 Host 应放行，实际响应：{resp}"
            );
        }

        #[tokio::test]
        async fn rebinding_host_is_rejected_end_to_end() {
            let port = serve().await;
            // 攻击者域名解析到 127.0.0.1，浏览器认为同源 ⇒ 只能靠 Host 挡
            let resp = raw(port, &post_req("evil.com", port, "")).await;
            assert!(
                resp.starts_with("HTTP/1.1 403"),
                "rebinding Host 必须被 403 挡下，实际响应：{resp}"
            );
            assert!(resp.contains("WC_AGENT_FORBIDDEN"));
            assert!(resp.contains("DNS rebinding"));
        }

        #[tokio::test]
        async fn cross_site_origin_is_rejected_end_to_end() {
            let port = serve().await;
            let resp = raw(
                port,
                &post_req("127.0.0.1", port, "Origin: http://evil.com\r\n"),
            )
            .await;
            assert!(
                resp.starts_with("HTTP/1.1 403"),
                "跨站 Origin 必须被 403 挡下，实际响应：{resp}"
            );
            assert!(resp.contains("Origin"));
        }

        #[tokio::test]
        async fn local_origin_from_dev_page_is_allowed() {
            let port = serve().await;
            let resp = raw(
                port,
                &post_req(
                    "127.0.0.1",
                    port,
                    "Origin: http://localhost:3000\r\nSec-Fetch-Site: cross-site\r\n",
                ),
            )
            .await;
            assert!(
                resp.starts_with("HTTP/1.1 200"),
                "本机调试页应放行，实际响应：{resp}"
            );
        }
    }
}
