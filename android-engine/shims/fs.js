function enoent(file) {
  const err = new Error(`ENOENT: no such file ${file}`);
  err.code = 'ENOENT';
  return err;
}

export function mkdirSync() {}

export function readFileSync(file) {
  const bridge = globalThis.AndroidEngine;
  if (!bridge) throw enoent(file);
  const raw = bridge.readFile(String(file));
  if (raw === null || raw === undefined) throw enoent(file);
  return String(raw);
}

export function writeFileSync(file, content) {
  globalThis.AndroidEngine?.writeFile(String(file), String(content));
}

export function renameSync(from, to) {
  globalThis.AndroidEngine?.renameFile(String(from), String(to));
}

export default { mkdirSync, readFileSync, writeFileSync, renameSync };
