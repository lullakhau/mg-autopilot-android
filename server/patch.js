// The subset of RFC 6902 the game sends. Mutates the tree in place.
const unescape = (s) => s.replace(/~1/g, '/').replace(/~0/g, '~');
const isIndex = (s) => /^\d+$/.test(s);
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);

export function applyPatch(root, path, value, op) {
  const segs = path.split('/').slice(1).map(unescape);
  if (segs[0] === 'data') segs.shift();
  if (segs.some((s) => UNSAFE.has(s))) return root;
  if (!segs.length) return value === undefined ? root : value;

  let node = root;
  for (let i = 0; i < segs.length - 1; i++) {
    const key = segs[i];
    if (node === null || typeof node !== 'object') return root;
    if (Array.isArray(node) && !isIndex(key)) return root;
    if (node[key] === undefined || node[key] === null) {
      if (op === 'remove') return root;
      node[key] = isIndex(segs[i + 1]) || segs[i + 1] === '-' ? [] : {};
    }
    node = node[key];
  }
  if (node === null || typeof node !== 'object') return root;

  const key = segs.at(-1);
  if (Array.isArray(node)) {
    if (key !== '-' && !isIndex(key)) return root;
    const at = key === '-' ? node.length : Number(key);
    if (op === 'remove') node.splice(at, 1);
    else if (value === undefined) return root;
    else if (at >= node.length) node.push(value);
    else if (op === 'add') node.splice(at, 0, value);
    else node[at] = value;
  } else if (op === 'remove') delete node[key];
  else if (value !== undefined) node[key] = value;
  return root;
}
