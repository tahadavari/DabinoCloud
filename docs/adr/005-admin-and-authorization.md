# 005 — URL search identity and cookie authorization

**Context.** Staff share search URLs, browsers receive out-of-order responses, and financial actions have a stricter role boundary.

**Decision.** Put the full server query in the URL and canonicalize it into the query key. The active view observes its own key and sends the abort signal. Use ASP.NET Core role policies, an HttpOnly same-origin session cookie, and anti-CSRF token validation on mutations.

**Alternatives.** Keeping search only in component state makes links incomplete. A single mutable result slot permits an old response to replace a new one. Storing access tokens in browser script storage increases exposure on a script compromise.

**Trade-offs and consequences.** Filters use an explicit Apply action and the browser can navigate back through prior searches. Same-origin routing simplifies credential handling and the reverse proxy is the only published service.
