import { readFileSync, writeFileSync, renameSync, mkdirSync } from './fs.js';

export async function readFile(file) { return readFileSync(file); }
export async function writeFile(file, content) { writeFileSync(file, content); }
export async function rename(from, to) { renameSync(from, to); }
export async function mkdir() { mkdirSync(); }

export default { readFile, writeFile, rename, mkdir };
