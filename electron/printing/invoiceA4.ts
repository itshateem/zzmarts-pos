/**
 * A4 documents — invoices and quotations.
 *
 * Rendered as HTML and turned into a PDF by the renderer's printToPDF. One
 * template therefore serves the screen, the printer, and the file that gets
 * shared on WhatsApp, which is the main reason Electron earns its keep here.
 *
 * Full-colour logo, unlike the monochrome thermal receipt.
 */

export interface A4Line {
  code: string;
  name: string;
  qty: number;
  unitPrice: number;
  discount: number;
  lineTotal: number;
}

export interface A4Document {
  kind: 'invoice' | 'quotation';
  reference: string;
  date: string;
  validUntil?: string | null;
  company: { name: string; address1: string; address2: string; phone: string };
  bank?: { name: string; title: string; account: string } | null;
  customer: { name: string; phone: string; address?: string };
  lines: A4Line[];
  subtotal: number;
  discount: number;
  total: number;
  note?: string;
  logoDataUri?: string;
}

const pkr = (n: number) =>
  n.toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const esc = (value: string): string =>
  value.replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  );

export function renderA4(doc: A4Document): string {
  const title = doc.kind === 'quotation' ? 'QUOTATION' : 'INVOICE';

  const rows = doc.lines
    .map(
      (l, i) => `<tr>
        <td class="n">${i + 1}</td>
        <td class="mono">${esc(l.code)}</td>
        <td>${esc(l.name)}</td>
        <td class="n">${l.qty}</td>
        <td class="n">${pkr(l.unitPrice)}</td>
        <td class="n">${l.discount ? pkr(l.discount) : '—'}</td>
        <td class="n b">${pkr(l.lineTotal)}</td>
      </tr>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>${title} ${esc(doc.reference)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { font: 12px/1.5 "Segoe UI", system-ui, Arial, sans-serif; color: #0a0a0a; margin: 0; }
  header { display: flex; justify-content: space-between; align-items: flex-start;
           border-bottom: 3px solid #ffc400; padding-bottom: 12px; }
  .logo { height: 56px }
  .company { font-size: 18px; font-weight: 700; letter-spacing: -0.02em; }
  .muted { color: #5a5a5a; }
  h1 { margin: 0; font-size: 26px; letter-spacing: 0.08em; }
  .meta { text-align: right; }
  .parties { display: flex; gap: 32px; margin: 20px 0; }
  .parties h2 { font-size: 10px; text-transform: uppercase; letter-spacing: 0.1em;
                color: #5a5a5a; margin: 0 0 4px; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th { background: #0a0a0a; color: #fff; font-size: 10px; text-transform: uppercase;
       letter-spacing: 0.08em; padding: 7px 8px; text-align: left; }
  td { padding: 7px 8px; border-bottom: 1px solid #e4e4e2; vertical-align: top; }
  .n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .b { font-weight: 600; }
  .mono { font-family: Consolas, monospace; white-space: nowrap; }
  tfoot td { border: none; padding: 4px 8px; }
  tfoot .total td { border-top: 2px solid #0a0a0a; font-size: 16px; font-weight: 700; padding-top: 8px; }
  .yellow { background: #ffc400; }
  footer { margin-top: 28px; display: flex; justify-content: space-between; gap: 32px;
           font-size: 11px; }
  .sign { margin-top: 44px; border-top: 1px solid #0a0a0a; width: 190px;
          padding-top: 4px; color: #5a5a5a; }
</style></head><body>
<header>
  <div>
    ${doc.logoDataUri ? `<img class="logo" src="${doc.logoDataUri}" alt="">` : ''}
    <div class="company">${esc(doc.company.name)}</div>
    <div class="muted">${esc(doc.company.address1)}</div>
    <div class="muted">${esc(doc.company.address2)}</div>
    <div class="muted">${esc(doc.company.phone)}</div>
  </div>
  <div class="meta">
    <h1>${title}</h1>
    <div class="mono b">${esc(doc.reference)}</div>
    <div class="muted">${esc(doc.date)}</div>
    ${doc.validUntil ? `<div class="muted">Valid until ${esc(doc.validUntil)}</div>` : ''}
  </div>
</header>

<div class="parties">
  <div>
    <h2>${doc.kind === 'quotation' ? 'Quotation for' : 'Billed to'}</h2>
    <div class="b">${esc(doc.customer.name || 'Walk-in customer')}</div>
    <div class="muted">${esc(doc.customer.phone)}</div>
    ${doc.customer.address ? `<div class="muted">${esc(doc.customer.address)}</div>` : ''}
  </div>
</div>

<table>
  <thead><tr>
    <th>#</th><th>Code</th><th>Description</th>
    <th class="n">Qty</th><th class="n">Price</th><th class="n">Discount</th><th class="n">Amount</th>
  </tr></thead>
  <tbody>${rows}</tbody>
  <tfoot>
    <tr><td colspan="5"></td><td class="n">Subtotal</td><td class="n">${pkr(doc.subtotal)}</td></tr>
    ${doc.discount ? `<tr><td colspan="5"></td><td class="n">Discount</td><td class="n">-${pkr(doc.discount)}</td></tr>` : ''}
    <tr class="total"><td colspan="5"></td><td class="n">TOTAL PKR</td><td class="n yellow">${pkr(doc.total)}</td></tr>
  </tfoot>
</table>

<footer>
  <div>
    ${doc.bank ? `<h2 style="font-size:10px;text-transform:uppercase;letter-spacing:.1em;color:#5a5a5a;margin:0 0 4px">Bank transfer</h2>
      <div>${esc(doc.bank.name)}</div>
      <div>${esc(doc.bank.title)}</div>
      <div class="mono">${esc(doc.bank.account)}</div>` : ''}
    ${doc.note ? `<p class="muted">${esc(doc.note)}</p>` : ''}
  </div>
  <div><div class="sign">Authorised signature</div></div>
</footer>
</body></html>`;
}
