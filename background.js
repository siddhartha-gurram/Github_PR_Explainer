// background.js — MV3 service worker.
// Handles diff fetching on behalf of the content script. Content scripts
// can't follow GitHub's cross-origin redirect to patch-diff.githubusercontent
// due to CORS; the worker can. We try two strategies in order:
//   1. api.github.com — serves the diff directly with no redirect (works for
//      public repos without auth, has clean CORS headers).
//   2. github.com/.../pull/N.diff with credentials:include — follows the
//      redirect to patch-diff.githubusercontent and includes the user's
//      session cookies, so it works for private repos the user has access to.
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== "fetchDiff") return false;
  (async () => {
    try {
      const result = await fetchDiff(msg);
      sendResponse(result);
    } catch (e) {
      console.error("[prx bg] unexpected error:", e);
      sendResponse({ ok: false, error: e?.message || String(e) });
    }
  })();
  return true;
});

async function fetchDiff({ owner, repo, num }) {
  if (!owner || !repo || !num) {
    return { ok: false, error: "Missing owner/repo/num in message." };
  }

  // ---- Attempt 1: api.github.com ----------------------------------------
  const apiUrl = `https://api.github.com/repos/${owner}/${repo}/pulls/${num}`;
  console.log("[prx bg] attempt 1 — API:", apiUrl);
  try {
    const res = await fetch(apiUrl, {
      headers: { Accept: "application/vnd.github.diff" }
    });
    console.log("[prx bg] API status:", res.status);
    if (res.ok) {
      const text = await res.text();
      if (text && text.length > 0) {
        return { ok: true, text, via: "api" };
      }
      console.warn("[prx bg] API returned empty body; falling back.");
    } else if (res.status !== 401 && res.status !== 404) {
      // Hard failure that isn't "no auth / not found" — bail with that error.
      return {
        ok: false,
        error: `GitHub API returned ${res.status} ${res.statusText}`
      };
    } else {
      console.log("[prx bg] API said", res.status, "→ trying cookie fallback.");
    }
  } catch (e) {
    console.warn("[prx bg] API attempt threw:", e?.message || e);
  }

  // ---- Attempt 2: github.com/.../pull/N.diff with session cookie ---------
  const diffUrl = `https://github.com/${owner}/${repo}/pull/${num}.diff`;
  console.log("[prx bg] attempt 2 — cookie:", diffUrl);
  try {
    const res = await fetch(diffUrl, { credentials: "include" });
    console.log("[prx bg] cookie status:", res.status, "final URL:", res.url);
    if (!res.ok) {
      return {
        ok: false,
        error: `GitHub returned ${res.status} ${res.statusText} (cookie fallback). Is the repo private and you're not logged in?`
      };
    }
    const text = await res.text();
    return { ok: true, text, via: "cookie" };
  } catch (e) {
    console.error("[prx bg] cookie attempt threw:", e);
    return {
      ok: false,
      error:
        "Both fetch attempts failed. Last error: " + (e?.message || String(e))
    };
  }
}
