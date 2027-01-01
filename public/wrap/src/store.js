/* Everything stays in this browser until someone pays: words in one record, photos, videos and songs as files beside it. */
import { fresh } from "./samples.js";
let db; const open = () => db ||= new Promise((ok, no) => { const r = indexedDB.open("couple-wraps", 1); r.onupgradeneeded = () => { r.result.createObjectStore("project"); r.result.createObjectStore("files"); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const run = async (store, mode, fn) => { const d = await open(); return new Promise((ok, no) => { const t = d.transaction(store, mode), r = fn(t.objectStore(store)); t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error); }); };
export const save = p => run("project", "readwrite", s => s.put(p, "current")), putFile = (id, blob) => run("files", "readwrite", s => s.put(blob, id)), dropFile = id => run("files", "readwrite", s => s.delete(id)), getFile = id => run("files", "readonly", s => s.get(id));
/* the sample pictures are ordinary files on the site, so only someone's own photos are ever stored or uploaded */
const samples = { s1: [.43, .62, 1.25], s2: [.52, .5, 1], s3: [.52, .68, 1.2], s4: [.47, .5, 1.1], s5: [.5, .5, 1], s6: [.5, .6, 1], s7: [.5, .6, 1], s8: [.5, .5, 1], s9: [.5, .5, 1], s10: [.5, .4, 1] };
export const sampleUrl = id => `/wrap/stock/${id}.jpg`;
export function begin(kind, old) { const p = fresh(kind, old); p.photos = Object.fromEntries(Object.entries(samples).map(([k, [x, y, zoom]]) => [k, { x, y, zoom, alt: "Sample photo", sample: true }])); for (const k in p.songs) p.songs[k].src = "/wrap/" + p.songs[k].src.replace(/^\/wrap\//, ""); return p; }
export async function load(kind = "wrapped") {
  let project = await run("project", "readonly", s => s.get("current")); if (!project) { project = begin(kind); await save(project); }
  const [keys, blobs] = await Promise.all([run("files", "readonly", s => s.getAllKeys()), run("files", "readonly", s => s.getAll())]); return { project, urls: Object.fromEntries([...Object.keys(project.photos).filter(k => project.photos[k].sample).map(k => [k, sampleUrl(k)]), ...keys.map((k, i) => [k, URL.createObjectURL(blobs[i])])]) };
}
export async function reset(project) { await run("files", "readwrite", s => s.clear()); await save(project); }
