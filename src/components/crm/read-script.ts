import { tidyScript } from "@/lib/room/script";

// Reads the words out of a script file, in the browser: the file itself never leaves this computer.

export const SCRIPT_FILES = ".pdf,.docx,.txt,.md";
const MAX_BYTES = 20 * 1024 * 1024;

async function pdfText(data: ArrayBuffer): Promise<string> {
  const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as typeof import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
  const pdf = await pdfjs.getDocument({ data }).promise;
  try {
    let text = "";
    for (let n = 1; n <= pdf.numPages; n++) {
      const { items } = await (await pdf.getPage(n)).getTextContent();
      text += items.map((i) => ("str" in i ? i.str + (i.hasEOL ? "\n" : "") : "")).join("") + "\n";
    }
    return text;
  } finally {
    void pdf.destroy();
  }
}

/** One file out of a zip, which is what a .docx is. */
async function unzip(data: ArrayBuffer, name: string): Promise<string | null> {
  const v = new DataView(data);
  let end = data.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) return null;
  let at = v.getUint32(end + 16, true);
  for (let left = v.getUint16(end + 10, true); left > 0; left--) {
    const nameLength = v.getUint16(at + 28, true);
    if (new TextDecoder().decode(new Uint8Array(data, at + 46, nameLength)) === name) {
      const local = v.getUint32(at + 42, true);
      const from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const part = new Blob([new Uint8Array(data, from, v.getUint32(at + 20, true))]);
      return v.getUint16(at + 10, true) === 0 ? part.text() : new Response(part.stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
    }
    at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return null;
}

const ENTITY: Record<string, string> = { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };
export async function docxText(data: ArrayBuffer): Promise<string> {
  const xml = await unzip(data, "word/document.xml");
  if (xml === null) throw new Error("not a Word file");
  return xml
    .replace(/<w:(tab|br|cr)\b[^>]*\/>/g, (_, t) => (t === "tab" ? " " : "\n"))
    .replace(/<\/w:p>/g, "\n")
    .replace(/<w:(instrText|delText)\b[^>]*>[^<]*<\/w:\1>/g, "") // field codes and deleted text
    .replace(/<[^>]+>/g, "")
    .replace(/&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|quot|apos|amp));/gi, (_, hex, dec, name) => (name ? ENTITY[name.toLowerCase()] : String.fromCodePoint(parseInt(hex ?? dec, hex ? 16 : 10))));
}

export async function readScript(file: File): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const kind = file.name.toLowerCase().match(/\.(pdf|docx|txt|md)$/)?.[1];
  if (!kind) return { ok: false, error: "Use a PDF, Word (.docx) or text file. From Google Docs, choose File, Download, then PDF. Or paste the script instead." };
  if (file.size > MAX_BYTES) return { ok: false, error: "That file is over 20 MB. Paste the script instead." };
  try {
    const text = tidyScript(kind === "pdf" ? await pdfText(await file.arrayBuffer()) : kind === "docx" ? await docxText(await file.arrayBuffer()) : await file.text());
    return text ? { ok: true, text } : { ok: false, error: "There's no text in that file, it may be a scan or a picture. Paste the script instead." };
  } catch (e) {
    console.error("script not read", e);
    return { ok: false, error: "That file couldn't be read. Paste the script instead." };
  }
}
