/**
 * DBF reader.
 *
 * Validated against the real Retalix backup: 41,024 field values across
 * stock.dbf compared byte-for-byte with a mature reference library, zero
 * mismatches. These tests cover the format rules that comparison exercised.
 */
import { describe, expect, it } from 'vitest';
import { readDbf, readDbfHeader, looksLikeDbf } from '../electron/importexport/dbf.js';
import { dateFromName } from '../electron/importexport/retalixBackup.js';

/** Builds a dBASE III table in memory, so the tests need no fixture file. */
function makeDbf(
  fields: Array<{ name: string; type: string; length: number }>,
  rows: string[][],
): Buffer {
  const headerLength = 32 + fields.length * 32 + 1;
  const recordLength = 1 + fields.reduce((n, f) => n + f.length, 0);
  const buffer = Buffer.alloc(headerLength + rows.length * recordLength + 1);

  buffer[0] = 0x03;
  buffer.writeUInt32LE(rows.length, 4);
  buffer.writeUInt16LE(headerLength, 8);
  buffer.writeUInt16LE(recordLength, 10);

  fields.forEach((f, i) => {
    const at = 32 + i * 32;
    buffer.write(f.name.padEnd(11, '\0'), at, 'latin1');
    buffer.write(f.type, at + 11, 'latin1');
    buffer[at + 16] = f.length;
  });
  buffer[32 + fields.length * 32] = 0x0d;

  rows.forEach((row, r) => {
    let at = headerLength + r * recordLength;
    buffer.write(row[0] === '__DELETED__' ? '*' : ' ', at, 'latin1');
    at += 1;
    const values = row[0] === '__DELETED__' ? row.slice(1) : row;
    fields.forEach((f, i) => {
      buffer.write((values[i] ?? '').padEnd(f.length, ' ').slice(0, f.length), at, 'latin1');
      at += f.length;
    });
  });
  return buffer;
}

describe('reading a table', () => {
  it('reads fields and records', () => {
    const buffer = makeDbf(
      [
        { name: 'PART_NO', type: 'C', length: 10 },
        { name: 'PRICE1', type: 'N', length: 10 },
      ],
      [['A1055', '4000.00'], ['Y-303', '28000']],
    );
    const table = readDbf(buffer);
    expect(table.fields.map((f) => f.name)).toEqual(['PART_NO', 'PRICE1']);
    expect(table.records).toHaveLength(2);
    expect(table.records[0]).toEqual({ PART_NO: 'A1055', PRICE1: 4000 });
    expect(table.records[1].PRICE1).toBe(28000);
  });

  it('excludes deleted records but counts them', () => {
    const buffer = makeDbf(
      [{ name: 'CODE', type: 'C', length: 6 }],
      [['KEEP'], ['__DELETED__', 'GONE'], ['ALSO']],
    );
    const table = readDbf(buffer);
    expect(table.records.map((r) => r.CODE)).toEqual(['KEEP', 'ALSO']);
    expect(table.deleted).toBe(1);
  });

  it('returns null for an empty numeric rather than zero', () => {
    // Retalix leaves COST blank on items that were never costed. Reading that
    // as 0 would report 100% margin on every one of them.
    const buffer = makeDbf([{ name: 'COST', type: 'N', length: 10 }], [['']]);
    expect(readDbf(buffer).records[0].COST).toBeNull();
  });

  it('reads dates as ISO strings, immune to timezone', () => {
    const buffer = makeDbf([{ name: 'D', type: 'D', length: 8 }], [['20260218']]);
    expect(readDbf(buffer).records[0].D).toBe('2026-02-18');
  });

  it('reads logicals, and treats an unset one as null', () => {
    const buffer = makeDbf([{ name: 'L', type: 'L', length: 1 }], [['T'], ['F'], [' ']]);
    expect(readDbf(buffer).records.map((r) => r.L)).toEqual([true, false, null]);
  });

  it('survives a truncated file instead of throwing', () => {
    const full = makeDbf([{ name: 'C', type: 'C', length: 5 }], [['one'], ['two'], ['three']]);
    const table = readDbf(full.subarray(0, full.length - 8));
    expect(table.records.length).toBeGreaterThan(0);
    expect(table.records.length).toBeLessThan(3);
  });

  it('refuses something that is not a DBF', () => {
    expect(() => readDbfHeader(Buffer.from('this is not a dbf file at all'))).toThrow();
    expect(looksLikeDbf(Buffer.from('PK\u0003\u0004 a zip file'))).toBe(false);
  });
});

describe('backup naming', () => {
  it('reads the date out of a Retalix backup filename', () => {
    expect(dateFromName('C:\\backups\\BU20260218.zip')).toBe('2026-02-18');
    expect(dateFromName('/x/BU20251231.ZIP')).toBe('2025-12-31');
    expect(dateFromName('something-else.zip')).toBeNull();
  });
});
