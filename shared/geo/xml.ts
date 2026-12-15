/**
 * A small, strict XML reader: enough for GPX (elements, attributes, text, CDATA, comments, processing instructions,
 * the five predefined entities and numeric character references). No DTDs, no external entities (so no XXE), no
 * network. Malformed input (mismatched or unclosed tags, bad attributes, text outside the root) throws XmlError.
 */
export class XmlError extends Error {
  constructor(message: string, readonly offset: number) {
    super(`${message} (at character ${offset})`);
    this.name = "XmlError";
  }
}

export interface XmlElement {
  /** Local name, without any namespace prefix ("gpx:trkpt" → "trkpt"). */
  name: string;
  attrs: Record<string, string>;
  children: XmlElement[];
  text: string;
}

const NAME = /[A-Za-z_:][-A-Za-z0-9_:.]*/y;
const ATTR = /\s+([A-Za-z_:][-A-Za-z0-9_:.]*)\s*=\s*("([^"<]*)"|'([^'<]*)')/y;

function decode(s: string, at: number): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);?/g, (m, e: string) => {
    if (!m.endsWith(";")) throw new XmlError(`Bad entity ${m}`, at);
    if (e === "amp") return "&";
    if (e === "lt") return "<";
    if (e === "gt") return ">";
    if (e === "quot") return '"';
    if (e === "apos") return "'";
    if (e[0] === "#") {
      const code = e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!(code > 0 && code <= 0x10ffff)) throw new XmlError(`Bad character reference ${m}`, at);
      return String.fromCodePoint(code);
    }
    throw new XmlError(`Unknown entity ${m}`, at);
  });
}

const local = (name: string) => name.slice(name.indexOf(":") + 1);

export function parseXml(src: string): XmlElement {
  let i = 0;
  const n = src.length;
  if (src.charCodeAt(0) === 0xfeff) i = 1;
  const stack: XmlElement[] = [];
  let root: XmlElement | null = null;
  const textParts: string[][] = [];
  while (i < n) {
    const lt = src.indexOf("<", i);
    const end = lt < 0 ? n : lt;
    if (end > i) {
      const raw = src.slice(i, end);
      if (stack.length) textParts[stack.length - 1]!.push(decode(raw, i));
      else if (raw.trim()) throw new XmlError("Text outside the root element", i);
      i = end;
      if (lt < 0) break;
    }
    if (src.startsWith("<!--", i)) {
      const e = src.indexOf("-->", i + 4);
      if (e < 0) throw new XmlError("Unclosed comment", i);
      i = e + 3;
    } else if (src.startsWith("<![CDATA[", i)) {
      const e = src.indexOf("]]>", i + 9);
      if (e < 0) throw new XmlError("Unclosed CDATA", i);
      if (!stack.length) throw new XmlError("CDATA outside the root element", i);
      textParts[stack.length - 1]!.push(src.slice(i + 9, e));
      i = e + 3;
    } else if (src.startsWith("<?", i)) {
      const e = src.indexOf("?>", i + 2);
      if (e < 0) throw new XmlError("Unclosed processing instruction", i);
      i = e + 2;
    } else if (src.startsWith("<!", i)) {
      throw new XmlError("DOCTYPE and other declarations are not accepted", i);
    } else if (src[i + 1] === "/") {
      NAME.lastIndex = i + 2;
      const m = NAME.exec(src);
      if (!m) throw new XmlError("Bad closing tag", i);
      const top = stack.pop();
      if (!top || top.name !== local(m[0])) throw new XmlError(`Closing </${m[0]}> does not match <${top?.name ?? "nothing"}>`, i);
      top.text = textParts.pop()!.join("");
      let j = NAME.lastIndex;
      while (j < n && /\s/.test(src[j]!)) j++;
      if (src[j] !== ">") throw new XmlError("Bad closing tag", i);
      i = j + 1;
    } else {
      NAME.lastIndex = i + 1;
      const m = NAME.exec(src);
      if (!m) throw new XmlError("Bad tag", i);
      const el: XmlElement = { name: local(m[0]), attrs: {}, children: [], text: "" };
      let j = NAME.lastIndex;
      for (;;) {
        ATTR.lastIndex = j;
        const a = ATTR.exec(src);
        if (!a) break;
        el.attrs[local(a[1]!)] = decode(a[3] ?? a[4] ?? "", j);
        j = ATTR.lastIndex;
      }
      while (j < n && /\s/.test(src[j]!)) j++;
      let selfClosing = false;
      if (src[j] === "/") {
        selfClosing = true;
        j++;
      }
      if (src[j] !== ">") throw new XmlError(`Bad tag <${m[0]}>`, i);
      i = j + 1;
      if (stack.length) stack[stack.length - 1]!.children.push(el);
      else if (root) throw new XmlError("More than one root element", i);
      else root = el;
      if (!selfClosing) {
        stack.push(el);
        textParts.push([]);
      }
    }
  }
  if (stack.length) throw new XmlError(`<${stack[stack.length - 1]!.name}> is never closed`, n);
  if (!root) throw new XmlError("No root element", 0);
  return root;
}

export const child = (el: XmlElement, name: string): XmlElement | undefined => el.children.find((c) => c.name === name);
export const childText = (el: XmlElement, name: string): string | undefined => {
  const c = child(el, name);
  return c ? c.text.trim() : undefined;
};
