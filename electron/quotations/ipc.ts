/** Discounts, quotations and sharing IPC. */
import { BrowserWindow, dialog, shell, app } from 'electron';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defineHandler } from '../ipc/registry.js';
import { AppError } from '../core/result.js';
import { getDatabase } from '../core/db.js';
import { ulid, nowIso } from '../core/ids.js';
import * as quotes from './quotations.js';
import { checkConversion, convertToSale, type ConversionCheck } from './convert.js';
import { validateScheme, type Kind, type Scope, type Scheme } from '../discounts/schemes.js';
import { renderA4, type A4Document } from '../printing/invoiceA4.js';
import { buildWaLink, shareMessage, normalisePhone } from '../whatsapp/share.js';
import type { AppConfig } from '../core/config.js';

function settings(): { name: string; address1: string; address2: string; phone: string } {
  const rows = getDatabase().prepare('SELECT key, value FROM app_settings').all() as Array<{ key: string; value: string }>;
  const get = (k: string, d: string) => rows.find((r) => r.key === k)?.value ?? d;
  return {
    name: get('company.name', 'ZZ MARTS'),
    address1: get('company.address1', ''),
    address2: get('company.address2', ''),
    phone: get('company.phone', ''),
  };
}

function quoteToA4(quote: quotes.QuoteView, company: ReturnType<typeof settings>): A4Document {
  return {
    kind: 'quotation',
    reference: quote.quoteNo,
    date: quote.createdAt.slice(0, 10),
    validUntil: quote.validUntil,
    company,
    customer: { name: quote.customerName, phone: quote.customerPhone },
    lines: quote.lines.map((l) => ({
      code: l.code, name: l.name, qty: l.qty,
      unitPrice: l.unitPrice, discount: l.discount, lineTotal: l.lineTotal,
    })),
    subtotal: quote.subtotal,
    discount: quote.discountTotal,
    total: quote.total,
    note: quote.note,
  };
}

/**
 * Renders HTML to PDF in an offscreen window. Kept separate from the visible
 * window so a print never disturbs whatever the cashier is doing.
 */
async function htmlToPdf(html: string, target: string): Promise<void> {
  const win = new BrowserWindow({
    show: false,
    webPreferences: { offscreen: true, javascript: false, sandbox: true },
  });
  try {
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    const pdf = await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true });
    await writeFile(target, pdf);
  } finally {
    win.destroy();
  }
}

