/**
 * Editable cell for quantity, price and discount on a bill line.
 *
 * Held as text rather than a number so the field can be emptied mid-edit
 * without snapping to 0 under the cashier's fingers.
 */
export function CellInput({
  value,
  onChange,
  highlight,
}: {
  value: string;
  onChange: (v: string) => void;
  highlight?: boolean;
}) {
  return (
    <input
      value={value}
      inputMode="decimal"
      onChange={(e) => onChange(e.target.value)}
      style={{
        width: '100%',
        minHeight: 38,
        padding: '0 var(--s-2)',
        textAlign: 'right',
        fontFamily: 'var(--font-mono)',
        fontSize: 'var(--t-body)',
        background: 'var(--surface-overlay)',
        color: highlight ? 'var(--accent)' : 'var(--text-primary)',
        border: `1px solid ${highlight ? 'var(--accent)' : 'var(--line)'}`,
        borderRadius: 'var(--radius)',
      }}
    />
  );
}
