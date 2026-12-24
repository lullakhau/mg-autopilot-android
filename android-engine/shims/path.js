export function join(...parts) {
  return parts
    .filter((p) => typeof p === 'string' && p.length > 0)
    .join('/')
    .replace(/\/+/g, '/');
}

export function dirname(p) {
  const s = String(p ?? '').replace(/\/+$/, '');
  const idx = s.lastIndexOf('/');
  return idx <= 0 ? '/' : s.slice(0, idx);
}

export default { join, dirname };
