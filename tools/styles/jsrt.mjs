// Lets the JavaScript steps run under Node or under jsc, the JavaScriptCore shell built into macOS, which needs nothing
// installed: /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m <script> -- <args>
const node = typeof process === 'object' && !!process.versions?.node;
const fs = node ? await import('node:fs') : null;
export const args = node ? process.argv.slice(2) : [...globalThis.arguments];
export const read = path => node ? fs.readFileSync(path, 'utf8') : readFile(path);
// data: a string, or a typed array that covers its whole buffer.
export const write = (path, data) => node
  ? fs.writeFileSync(path, typeof data === 'string' ? data : new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
  : writeFile(path, typeof data === 'string' ? data : data.buffer);
export const log = text => node ? console.log(text) : print(text);
// The folder the intermediate files go in: the second argument, or data/ beside these scripts.
export const dataDir = (given) => (given || new URL('./data/', import.meta.url).pathname).replace(/\/?$/, '/');
