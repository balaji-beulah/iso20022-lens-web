/**
 * Returns the chain of element names that contain the given text offset,
 * outermost first, e.g. ["Document", "FIToFICstmrCdtTrf", "CdtTrfTxInf", "Dbtr", "Nm"].
 * Comments, CDATA, processing instructions and DOCTYPE are skipped.
 * Namespace prefixes are dropped (ns:Foo -> Foo).
 */
export function getFieldPath(text: string, offset: number): string[] {
  const stack: string[] = [];
  const local = (name: string): string => name.split(':').pop() as string;
  const re =
    /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/\s*([A-Za-z_][\w.:-]*)\s*>|<([A-Za-z_][\w.:-]*)(?:[^>"']|"[^"]*"|'[^']*')*>/g;

  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const start = m.index;
    if (start >= offset) {
      break;
    }
    const end = start + m[0].length;

    if (m[1]) {
      // Closing tag. If the cursor is still inside it, the element is still "current".
      if (end <= offset) {
        const name = local(m[1]);
        const i = stack.lastIndexOf(name);
        if (i >= 0) {
          stack.length = i;
        }
      }
    } else if (m[2]) {
      const name = local(m[2]);
      if (m[0].endsWith('/>')) {
        // Self-closing: only counts when the cursor is inside the tag itself.
        if (end > offset) {
          return [...stack, name];
        }
      } else {
        stack.push(name);
      }
    }
  }
  return stack;
}
