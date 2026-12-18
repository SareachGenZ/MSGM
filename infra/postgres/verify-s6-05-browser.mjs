import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

// Optional local smoke test. Use an isolated profile with the synthetic fixture only.
export async function checkCollectionPage(webOrigin, evA, cookie) {
  assert.equal(new URL(webOrigin).hostname, "127.0.0.1");
  const profile = await mkdtemp(join(tmpdir(), "wgms-session-"));
  const chrome = spawn(
    process.env.WGMS_TEST_CHROME,
    [
      "--headless=new",
      "--disable-background-networking",
      "--no-first-run",
      "--no-default-browser-check",
      "--remote-debugging-port=0",
      "--user-data-dir=" + profile,
      "about:blank",
    ],
    { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] },
  );
  let ws;
  try {
    const port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("Browser startup timed out")), 10000);
      chrome.once("error", reject);
      chrome.stderr.on("data", (chunk) => {
        const match = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/.exec(String(chunk));
        if (match) {
          clearTimeout(timer);
          resolve(match[1]);
        }
      });
    });
    const pages = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
    ws = new WebSocket(pages.find((p) => p.type === "page").webSocketDebuggerUrl);
    await once(ws, "open");
    let id = 0;
    function command(method, params = {}) {
      return new Promise((resolve, reject) => {
        const seq = ++id;
        const timer = setTimeout(() => reject(Error(method + " timed out")), 6000);
        function receive(e) {
          const msg = JSON.parse(e.data);
          if (msg.id !== seq) return;
          clearTimeout(timer);
          ws.removeEventListener("message", receive);
          if (msg.error) reject(Error(method + " failed"));
          else resolve(msg.result);
        }
        ws.addEventListener("message", receive);
        ws.send(JSON.stringify({ id: seq, method, params }));
      });
    }
    async function evaluate(expression) {
      const { result, exceptionDetails } = await command("Runtime.evaluate", {
        expression,
        returnByValue: true,
      });
      assert.ok(!exceptionDetails, expression);
      return result.value;
    }
    async function waitFor(expression) {
      for (let i = 0; i < 80; i++) {
        if (await evaluate(expression)) return;
        await delay(125);
      }
      throw Error("Missing " + expression);
    }
    for (const pair of cookie.split(/; */)) {
      const idx = pair.indexOf("=");
      assert.ok(
        (
          await command("Network.setCookie", {
            name: pair.slice(0, idx),
            value: pair.slice(idx + 1),
            url: webOrigin,
            httpOnly: true,
          })
        ).success,
      );
    }
    const resize = (width) =>
      command("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
    await resize(1600);
    await command("Page.navigate", { url: webOrigin + "/events/" + evA + "/collection" });
    await waitFor('document.body?.innerText.includes("Gift totals")');
    for (const width of [1600, 375]) {
      await resize(width);
      await delay(300);
      const [content, overflow, gap] = await evaluate(
        '(()=>{const el=document.querySelector(".collection-view");return [el.offsetWidth,document.documentElement.scrollWidth-innerWidth,el.parentElement.clientWidth-el.offsetWidth]})()',
      );
      console.log("Collection layout", width, { content, overflow, gap });
      assert.ok(content > width * 0.7 && overflow <= 0 && gap <= 80);
    }
    await evaluate(
      '[...document.querySelectorAll(".desk-choice")].find(el=>el.innerText.includes("Garden desk")).click()',
    );
    await waitFor('document.querySelector(".collection-view tbody")?.innerText.includes("50000")');
    await evaluate('document.querySelector("#desk-name").focus()');
    await command("Input.insertText", { text: "Mobile desk" });
    await evaluate('document.querySelector("#desk-name").form.requestSubmit()');
    await waitFor(
      'document.querySelector(".collection-view .desk-grid section h2")?.innerText==="Mobile desk"',
    );
    assert.ok(await evaluate('document.body.innerText.includes("Open session")'));
    console.log("PASS WG-S6-05 browser layout, session selection and mobile creation");
  } finally {
    ws?.close();
    if (chrome.exitCode === null && chrome.pid) {
      const exited = once(chrome, "exit");
      chrome.kill();
      await exited;
    }
    await rm(profile, { force: true, recursive: true, maxRetries: 5, retryDelay: 200 });
  }
}
