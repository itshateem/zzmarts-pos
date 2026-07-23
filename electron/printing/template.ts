/**
 * Receipt template renderer — the Retalix DSL, carried forward.
 *
 * Three rules from the legacy templates, unchanged:
 *   1. A line beginning ">" is a comment, stripped at print time.
 *   2. <TOKEN> is substituted.
 *   3. Everything else prints literally, spacing preserved.
 *
 * That third rule is why staff can switch a field on by deleting one ">".
 *
 * Two additions the card-payment templates never needed:
 *   <TOKEN:12>   pad or truncate to 12 columns, right-aligned (money)
 *   <TOKEN:-20>  same, left-aligned (names)
 *   <ITEMS> ... </ITEMS>   repeated once per line on the bill
 *
 * Pure: no printer, no database, no Electron. Fully testable.
 */

export type Tokens = Record<string, string | number | null | undefined>;
export interface LineTokens extends Record<string, string | number | null | undefined> {}

export interface RenderOptions {
  width: number;
  tokens: Tokens;
  items?: LineTokens[];
}

export interface RenderResult {
  lines: string[];
  /** Tokens the template asked for that nobody supplied. */
  unknown: string[];
}

const TOKEN = /<([A-Z_][A-Z0-9_]*)(?::(-?\d+))?>/g;
const ITEMS_OPEN = '<ITEMS>';
const ITEMS_CLOSE = '</ITEMS>';

function fit(value: string, width: number): string {
  const size = Math.abs(width);
  if (value.length > size) return value.slice(0, size);
  return width < 0 ? value.padEnd(size) : value.padStart(size);
}

function substitute(line: string, tokens: Tokens, unknown: Set<string>): string {
  return line.replace(TOKEN, (_match, name: string, width?: string) => {
    const raw = tokens[name];
    if (raw === undefined) {
      // Never print a raw <TOKEN> on a customer's receipt. Render empty,
      // record it, and let the caller log — a template typo must not become
      // a visible defect on paper.
      unknown.add(name);
      return width ? fit('', Number(width)) : '';
    }
    const text = raw === null ? '' : String(raw);
    return width ? fit(text, Number(width)) : text;
  });
}

/** Wraps on word boundaries so a long product name is never silently cut. */
function wrap(line: string, width: number): string[] {
  if (line.length <= width) return [line];

  const indent = (line.match(/^\s*/)?.[0] ?? '').slice(0, width - 1);
  const out: string[] = [];
  let current = '';

  for (const word of line.trim().split(/\s+/)) {
    const candidate = current === '' ? word : `${current} ${word}`;
    const prefix = out.length === 0 ? '' : indent;
    if ((prefix + candidate).length > width) {
      if (current !== '') out.push((out.length === 0 ? '' : indent) + current);
      current = word.length > width ? word.slice(0, width) : word;
    } else {
      current = candidate;
    }
  }
  if (current !== '') out.push((out.length === 0 ? '' : indent) + current);
  return out;
}

export function render(template: string, options: RenderOptions): RenderResult {
  const { width, tokens, items = [] } = options;
  const unknown = new Set<string>();
  const source = template.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];

  let index = 0;
  while (index < source.length) {
    const line = source[index];

    if (line.trimStart().startsWith('>')) {
      index++;
      continue; // comment, or a field deliberately switched off
    }

    if (line.trim() === ITEMS_OPEN) {
      const block: string[] = [];
      index++;
      while (index < source.length && source[index].trim() !== ITEMS_CLOSE) {
        if (!source[index].trimStart().startsWith('>')) block.push(source[index]);
        index++;
      }
      index++; // skip </ITEMS>

      for (const item of items) {
        for (const blockLine of block) {
          const merged = { ...tokens, ...item };
          out.push(...wrap(substitute(blockLine, merged, unknown), width));
        }
      }
      continue;
    }

    out.push(...wrap(substitute(line, tokens, unknown), width));
    index++;
  }

  // Trailing blank lines in the legacy templates are cut spacing; the printer
  // driver adds its own feed, so they are trimmed here and fed explicitly.
  while (out.length && out[out.length - 1].trim() === '') out.pop();

  return { lines: out, unknown: [...unknown] };
}

/** Last-resort receipt if a template is missing or unparseable. A sale must
 *  always be able to complete — a broken template is not a reason to refuse
 *  a customer at the counter. */
export function fallbackReceipt(options: RenderOptions): string[] {
  const t = options.tokens;
  const w = options.width;
  const lines = [
    String(t.COMPANY ?? 'ZZ MARTS'),
    `Bill ${t.BILL_NO ?? ''}  ${t.DATE ?? ''} ${t.TIME ?? ''}`,
    '-'.repeat(w),
  ];
  for (const item of options.items ?? []) {
    lines.push(String(item.NAME ?? ''));
    lines.push(fit(`${item.QTY} x ${item.PRICE}`, -(w - 12)) + fit(String(item.LINE_TOTAL ?? ''), 12));
  }
  lines.push('-'.repeat(w));
  lines.push(fit('TOTAL', -(w - 12)) + fit(String(t.TOTAL ?? ''), 12));
  return lines;
}
