// Screenshots of the workflows in the n8n editor (CI, after test/integration/run.sh left n8n running).
// Creates the owner account of that throwaway instance, logs in and captures the canvas and the last execution.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = 'http://localhost:5678';
const OUT = process.env.SHOTS_DIR ?? 'shots';
const CHROME = process.env.CHROME_PATH ?? 'google-chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(OUT, { recursive: true });

const owner = { email: 'owner@example.com', firstName: 'Owner', lastName: 'CI', password: 'Screenshot-CI-2026' };
await fetch(`${BASE}/rest/owner/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(owner) }).then((r) => console.log('owner setup', r.status));

const profile = mkdtempSync(join(tmpdir(), 'n8n-shots-'));
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--hide-scrollbars', '--remote-debugging-port=9339', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
let list = [];
for (let i = 0; i < 80 && !list.length; i++) {
  try {
    list = await (await fetch('http://127.0.0.1:9339/json')).json();
  } catch {
    await sleep(250);
  }
}
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const waits = new Map();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(String(e.data));
  if (m.id && waits.has(m.id)) {
    waits.get(m.id)(m);
    waits.delete(m.id);
  }
});
const send = (method, params = {}) =>
  new Promise((r) => {
    const i = ++id;
    waits.set(i, r);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const ev = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
const go = async (path, wait = 6000) => {
  await send('Page.navigate', { url: BASE + path });
  await sleep(wait);
  // close onboarding / "what's new" dialogs if any
  await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true`);
  await sleep(800);
};
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(r.result.data, 'base64'));
  console.log(`  ${OUT}/${name}.png`);
};

try {
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 2, mobile: false });
  await go('/signin', 4000);
  const login = await ev(`fetch('/rest/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ emailOrLdapLoginId: ${JSON.stringify(owner.email)}, password: ${JSON.stringify(owner.password)} }) }).then((r) => r.status)`);
  console.log('login', login);

  await go('/workflow/mpRepliesMain001');
  await ev(`(document.querySelector('[data-test-id="zoom-to-fit"]') || {}).click?.(); true`);
  await sleep(1200);
  await shot('n8n-1-replies');

  const execs = await ev(`fetch('/rest/executions?filter=' + encodeURIComponent(JSON.stringify({ workflowId: 'mpRepliesMain001' })) + '&limit=5').then((r) => r.json()).catch(() => null)`);
  const results = execs?.data?.results ?? execs?.data ?? [];
  // The first run is the interesting one: everything is new, both branches fire. The second only shows dedupe.
  const first = Array.isArray(results) ? [...results].sort((a, b) => Number(a.id) - Number(b.id))[0] : null;
  console.log('executions', Array.isArray(results) ? results.length : typeof results, first?.id);
  if (first?.id) {
    await go(`/workflow/mpRepliesMain001/executions/${first.id}`, 7000);
    await shot('n8n-2-run');
  }

  // Approval: the webhook execution from the test (a button press that published the draft).
  const ax = await ev(`fetch('/rest/executions?filter=' + encodeURIComponent(JSON.stringify({ workflowId: 'mpRepliesApprove' })) + '&limit=5').then((r) => r.json()).catch(() => null)`);
  const aList = ax?.data?.results ?? ax?.data ?? [];
  const aFirst = Array.isArray(aList) ? [...aList].sort((a, b) => Number(a.id) - Number(b.id))[0] : null;
  await go(aFirst?.id ? `/workflow/mpRepliesApprove/executions/${aFirst.id}` : '/workflow/mpRepliesApprove', 7000);
  await shot('n8n-3-approval');
} finally {
  ws.close();
  chrome.kill();
  await sleep(400);
  rmSync(profile, { recursive: true, force: true });
}