export function registerQuotationHandlers(config: AppConfig): void {
  const branch = config.branchId;

  defineHandler<void, Scheme[]>('discounts:list', {
    access: 'session',
    handle: () =>
      (getDatabase()
        .prepare('SELECT uid, name, kind, scope, value, starts_on, ends_on, active FROM discount_schemes ORDER BY name')
        .all() as Array<Record<string, string | number | null>>).map((r) => ({
        uid: String(r.uid), name: String(r.name),
        kind: r.kind as Kind, scope: r.scope as Scope, value: Number(r.value),
        startsOn: r.starts_on === null ? null : String(r.starts_on),
        endsOn: r.ends_on === null ? null : String(r.ends_on),
        active: r.active === 1,
      })),
  });

  defineHandler<
    { name: string; kind: Kind; scope: Scope; value: number; startsOn?: string | null; endsOn?: string | null },
    { uid: string }
  >('discounts:save', {
    access: 'admin',
    parse: (raw) => {
      const r = (raw ?? {}) as Record<string, unknown>;
      const input = {
        name: typeof r.name === 'string' ? r.name : '',
        kind: (r.kind === 'flat' ? 'flat' : 'percent') as Kind,
        scope: (r.scope === 'bill' ? 'bill' : 'item') as Scope,
        value: Number(r.value),
        startsOn: typeof r.startsOn === 'string' && r.startsOn ? r.startsOn : null,
        endsOn: typeof r.endsOn === 'string' && r.endsOn ? r.endsOn : null,
      };
      const problems = validateScheme(input);
      if (problems.length) throw new AppError('INVALID_INPUT', problems[0].message);
      return input;
    },
    handle: (input, ctx) => {
      const uid = ulid();
      const now = nowIso();
      getDatabase()
        .prepare(
          `INSERT INTO discount_schemes (uid, name, kind, scope, value, starts_on, ends_on, created_at, updated_at, updated_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(name) DO UPDATE SET kind = excluded.kind, scope = excluded.scope,
             value = excluded.value, starts_on = excluded.starts_on, ends_on = excluded.ends_on,
             updated_at = excluded.updated_at, updated_by = excluded.updated_by, rev = rev + 1`,
        )
        .run(uid, input.name.trim(), input.kind, input.scope, input.value,
             input.startsOn, input.endsOn, now, now, ctx.session!.userUid);
      return { uid };
    },
  });

  defineHandler<quotes.QuoteInput, quotes.QuoteView>('quotes:create', {
    access: 'session',
    parse: (raw) => {
      const r = (raw ?? {}) as Record<string, unknown>;
      const lines = Array.isArray(r.lines) ? r.lines : [];
      if (lines.length === 0) throw new AppError('INVALID_INPUT', 'Add at least one item.');
      return {
        customerName: typeof r.customerName === 'string' ? r.customerName : '',
        customerPhone: typeof r.customerPhone === 'string' ? r.customerPhone : '',
        partyUid: typeof r.partyUid === 'string' ? r.partyUid : undefined,
        validUntil: typeof r.validUntil === 'string' && r.validUntil ? r.validUntil : undefined,
        note: typeof r.note === 'string' ? r.note : '',
        lines: lines.map((l) => {
          const line = (l ?? {}) as Record<string, unknown>;
          const qty = Number(line.qty);
          if (!Number.isFinite(qty) || qty <= 0) {
            throw new AppError('INVALID_INPUT', 'Every line needs a quantity above zero.');
          }
          const isCustom = typeof line.productUid !== 'string' || line.productUid === '';
          if (isCustom && typeof line.customName !== 'string') {
            throw new AppError('INVALID_INPUT', 'Every line needs an item or a description.');
          }
          const price = line.unitPrice === '' || line.unitPrice === undefined ? null : Number(line.unitPrice);
          if (price !== null && (!Number.isFinite(price) || price < 0)) {
            throw new AppError('INVALID_INPUT', 'Enter a valid price, or leave it blank to use the catalogue price.');
          }
          return {
            productUid: isCustom ? null : (line.productUid as string),
            qty,
            tier: (line.tier === 'wholesale' ? 'wholesale' : 'retail') as 'retail' | 'wholesale',
            discount: Number(line.discount) || 0,
            unitPrice: price,
            customCode: typeof line.customCode === 'string' ? line.customCode : '',
            customName: typeof line.customName === 'string' ? line.customName : '',
          };
        }),
      };
    },
    handle: (input, ctx) => quotes.createQuote(getDatabase(), input, ctx.session!, branch),
  });

  defineHandler<{ status?: quotes.Status }, quotes.QuoteView[]>('quotes:list', {
    access: 'session',
    parse: (raw) => ({ status: (raw as Record<string, unknown>)?.status as quotes.Status | undefined }),
    handle: (input) => quotes.listQuotes(getDatabase(), branch, input.status),
  });

  defineHandler<{ id: string }, ConversionCheck>('quotes:check', {
    access: 'session',
    parse: (raw) => {
      const id = (raw as Record<string, unknown>)?.id;
      if (typeof id !== 'string') throw new AppError('INVALID_INPUT', 'Which quotation?');
      return { id };
    },
    handle: (input, ctx) => checkConversion(getDatabase(), input.id, ctx.session!.role === 'admin'),
  });

  defineHandler<{ id: string; paymentMethod: 'cash' | 'bank' | 'account' }, unknown>('quotes:convert', {
    access: 'session',
    parse: (raw) => {
      const r = (raw ?? {}) as Record<string, unknown>;
      if (typeof r.id !== 'string') throw new AppError('INVALID_INPUT', 'Which quotation?');
      const method = r.paymentMethod;
      if (method !== 'cash' && method !== 'bank' && method !== 'account') {
        throw new AppError('INVALID_INPUT', 'Choose how the customer is paying.');
      }
      return { id: r.id, paymentMethod: method };
    },
    handle: (input, ctx) => convertToSale(getDatabase(), input.id, input.paymentMethod, ctx.session!, branch),
  });

  defineHandler<{ id: string; status: quotes.Status }, { ok: true }>('quotes:setStatus', {
    access: 'session',
    parse: (raw) => {
      const r = (raw ?? {}) as Record<string, unknown>;
      if (typeof r.id !== 'string' || typeof r.status !== 'string') {
        throw new AppError('INVALID_INPUT', 'Which quotation, and what status?');
      }
      return { id: r.id, status: r.status as quotes.Status };
    },
    handle: (input, ctx) => {
      quotes.setStatus(getDatabase(), input.id, input.status, ctx.session!);
      return { ok: true } as const;
    },
  });

  defineHandler<{ id: string; share?: boolean }, { pdf: string; waUrl?: string; phoneNote?: string }>(
    'quotes:pdf',
    {
      access: 'session',
      parse: (raw) => {
        const r = (raw ?? {}) as Record<string, unknown>;
        if (typeof r.id !== 'string') throw new AppError('INVALID_INPUT', 'Which quotation?');
        return { id: r.id, share: r.share === true };
      },
      handle: async (input) => {
        const db = getDatabase();
        const quote = quotes.getQuote(db, input.id);
        const company = settings();

        // Saved into a predictable folder so the person can find it in the
        // WhatsApp attachment picker without hunting.
        const target = join(app.getPath('documents'), 'ZZMarts', `${quote.quoteNo}.pdf`);
        await htmlToPdf(renderA4(quoteToA4(quote, company)), target);

        if (!input.share) return { pdf: target };

        const link = buildWaLink(
          quote.customerPhone,
          shareMessage({
            company: company.name,
            documentKind: 'quotation',
            reference: quote.quoteNo,
            total: quote.total.toLocaleString('en-PK', { minimumFractionDigits: 2 }),
            customerName: quote.customerName,
            validUntil: quote.validUntil ?? undefined,
          }),
        );
        await shell.openExternal(link.url);

        return {
          pdf: target,
          waUrl: link.url,
          // Honest about the limitation: wa.me cannot attach a file.
          phoneNote: link.phone.ok
            ? `PDF saved to ${target}. Attach it in the WhatsApp window that just opened.`
            : `${link.phone.message} WhatsApp opened with the message ready — pick the contact and attach ${target}.`,
        };
      },
    },
  );

  defineHandler<{ phone: string }, ReturnType<typeof normalisePhone>>('whatsapp:checkPhone', {
    access: 'session',
    parse: (raw) => ({ phone: String((raw as Record<string, unknown>)?.phone ?? '') }),
    handle: (input) => normalisePhone(input.phone),
  });

  defineHandler<{ id: string }, { saved: string } | null>('quotes:savePdfAs', {
    access: 'session',
    parse: (raw) => {
      const id = (raw as Record<string, unknown>)?.id;
      if (typeof id !== 'string') throw new AppError('INVALID_INPUT', 'Which quotation?');
      return { id };
    },
    handle: async (input) => {
      const db = getDatabase();
      const quote = quotes.getQuote(db, input.id);
      const picked = await dialog.showSaveDialog({
        title: 'Save quotation',
        defaultPath: `${quote.quoteNo}.pdf`,
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
      });
      if (picked.canceled || !picked.filePath) return null;
      await htmlToPdf(renderA4(quoteToA4(quote, settings())), picked.filePath);
      return { saved: picked.filePath };
    },
  });
}
