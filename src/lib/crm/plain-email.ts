// The CRM's emails as a person would write them: plain paragraphs on the mail app's own background, with no
// card, logo, heading or buttons. One list of blocks makes both the HTML and the text version. Pure.

export type PlainBlock =
  | { p: string }
  | { list: string[]; ordered?: boolean }
  /** A line that's just a link */
  | { link: string; url: string };

/** The small grey line at the end: plain text and links */
export type PlainFooter = (string | { link: string; url: string })[];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// Escapes what staff typed, makes web addresses clickable (not a full stop after one), and keeps line breaks
const rich = (s: string) =>
  s
    .split(/(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)])/g)
    .map((part, i) => (i % 2 ? `<a href="${esc(part)}">${esc(part)}</a>` : esc(part)))
    .join("")
    .replace(/\r?\n/g, "<br />");
const anchor = (l: { link: string; url: string }, style = "") => `<a href="${esc(l.url)}"${style ? ` style="${style}"` : ""}>${esc(l.link)}</a>`;

/** "Hi Sam, following up…" as a letter opens: the greeting on its own line, then "Following up…". */
export function openWith(first: string, lead: string): PlainBlock[] {
  const hi = `Hi ${first},`;
  if (!lead.startsWith(hi)) return [{ p: lead }];
  const rest = lead.slice(hi.length).trim();
  return [{ p: hi }, ...(rest ? [{ p: rest[0].toUpperCase() + rest.slice(1) }] : [])];
}

export function plainEmail(input: { subject: string; blocks: PlainBlock[]; footer?: PlainFooter }) {
  const gap = "margin:0 0 16px;";
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(input.subject)}</title>
</head>
<body>
<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;">
${input.blocks
  .map((b) => {
    if ("p" in b) return `<p style="${gap}">${rich(b.p)}</p>`;
    if ("link" in b) return `<p style="${gap}">${anchor(b)}</p>`;
    const tag = b.ordered ? "ol" : "ul";
    return `<${tag} style="${gap}padding-left:24px;">${b.list.map((i) => `<li>${rich(i)}</li>`).join("")}</${tag}>`;
  })
  .join("\n")}
${input.footer?.length ? `<p style="margin:24px 0 0;font-size:12px;color:#888888;">${input.footer.map((f) => (typeof f === "string" ? rich(f) : anchor(f, "color:#888888;"))).join("")}</p>` : ""}
</div>
</body>
</html>`;

  const text = [
    ...input.blocks.map((b) => ("p" in b ? b.p : "link" in b ? `${b.link}: ${b.url}` : b.list.map((i, n) => `${b.ordered ? `${n + 1}.` : "-"} ${i}`).join("\n"))),
    ...(input.footer?.length ? [`--\n${input.footer.map((f) => (typeof f === "string" ? f : `${f.link}: ${f.url}`)).join("")}`] : []),
  ].join("\n\n");

  return { subject: input.subject, html, text };
}
