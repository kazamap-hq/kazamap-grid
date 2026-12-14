// Polyfills for what jsdom lacks (no-op in tests without a DOM)

// Used to find rows and cells by id (jsdom has no CSS)
if (typeof window !== 'undefined' && typeof globalThis.CSS?.escape !== 'function') {
  const escape = (value: string) => value.replace(/[^a-zA-Z0-9_ -￿-]/g, c => `\\${c}`).replace(/^(-?)(\d)/, '$1\\3$2 ');
  (globalThis as { CSS?: unknown }).CSS = { ...(globalThis.CSS as object | undefined), escape };
}
