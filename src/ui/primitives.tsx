import { forwardRef } from 'react';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'quiet' | 'danger';
};

export function Button({ variant = 'primary', style, ...rest }: ButtonProps) {
  const palette = {
    primary: { background: 'var(--accent)', color: 'var(--text-on-accent)', border: 'none' },
    quiet: {
      background: 'transparent',
      color: 'var(--text-primary)',
      border: '1px solid var(--line-strong)',
    },
    danger: { background: 'var(--danger-quiet)', color: 'var(--danger)', border: 'none' },
  }[variant];

  return (
    <button
      {...rest}
      style={{
        minHeight: 'var(--touch)',
        padding: '0 var(--s-4)',
        borderRadius: 'var(--radius)',
        fontSize: 'var(--t-body)',
        fontWeight: 600,
        cursor: rest.disabled ? 'not-allowed' : 'pointer',
        opacity: rest.disabled ? 0.5 : 1,
        transition: 'filter 120ms ease',
        ...palette,
        ...style,
      }}
    />
  );
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string };

/** forwardRef so the billing screen can return focus to the search box after
 *  every scan — a cashier must never have to reach for the mouse. */
export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field(
  { label, id, style, ...rest },
  ref,
) {
  const inputId = id ?? `f-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <label htmlFor={inputId} style={{ display: 'grid', gap: 'var(--s-2)' }}>
      <span
        style={{
          fontSize: 'var(--t-caption)',
          textTransform: 'uppercase',
          letterSpacing: '0.08em',
          color: 'var(--text-secondary)',
          fontWeight: 600,
        }}
      >
        {label}
      </span>
      <input
        {...rest}
        ref={ref}
        id={inputId}
        style={{
          minHeight: 'var(--touch)',
          padding: '0 var(--s-3)',
          background: 'var(--surface-overlay)',
          border: '1px solid var(--line)',
          borderRadius: 'var(--radius)',
          color: 'var(--text-primary)',
          fontSize: 'var(--t-lead)',
          fontFamily: 'var(--font-ui)',
          ...style,
        }}
      />
    </label>
  );
});

export function Panel({ children, style }: { children: ReactNode; style?: React.CSSProperties }) {
  return (
    <div
      style={{
        background: 'var(--surface-raised)',
        border: '1px solid var(--line)',
        borderRadius: 'var(--radius-lg)',
        padding: 'var(--s-5)',
        ...style,
      }}
    >
      {children}
    </div>
  );
}

/**
 * Errors state what happened and what to do. They do not apologise and are
 * never vague — an unusable message costs a sale at the counter.
 */
export function Notice({ tone, children }: { tone: 'error' | 'info'; children: ReactNode }) {
  const isError = tone === 'error';
  return (
    <div
      role={isError ? 'alert' : 'status'}
      style={{
        padding: 'var(--s-3)',
        borderRadius: 'var(--radius)',
        background: isError ? 'var(--danger-quiet)' : 'var(--accent-quiet)',
        color: isError ? 'var(--danger)' : 'var(--text-primary)',
        fontSize: 'var(--t-body)',
      }}
    >
      {children}
    </div>
  );
}

/** The signature mark: a sheared bar echoing the italic ZZ. */
export function AccentMark({ height = 28 }: { height?: number }) {
  return (
    <span
      aria-hidden
      style={{
        display: 'inline-block',
        width: 6,
        height,
        background: 'var(--accent)',
        transform: 'var(--shear)',
        borderRadius: 1,
      }}
    />
  );
}
