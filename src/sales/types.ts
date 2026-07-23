/** A line on the bill being built. Numbers are held as text so a field can
 *  be emptied mid-edit without snapping to 0. */
export interface Line {
  uid: string;
  code: string;
  name: string;
  qty: string;
  tier: 'retail' | 'wholesale';
  unitPrice: string;
  discount: string;
  /** What the catalogue said, so an override can be shown as a change. */
  cataloguePrice: number;
}
