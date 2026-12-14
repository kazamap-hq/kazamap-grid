// Rendering benchmarks. Opens the production build of the demo in headless Chrome (DevTools Protocol) and calls window.kzPerf (src/demo/perf.ts)
//
//   npm run build:demo && npx vite preview --mode demo --port 5233 --strictPort   (in another terminal)
//   node scripts/perf.mjs            # CPU unthrottled
//   node scripts/perf.mjs --cpu 4    # CPU at 1/4 speed
//
// Numbers are median / p95 / max (ms). script is from the action until rendering finishes, frame is the requestAnimationFrame interval (60Hz in headless)
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const BASE = arg('--url', 'http://localhost:5233');
const CPU = Number(arg('--cpu', 1));
const ONLY = arg('--only', '');
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9333;

const ALL = ['scroll', 'keys', 'hover', 'edit', 'resize'];
// before is an expression run in the page first (e.g. switching the demo)
const SCENARIOS = [
  { name: '10,000 rows × 30 columns', path: '/?perf&rows=10000&cols=30', ops: ALL },
  { name: '10,000 rows × 11 columns', path: '/?perf&rows=10000&cols=11', ops: ALL },
  { name: '1,000 rows × 30 columns', path: '/?perf&rows=1000&cols=30', ops: ['keys', 'edit'] },
  { name: '100,000 rows × 30 columns', path: '/?perf&rows=100000&cols=30', ops: ['keys', 'hover', 'edit'] },
  { name: 'entity 10,000 rows × 11 columns', path: '/?perf&rows=10000&cols=11&mode=entity', ops: ['scroll', 'keys', 'hover'] },
  { name: 'Shelters (20 rows, with map)', path: '/', ops: ['keys', 'hover', 'edit', 'resize'] },
  { name: 'Entity demo (300 rows)', path: '/', grid: 1, ops: ['scroll', 'keys', 'hover'] },
  {
    name: '1 million rows (dataSource)',
    path: '/',
    before: `(() => { const s = [...document.querySelectorAll('select')].find(e => [...e.options].some(o => o.value === 'remote')); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, 'remote'); s.dispatchEvent(new Event('change', { bubbles: true })); })()`,
    ops: ['scroll', 'keys', 'hover'],
  },
];

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const profile = mkdtempSync(join(tmpdir(), 'kz-perf-'));
const chrome = spawn(
  CHROME,
  ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--window-size=1280,900', '--no-first-run', '--disable-extensions', 'about:blank'],
  { stdio: 'ignore' },
);

const connect = async () => {
  for (let i = 0; i < 50; i++) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const page = targets.find(t => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      // Not started yet
    }
    await sleep(200);
  }
  throw new Error('Could not connect to Chrome');
};

const main = async () => {
  const ws = new WebSocket(await connect());
  await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }));
  let nextId = 0;
  const pending = new Map();
  ws.addEventListener('message', e => {
    const msg = JSON.parse(e.data);
    pending.get(msg.id)?.(msg);
    pending.delete(msg.id);
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, msg => (msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result)));
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async expression => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };

  await send('Page.enable');
  const fmt = s => `${s.median} / ${s.p95} / ${s.max}`;
  const rows = [];
  for (const scenario of SCENARIOS) {
    if (ONLY && !scenario.name.includes(ONLY)) continue;
    await send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await send('Page.navigate', { url: BASE + scenario.path });
    await sleep(1500);
    if (scenario.before) {
      await evaluate(scenario.before);
      await sleep(2000);
    }
    const grid = scenario.grid ?? 0;
    const cells = await evaluate(`document.querySelectorAll('.kz-grid-scroll-viewport')[${grid}].querySelectorAll('td.kz-grid-td').length`);
    await send('Emulation.setCPUThrottlingRate', { rate: CPU });
    for (const op of scenario.ops) {
      const r = await evaluate(`window.kzPerf.${op}({ grid: ${grid} })`);
      const { script, layout, frame, longTasks, ...rest } = r;
      rows.push({ scenario: scenario.name, cells, op, script: fmt(script), frame: fmt(frame), longTasks, note: JSON.stringify(rest) });
      await sleep(300);
    }
  }
  console.log(`CPU ×${CPU} (script and frame: median / p95 / max ms)`);
  for (const r of rows) console.log(`| ${r.scenario} | ${r.cells} | ${r.op} | ${r.script} | ${r.frame} | ${r.longTasks} | ${r.note} |`);
  ws.close();
};

main()
  .catch(e => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    chrome.kill();
    setTimeout(() => rmSync(profile, { recursive: true, force: true }), 500);
  });
