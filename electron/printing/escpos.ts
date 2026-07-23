/**
 * ESC/POS byte builder for 80mm thermal printers.
 *
 * Raw bytes rather than HTML printing, deliberately. A Chromium print job
 * costs 2-5 seconds; bytes to the spooler are effectively instant, and the
 * acceptance target is a complete cash sale in under ten seconds.
 *
 * 80mm paper = 72mm printable = 576 dots = 48 columns in Font A.
 */

const ESC = 0x1b;
const GS = 0x1d;

export const COLUMNS_80MM = 48;
export const DOTS_80MM = 576;

export class EscPos {
  private readonly chunks: number[] = [];

  /** Reset to a known state. Never assume how the last job left the printer. */
  init(): this {
    return this.raw(ESC, 0x40);
  }

  raw(...bytes: number[]): this {
    this.chunks.push(...bytes);
    return this;
  }

  /** CP437 is the near-universal default. Receipts are English-only. */
  text(value: string): this {
    for (const char of value) {
      const code = char.charCodeAt(0);
      this.chunks.push(code < 128 ? code : 0x3f); // '?' for anything unmappable
    }
    return this;
  }

  line(value = ''): this {
    return this.text(value).raw(0x0a);
  }

  lines(values: string[]): this {
    for (const value of values) this.line(value);
    return this;
  }

  align(where: 'left' | 'center' | 'right'): this {
    return this.raw(ESC, 0x61, { left: 0, center: 1, right: 2 }[where]);
  }

  bold(on: boolean): this {
    return this.raw(ESC, 0x45, on ? 1 : 0);
  }

  doubleHeight(on: boolean): this {
    return this.raw(GS, 0x21, on ? 0x01 : 0x00);
  }

  feed(lines = 1): this {
    return this.raw(ESC, 0x64, lines);
  }

  /** Partial cut, leaving a tab so the receipt tears cleanly. */
  cut(): this {
    return this.feed(3).raw(GS, 0x56, 0x42, 0x00);
  }

  /**
   * Monochrome raster logo, GS v 0. Expects 1 bit per pixel, MSB first,
   * rows padded to whole bytes — which is what the packing helper produces.
   */
  raster(bitmap: Uint8Array, widthDots: number, heightDots: number): this {
    const widthBytes = Math.ceil(widthDots / 8);
    this.raw(GS, 0x76, 0x30, 0x00);
    this.raw(widthBytes & 0xff, (widthBytes >> 8) & 0xff);
    this.raw(heightDots & 0xff, (heightDots >> 8) & 0xff);
    this.chunks.push(...bitmap);
    return this;
  }

  toBuffer(): Buffer {
    return Buffer.from(this.chunks);
  }
}

/**
 * Packs greyscale pixels into a 1-bit raster with Floyd–Steinberg dithering.
 * The ZZ mark is flat yellow and black, so a plain threshold would lose the
 * circular stroke; dithering keeps it readable at 576 dots.
 */
export function pack1bpp(
  grey: Uint8Array,
  width: number,
  height: number,
  threshold = 128,
): Uint8Array {
  const buffer = Float32Array.from(grey);
  const widthBytes = Math.ceil(width / 8);
  const out = new Uint8Array(widthBytes * height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      const old = buffer[index];
      const isBlack = old < threshold;
      if (isBlack) out[y * widthBytes + (x >> 3)] |= 0x80 >> (x & 7);

      const error = old - (isBlack ? 0 : 255);
      const spread = (dx: number, dy: number, factor: number) => {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= width || ny >= height) return;
        buffer[ny * width + nx] += (error * factor) / 16;
      };
      spread(1, 0, 7);
      spread(-1, 1, 3);
      spread(0, 1, 5);
      spread(1, 1, 1);
    }
  }
  return out;
}
