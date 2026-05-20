// content.js — runs on every GitHub PR page (see manifest.json `matches`).
// Injects an "Explain PR" button next to the Files Changed tab. On click it
// grabs the PR title + diff, stashes a prompt in chrome.storage.local, and
// opens claude.ai/new in a new tab. inject.js takes over from there.
(() => {
  const BTN_ID = "prx-explain-btn";
  const PR_RE = /^\/[^/]+\/[^/]+\/pull\/\d+/;
  const MAX_DIFF = 15000;

  const onPr = () => PR_RE.test(location.pathname);

  function coords() {
    const m = location.pathname.match(/^\/([^/]+)\/([^/]+)\/pull\/(\d+)/);
    return m ? { owner: m[1], repo: m[2], num: m[3] } : null;
  }

  // GitHub uses two different PR tab layouts depending on the page:
  //   - Modern: <nav class="UnderlineNav"><ul class="UnderlineNav-body">
  //   - Legacy: <nav class="tabnav-tabs"> (older PR pages, archived repos)
  // We try the modern one first, fall back to legacy, and finally try to
  // locate the "Files changed" link and use its parent container.
  function findNav() {
    const ul = document.querySelector(
      'nav[aria-label="Pull request tabs"] ul.UnderlineNav-body, ul.UnderlineNav-body'
    );
    if (ul) return { kind: "underline", container: ul };
    const legacy = document.querySelector(".tabnav-tabs");
    if (legacy) return { kind: "tabnav", container: legacy };
    const filesLink = document.querySelector(
      'a[data-tab-item*="files"], a[id="files_tab"]'
    );
    if (filesLink) {
      let p = filesLink.parentElement;
      while (p && p.tagName !== "UL" && p.tagName !== "NAV") p = p.parentElement;
      if (p) return { kind: p.tagName === "UL" ? "underline" : "tabnav", container: p };
    }
    return null;
  }

  // Standalone SVG icon, white-filled so it sits on the purple gradient.
  const ICON_SVG =
    '<svg class="prx-explain-icon" viewBox="0 0 16 16" width="14" height="14" fill="white" aria-hidden="true">' +
    '<path d="M8 0L9.5 5.5L15 7L9.5 8.5L8 14L6.5 8.5L1 7L6.5 5.5Z"/>' +
    '<circle cx="13" cy="2" r="1"/>' +
    '<circle cx="3" cy="12" r="0.8"/>' +
    "</svg>";

  function buildButton() {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "prx-explain-btn";
    btn.innerHTML = ICON_SVG + '<span class="prx-explain-label">Explain PR</span>';
    btn.addEventListener("click", onClick);
    return btn;
  }

  function inject() {
    if (!onPr() || document.getElementById(BTN_ID)) return;
    const found = findNav();
    if (!found) return;
    const btn = buildButton();
    if (found.kind === "underline") {
      // Wrap in <li> so the button sits inside <ul.UnderlineNav-body>
      // alongside GitHub's own tab list items. The button itself is styled
      // entirely by .prx-explain-btn — no GitHub tab classes are added.
      const li = document.createElement("li");
      li.id = BTN_ID;
      li.className = "prx-explain-li";
      li.appendChild(btn);
      found.container.appendChild(li);
    } else {
      btn.id = BTN_ID;
      found.container.appendChild(btn);
    }
  }

  async function onClick(e) {
    e.preventDefault();
    const c = coords();
    if (!c) return;
    const btn = e.currentTarget;
    const original = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = "Reading PR…";
    try {
      const titleEl = document.querySelector(
        "bdi.js-issue-title, .js-issue-title, h1.gh-header-title"
      );
      const title = titleEl ? titleEl.textContent.trim() : `PR #${c.num}`;
      // Ask the service worker to fetch the diff — content scripts can't
      // follow GitHub's cross-origin redirect to patch-diff.githubusercontent
      // due to CORS, but the worker can.
      const resp = await chrome.runtime.sendMessage({
        type: "fetchDiff",
        owner: c.owner,
        repo: c.repo,
        num: c.num
      });
      if (!resp || !resp.ok) {
        throw new Error(resp?.error || "Diff fetch failed.");
      }
      let diff = resp.text;
      if (diff.length > MAX_DIFF) {
        diff = diff.slice(0, MAX_DIFF) + "\n\n[... diff truncated ...]";
      }
      const prompt =
        `Please explain this GitHub Pull Request:\n\n` +
        `Title: ${title}\n\n` +
        `Changes:\n${diff}\n\n` +
        `Provide:\n` +
        `1. Plain English summary of what this PR does\n` +
        `2. Critical files to review\n` +
        `3. Any bugs or risks you spot\n` +
        `4. Suggested review comments`;
      await chrome.storage.local.set({
        prxPrompt: { prompt, at: Date.now() }
      });
      window.open("https://claude.ai/new", "_blank");
    } catch (err) {
      alert("Explain PR: could not read this PR.\n\n" + err.message);
    } finally {
      btn.disabled = false;
      btn.innerHTML = original;
    }
  }

  new MutationObserver(inject).observe(document.documentElement, {
    childList: true,
    subtree: true
  });
  inject();
})();
