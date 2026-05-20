/**
 * inject.js — runs on every claude.ai page.
 * If content.js recently stashed a prompt in chrome.storage.local, type it
 * into Claude's input box and click Send.
 */
(async () => {
  const { prxPrompt } = await chrome.storage.local.get("prxPrompt");
  if (!prxPrompt || !prxPrompt.prompt) return;
  if (Date.now() - prxPrompt.at > 60000) {
    await chrome.storage.local.remove("prxPrompt");
    return;
  }
  await chrome.storage.local.remove("prxPrompt");

  const editor = await waitFor(
    'div[contenteditable="true"].ProseMirror, div[contenteditable="true"]',
    15000
  );
  if (!editor) return;

  editor.focus();
  // execCommand("insertText") still works for contenteditable and goes
  // through ProseMirror's normal input handling so React state stays in sync.
  const ok = document.execCommand("insertText", false, prxPrompt.prompt);
  if (!ok) {
    editor.textContent = prxPrompt.prompt;
    editor.dispatchEvent(
      new InputEvent("input", { bubbles: true, inputType: "insertText" })
    );
  }

  const send = await waitFor(
    'button[aria-label*="Send" i]:not([disabled])',
    8000
  );
  if (send) {
    setTimeout(() => send.click(), 400);
    return;
  }
  // Fallback: simulate pressing Enter inside the editor.
  editor.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Enter",
      code: "Enter",
      bubbles: true
    })
  );

  function waitFor(selector, timeoutMs) {
    return new Promise((resolve) => {
      const start = Date.now();
      const tick = () => {
        const el = document.querySelector(selector);
        if (el) return resolve(el);
        if (Date.now() - start > timeoutMs) return resolve(null);
        requestAnimationFrame(tick);
      };
      tick();
    });
  }
})();
