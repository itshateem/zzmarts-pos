/**
 * Minimal dBASE/Visual FoxPro table reader.
 *
 * Retalix is a Visual FoxPro application, so its backups are .dbf tables
 * rather than spreadsheets. Only the field types those tables actually use
 * are supported — character, numeric, float, date, logical and memo.
 *
 * Written rather than imported. The format is stable and documented, this is
 * about 150 lines, and every third-party package added to this project so far
 * has cost a day of packaging trouble (see vite.config.ts).
 */

export type DbfValue = string | number | boolean | null;
export type DbfRecord = Record<string, DbfValue>;

export interface DbfField {
  name: string;
  type: string;
  length: number;
  decimals: number;
}

export interface DbfTable {
  fields: DbfField[];
  records: DbfRecord[];
  /** Records flagged deleted, excluded from `records`. */
  deleted: number;
}

const HEADER_SIZE = 32;
const FIELD_SIZE = 32;
const FIELD_TERMINATOR = 0x0d;

/** CP1252, which is what Retalix wrote — see the file's own code page marker. */
function decode(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) {
    if (b === 0) break;
    out += b < 0x80 ? String.fromCharCode(b) : CP1252[b - 0x80] ?? '?';
  }
  return out;
}

const CP1252 = [
  '\u20AC', '', '\u201A', '\u0192', '\u201E', '\u2026', '\u2020', '\u2021',
  '\u02C6', '\u2030', '\u0160', '\u2039', '\u0152', '', '\u017D', '',
  '', '\u2018', '\u2019', '\u201C', '\u201D', '\u2022', '\u2013', '\u2014',
  '\u02DC', '\u2122', '\u0161', '\u203A', '\u0153', '', '\u017E', '\u0178',
  ...Array.from({ length: 96 }, (_, i) => String.fromCharCode(0xa0 + i)),
];

export function readDbfHeader(buffer: Buffer): { fields: DbfField[]; headerLength: number; recordLength: number; recordCount: number } {
  if (buffer.length < HEADER_SIZE) throw new Error('Not a DBF file: too short.');

  const recordCount = buffer.readUInt32LE(4);
  const headerLength = buffer.readUInt16LE(8);
  const recordLength = buffer.readUInt16LE(10);

  if (headerLength < HEADER_SIZE || headerLength > buffer.length) {
    throw new Error('Not a DBF file: header length is out of range.');
  }

  const fields: DbfField[] = [];
  for (let offset = HEADER_SIZE; offset < headerLength - 1; offset += FIELD_SIZE) {
    if (buffer[offset] === FIELD_TERMINATOR) break;
    fields.push({
      name: decode(buffer.subarray(offset, offset + 11)).trim(),
      type: String.fromCharCode(buffer[offset + 11]),
      length: buffer[offset + 16],
      decimals: buffer[offset + 17],
    });
  }
  if (fields.length === 0) throw new Error('Not a DBF file: no field definitions.');

  return { fields, headerLength, recordLength, recordCount };
}

function parseField(raw: Buffer, field: DbfField): DbfValue {
  const text = decode(raw).trim();

  switch (field.type) {
    case 'C':
      return text;

    case 'N':
    case 'F': {
      if (text === '' || text === '.') return null;
      const n = Number(text);
      return Number.isFinite(n) ? n : null;
    }

    case 'D': {
      // YYYYMMDD, kept as an ISO date string rather than a Date so it
      // survives JSON and never picks up a timezone.
      if (text.length !== 8 || !/^\d{8}$/.test(text)) return null;
      return `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)}`;
    }

    case 'L':
      return /^[YyTt]$/.test(text) ? true : /^[NnFf]$/.test(text) ? false : null;

    case 'I':
      return raw.length >= 4 ? raw.readInt32LE(0) : null;

    case 'B':
      return raw.length >= 8 ? raw.readDoubleLE(0) : null;

    case 'M':
      // Memo contents live in a separate .fpt. The tables this importer reads
      // keep nothing essential there, so the block number is simply dropped.
      return null;

    default:
      return text === '' ? null : text;
  }
}

export function readDbf(buffer: Buffer): DbfTable {
  const { fields, headerLength, recordLength, recordCount } = readDbfHeader(buffer);

  const records: DbfRecord[] = [];
  let deleted = 0;

  for (let i = 0; i < recordCount; i++) {
    const start = headerLength + i * recordLength;
    if (start + recordLength > buffer.length) break; // truncated file; take what is there

    // 0x2A ('*') marks a record deleted but still present in the file.
    if (buffer[start] === 0x2a) {
      deleted++;
      continue;
    }

    const record: DbfRecord = {};
    let offset = start + 1;
    for (const field of fields) {
      record[field.name] = parseField(buffer.subarray(offset, offset + field.length), field);
      offset += field.length;
    }
    records.push(record);
  }

  return { fields, records, deleted };
}

/** Cheap check before trying to parse something that may not be a DBF at all. */
export function looksLikeDbf(buffer: Buffer): boolean {
  if (buffer.length < HEADER_SIZE) return false;
  const version = buffer[0];
  // dBASE III/IV, FoxPro and Visual FoxPro variants.
  return [0x02, 0x03, 0x04, 0x05, 0x30, 0x31, 0x32, 0x43, 0x63, 0x83, 0x8b, 0xcb, 0xf5, 0xfb].includes(version);
}
