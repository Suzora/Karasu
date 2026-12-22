#!/usr/bin/env node
// Fails when an effect makes scrolling stutter in software-drawn WebKitGTK; without a display, run it under `xvfb-run -a`.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, "..");
const DRIVER = process.env.WEBKIT_DRIVER ?? "/usr/bin/WebKitWebDriver";
const BROWSER =
  process.env.WEBKIT_BROWSER ??
  ["/usr/lib/webkit2gtk-4.1/MiniBrowser", "/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser"].find((p) => existsSync(p));
if (!existsSync(DRIVER) || !BROWSER) {
  console.error("scroll-check: needs WebKitWebDriver and WebKitGTK's MiniBrowser; set WEBKIT_DRIVER and WEBKIT_BROWSER");
  process.exit(1);
}

const BASE = "http://localhost:5198/scripts/screens/index.html";
const DRIVER_PORT = 4567;
const ROUNDS = 5;
/** `max` is how much longer a frame may take than on the same screen with its effects off; each sits above today's share. */
const SCENES = [
  { name: "Overview, bottom to top", query: "route=%2F", max: 1.1 },
  { name: "List under the detection window", query: "route=%2Flist&playing=1", max: 1.2 },
  { name: "Title page, bottom to top", query: "route=%2Fmedia%2F178789", max: 1.1 },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

const children = [];
let stopping = false;
const stop = (code) => {
  stopping = true;
  for (const c of children) c.kill();
  process.exit(code);
};
const start = (name, command, args, env) => {
  const child = spawn(command, args, { cwd: ROOT, stdio: "ignore", env: { ...process.env, ...env } });
  children.push(child);
  const died = (why) => {
    if (stopping) return;
    console.error(`scroll-check: ${name} ${why}`);
    stop(1);
  };
  child.on("error", (e) => died(`could not start: ${e.message}`));
  child.on("exit", (code) => died(`exited early (${code})`));
};
// Registered before the first await that can throw, so no failure after a spawn leaves a server on its port.
process.on("exit", () => children.forEach((c) => c.kill()));
for (const event of ["uncaughtException", "unhandledRejection"]) {
  process.on(event, (e) => {
    console.error(`scroll-check: ${e instanceof Error ? e.message : String(e)}`);
    stop(1);
  });
}
process.on("SIGINT", () => stop(130));
process.on("SIGTERM", () => stop(143));

start("vite", process.execPath, [path.join(ROOT, "node_modules", "vite", "bin", "vite.js"), "--config", path.join(here, "screens", "vite.config.ts")]);
start("WebKitWebDriver", DRIVER, [`--port=${DRIVER_PORT}`], { WEBKIT_DISABLE_DMABUF_RENDERER: "1", GDK_BACKEND: "x11" });

async function waitFor(url) {
  for (let i = 0; i < 240; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await sleep(500);
  }
  throw new Error(`nothing answered at ${url}`);
}
await waitFor(BASE);
await waitFor(`http://127.0.0.1:${DRIVER_PORT}/status`);

async function driver(method, route, body) {
  // Bytes rather than a string, so fetch sends a Content-Length, which WebKitWebDriver requires.
  const payload = body ? new TextEncoder().encode(JSON.stringify(body)) : undefined;
  const answer = await fetch(`http://127.0.0.1:${DRIVER_PORT}${route}`, { method, headers: { "content-type": "application/json" }, body: payload });
  const { value } = await answer.json();
  if (value?.error) throw new Error(`${value.error}: ${value.message}`);
  return value;
}

const { sessionId } = await driver("POST", "/session", {
  capabilities: { alwaysMatch: { "webkitgtk:browserOptions": { binary: BROWSER, args: ["--automation"] } } },
});
const session = `/session/${sessionId}`;
await driver("POST", `${session}/timeouts`, { script: 60_000 });
await driver("POST", `${session}/window/rect`, { width: 1600, height: 1000 });

/** Runs in the page: scrolls its longest scroller to the top in 1.5 s and answers with the mean frame time. */
const SCROLL = `
const [plain, done] = arguments;
document.getElementById("no-effects")?.remove();
if (plain) {
  const s = document.createElement("style");
  s.id = "no-effects";
  s.textContent = "*,*::before,*::after{filter:none!important;backdrop-filter:none!important;box-shadow:none!important;mask:none!important}";
  document.head.append(s);
}
const reach = (e) => e.scrollHeight - e.clientHeight;
const box = [...document.querySelectorAll("main, main .overflow-y-auto")].sort((a, b) => reach(b) - reach(a))[0];
if (!box || reach(box) < 200) done(null);
else {
  box.scrollTop = box.scrollHeight;
  setTimeout(() => {
    const from = box.scrollTop, t0 = performance.now();
    let frames = 0;
    const step = () => {
      const now = performance.now(), k = Math.min(1, (now - t0) / 1500);
      frames += 1;
      box.scrollTop = from * (1 - k);
      if (k < 1) requestAnimationFrame(step);
      else done((now - t0) / (frames - 1));
    };
    requestAnimationFrame(step);
  }, 600);
}`;
const scroll = (plain) => driver("POST", `${session}/execute/async`, { script: SCROLL, args: [plain] });

let failed = 0;
for (const { name, query, max } of SCENES) {
  await driver("POST", `${session}/url`, { url: `${BASE}?theme=dark&lang=en&${query}` });
  // The first pass decodes images and mounts rows, so it is not counted; a cold dev server can take a minute to fill a page.
  let first = null;
  for (let i = 0; i < 20 && first === null; i++) {
    await sleep(i === 0 ? 6_000 : 3_000);
    first = await scroll(false);
  }
  if (first === null) throw new Error(`${name}: nothing to scroll`);
  const real = [];
  const plain = [];
  // Taken in turns, so a busy spell on the machine falls on both.
  for (let i = 0; i < ROUNDS; i++) {
    real.push(await scroll(false));
    plain.push(await scroll(true));
  }
  const [a, b] = [median(real), median(plain)];
  const bad = a > b * max;
  if (bad) failed += 1;
  console.log(`${bad ? "FAIL " : "  ok "} ${name}: ${a.toFixed(1)} ms a frame, ${b.toFixed(1)} ms without effects (${(a / b).toFixed(2)}, at most ${max})`);
}
await driver("DELETE", session).catch(() => {});
console.log(failed ? `scroll-check: ${failed} of ${SCENES.length} scenes stutter` : "scroll-check: no scene stutters");
stop(failed ? 1 : 0);
