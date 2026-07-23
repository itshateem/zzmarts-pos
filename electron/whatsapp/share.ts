/**
 * WhatsApp sharing.
 *
 * Two things this deliberately does NOT pretend to do:
 *   1. A wa.me link cannot attach a file. WhatsApp offers no such API. The
 *      PDF is saved and the person attaches it — the UI says so plainly
 *      rather than implying an automatic send.
 *   2. It does not send anything. It opens a prefilled chat; the person
 *      presses send.
 */

export interface PhoneResult {
  ok: boolean;
  /** Digits only, country code first, no plus — what wa.me expects. */
  e164: string;
  message: string;
}

/**
 * Normalises Pakistani numbers for wa.me.
 *
 * Staff enter numbers the way they are written locally — 0300-1234567 — and
 * a wa.me link built from that opens an empty chat with no explanation. The
 * leading zero is a national trunk prefix and must become the country code.
 */
export function normalisePhone(raw: string, defaultCountry = '92'): PhoneResult {
  const trimmed = (raw ?? '').trim();
  if (trimmed === '') return { ok: false, e164: '', message: 'No phone number recorded.' };

  let digits = trimmed.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (digits.startsWith('00')) digits = digits.slice(2);

  // Already international: 92 3001234567 or 92 21 1234567
  if (digits.startsWith(defaultCountry) && digits.length >= 11 && digits.length <= 13) {
    return { ok: true, e164: digits, message: '' };
  }

  // Local trunk form: 03001234567 -> 923001234567
  if (digits.startsWith('0') && digits.length >= 10 && digits.length <= 11) {
    return { ok: true, e164: defaultCountry + digits.slice(1), message: '' };
  }

  // Mobile without the trunk zero: 3001234567
  if (digits.length === 10 && digits.startsWith('3')) {
    return { ok: true, e164: defaultCountry + digits, message: '' };
  }

  return {
    ok: false,
    e164: '',
    message: `"${trimmed}" does not look like a phone number. Use 0300-1234567 or +92 300 1234567.`,
  };
}

export interface ShareLink {
  url: string;
  phone: PhoneResult;
}

export function buildWaLink(phone: string, message: string): ShareLink {
  const result = normalisePhone(phone);
  const text = encodeURIComponent(message);
  // With no usable number, open WhatsApp with the text ready and let the
  // person choose the contact, rather than failing outright.
  const url = result.ok ? `https://wa.me/${result.e164}?text=${text}` : `https://wa.me/?text=${text}`;
  return { url, phone: result };
}

export interface ShareContext {
  company: string;
  documentKind: 'receipt' | 'quotation';
  reference: string;
  total: string;
  customerName?: string;
  validUntil?: string;
}

/** Short, plain, and written the way a shopkeeper would type it. */
export function shareMessage(context: ShareContext): string {
  const greeting = context.customerName ? `Dear ${context.customerName},` : 'Hello,';
  if (context.documentKind === 'quotation') {
    return [
      greeting,
      `Quotation ${context.reference} from ${context.company}.`,
      `Total: PKR ${context.total}`,
      context.validUntil ? `Valid until ${context.validUntil}.` : '',
      'The PDF is attached. Please let us know if you would like to proceed.',
    ]
      .filter(Boolean)
      .join('\n');
  }
  return [
    greeting,
    `Here is your receipt ${context.reference} from ${context.company}.`,
    `Total: PKR ${context.total}`,
    'Thank you for your business.',
  ].join('\n');
}
