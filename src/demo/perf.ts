// Rendering benchmarks (demo only, window.kzPerf). Use with the production build of the demo (`npm run build:demo`)
// script is the time from triggering the action until React has rendered and the effects have run. The grid reads layout
// in an effect on every render, so style and layout calculation are included (layout is the time of a second read right
// after; near 0 means it was already included)
// frame is the requestAnimationFrame interval, longTasks the number of tasks over 50ms

interface Stats {
  count: number;
  median: number;
  p95: number;
  max: number;
}

const statsOf = (values: number[]): Stats => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;
  const round = (v: number) => Math.round(v * 100) / 100;
  return { count: sorted.length, median: round(at(0.5)), p95: round(at(0.95)), max: round(sorted[sorted.length - 1] ?? 0) };
};

const nextFrame = () => new Promise<number>(resolve => requestAnimationFrame(resolve));
/** Yields one task (renders queued by the React scheduler run before it) */
const nextTask = () =>
  new Promise<void>(resolve => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => resolve();
    channel.port2.postMessage(null);
  });

const viewportOf = (grid: number) => {
  const el = document.querySelectorAll<HTMLElement>('.kz-grid-scroll-viewport')[grid];
  if (!el) throw new Error(`Grid ${grid} not found`);
  return el;
};
const dataRowsOf = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('tr.kz-grid-row[data-row-id]')];

/** Calls step once per frame and measures the time until rendering finishes. A step that returns false is not counted */
const run = async (el: HTMLElement, count: number, step: (i: number) => boolean | void | Promise<boolean | void>) => {
  const script: number[] = [];
  const layout: number[] = [];
  const frame: number[] = [];
  let longTasks = 0;
  const observer = new PerformanceObserver(list => {
    longTasks += list.getEntries().length;
  });
  observer.observe({ type: 'longtask' });
  let last = await nextFrame();
  for (let i = 0; i < count; i++) {
    const t0 = performance.now();
    const counted = await step(i);
    await nextTask();
    await nextTask();
    const t1 = performance.now();
    void el.offsetHeight;
    const t2 = performance.now();
    if (counted !== false) {
      script.push(t1 - t0);
      layout.push(t2 - t1);
    }
    const now = await nextFrame();
    frame.push(now - last);
    last = now;
  }
  await nextTask();
  observer.disconnect();
  return { script: statsOf(script), layout: statsOf(layout), frame: statsOf(frame), longTasks };
};

/** Scrolling. Measures the time inside the scroll event (TanStack Virtual renders with flushSync) */
const scroll = async ({ grid = 0, frames = 200, delta = 40 } = {}) => {
  const el = viewportOf(grid);
  const script: number[] = [];
  const layout: number[] = [];
  const frame: number[] = [];
  let longTasks = 0;
  const observer = new PerformanceObserver(list => {
    longTasks += list.getEntries().length;
  });
  observer.observe({ type: 'longtask' });
  let t0 = 0;
  const before = (e: Event) => {
    if (e.target === el) t0 = performance.now();
  };
  // Registered after the grid's listener, so it runs after rendering
  const after = () => {
    const t1 = performance.now();
    void el.offsetHeight;
    script.push(t1 - t0);
    layout.push(performance.now() - t1);
  };
  document.addEventListener('scroll', before, true);
  el.addEventListener('scroll', after);
  let last = await nextFrame();
  for (let i = 0; i < frames; i++) {
    el.scrollTop += delta;
    const now = await nextFrame();
    frame.push(now - last);
    last = now;
  }
  await nextFrame();
  document.removeEventListener('scroll', before, true);
  el.removeEventListener('scroll', after);
  observer.disconnect();
  return { script: statsOf(script), layout: statsOf(layout), frame: statsOf(frame), longTasks, scrollTop: el.scrollTop };
};

const keyEvent = (key: string) => new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true });

/** Holding a key down (once per frame) */
const keys = async ({ grid = 0, key = 'ArrowDown', count = 100 } = {}) => {
  const el = viewportOf(grid);
  el.focus({ preventScroll: true });
  // The first press only focuses a cell, so it is not counted
  el.dispatchEvent(keyEvent(key));
  await nextFrame();
  const result = await run(el, count, () => {
    el.dispatchEvent(keyEvent(key));
  });
  return { ...result, active: el.querySelector('.kz-grid-cell-active')?.closest('tr')?.getAttribute('data-row-id') };
};

/** Moves the mouse from row to row (React's onMouseEnter / onMouseLeave are derived from mouseout and mouseover) */
const hover = async ({ grid = 0, count = 100 } = {}) => {
  const el = viewportOf(grid);
  let from: HTMLElement | null = null;
  const result = await run(el, count, i => {
    const rows = dataRowsOf(el);
    const to = rows[(i * 3) % Math.min(rows.length, 15)];
    if (!to) return false;
    const cell = (tr: HTMLElement) => tr.querySelector('td') ?? tr;
    if (from?.isConnected) cell(from).dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: cell(to) }));
    cell(to).dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: from?.isConnected ? cell(from) : document.body }));
    from = to;
  });
  return { ...result, hovered: el.querySelectorAll('.kz-grid-row-hovered').length };
};

/** Committing a cell edit (opening the editor is not counted; measured from Enter until rendering finishes) */
const edit = async ({ grid = 0, count = 20, columnId = '' } = {}) => {
  const el = viewportOf(grid);
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  let done = 0;
  const result = await run(el, count * 2, async i => {
    const input = el.querySelector<HTMLInputElement>('input.kz-grid-cell-editor');
    if (!input) {
      const row = dataRowsOf(el)[Math.floor(i / 2) % 12];
      const td = columnId ? row?.querySelector<HTMLElement>(`td[data-column-id="${columnId}"]`) : row?.querySelectorAll<HTMLElement>('td')[2];
      // Move the focused cell there too (so committing does not scroll to a different focused cell)
      td?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      td?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      return false;
    }
    setValue.call(input, `x${i}`);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await nextTask();
    done++;
    input.dispatchEvent(keyEvent('Enter'));
  });
  return { ...result, done, dirty: el.querySelectorAll('.kz-grid-cell-dirty').length };
};

/** Dragging a column width (one mousemove per frame) */
const resize = async ({ grid = 0, frames = 60, column = 2 } = {}) => {
  const el = viewportOf(grid);
  const handle = el.querySelectorAll<HTMLElement>('.kz-grid-resize-handle')[column];
  if (!handle) throw new Error('Resize handle not found');
  const rect = handle.getBoundingClientRect();
  const y = rect.top + rect.height / 2;
  const width = () => handle.closest('th')!.getBoundingClientRect().width;
  const startWidth = width();
  handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: rect.left, clientY: y }));
  const result = await run(el, frames, i => {
    document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: rect.left + (i % 2 ? 1 : -1) * (10 + (i % 20)), clientY: y }));
  });
  document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: rect.left, clientY: y }));
  return { ...result, startWidth, endWidth: width() };
};

export const kzPerf = { scroll, keys, hover, edit, resize };

declare global {
  interface Window {
    kzPerf: typeof kzPerf;
  }
}
