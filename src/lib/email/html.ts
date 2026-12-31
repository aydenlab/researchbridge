const LINK = /https?:\/\/[^\s<>"]+/g;

function escape(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function line(value: string): string {
  let html = "";
  let from = 0;
  for (const match of value.matchAll(LINK)) {
    // A full stop or bracket after an address belongs to the sentence.
    const url = match[0].replace(/[.,;:!?)]+$/, "");
    html += escape(value.slice(from, match.index));
    html += `<a href="${escape(url)}" style="color:#1d4436;text-decoration:underline;word-break:break-word">${escape(url)}</a>`;
    from = match.index + url.length;
  }
  return html + escape(value.slice(from));
}

/**
 * The same words as the plain text version, laid out as a simple letter. Some
 * of the text is written by users, so all of it is escaped. Styles are inline
 * and basic because Outlook ignores most others.
 */
export function emailHtml(text: string, footer?: { label: string; url: string }): string {
  const paragraphs = text
    .trim()
    .split(/\n{2,}/)
    .map((block) => `<p style="margin:0 0 16px">${block.split("\n").map((row) => line(row.trim())).join("<br>")}</p>`);
  return [
    '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>',
    '<body style="margin:0;padding:0;background:#ffffff">',
    '<div style="max-width:560px;padding:24px 20px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.6;color:#14201a">',
    '<p style="margin:0 0 20px;font-family:Georgia,serif;font-size:21px;color:#1d4436">ResearchBridge</p>',
    ...paragraphs,
    ...(footer
      ? [
          `<p style="margin:24px 0 0;font-size:13px"><a href="${escape(footer.url)}" style="color:#6d726c">${escape(footer.label)}</a></p>`,
        ]
      : []),
    "</div></body></html>",
  ].join("\n");
}
