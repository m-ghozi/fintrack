import React, { useState, useEffect, useCallback, useLayoutEffect, useRef } from 'react';
import { cn } from '@/src/lib/utils';

export interface DecimalInputProps {
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  /** Maximum digits after the decimal comma (default 4, e.g. NAV 1.573,5800). */
  maxDecimals?: number;
  placeholder?: string;
  error?: string;
  className?: string;
  required?: boolean;
  disabled?: boolean;
  min?: number;
  id?: string;
  name?: string;
  /** Prefix shown inside the input. Pass an empty string to hide it. */
  prefix?: string;
}

function formatInteger(digits: string): string {
  if (!digits) return '';
  return new Intl.NumberFormat('id-ID').format(Number(digits));
}

function formatValue(value: number | undefined, maxDecimals: number): string {
  if (value === undefined || value === null || isNaN(value)) return '';
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: maxDecimals,
  }).format(value);
}

/**
 * Rupiah/price input that keeps thousands separators and supports decimals.
 * Live format example: 2181374 -> "2.181.374", 1573.58 -> "1.573,58".
 * Both "." and "," are accepted as the decimal separator while typing.
 */
export const DecimalInput: React.FC<DecimalInputProps> = ({
  value,
  onChange,
  maxDecimals = 4,
  placeholder,
  error,
  className,
  required,
  disabled,
  min,
  id,
  name,
  prefix = 'Rp',
}) => {
  const [displayValue, setDisplayValue] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const restoreCaret = useRef(false);

  // Sync display value when value changes externally (reset, edit, etc.)
  useEffect(() => {
    if (!isFocused) {
      setDisplayValue(formatValue(value, maxDecimals));
    }
  }, [value, isFocused, maxDecimals]);

  // Keep the caret at the end after live formatting. Amount inputs are almost
  // always typed left-to-right, and this prevents the caret from jumping to
  // the start when React replaces the formatted value.
  useLayoutEffect(() => {
    if (isFocused && restoreCaret.current && inputRef.current) {
      const length = inputRef.current.value.length;
      inputRef.current.setSelectionRange(length, length);
      restoreCaret.current = false;
    }
  }, [displayValue, isFocused]);

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const incoming = e.target.value;
      const raw = incoming.replace(/[^\d.,]/g, '');
      if (!raw) {
        setDisplayValue('');
        onChange(undefined);
        return;
      }

      let integerDigits = '';
      let decimalDigits = '';
      let hasDecimalSeparator = false;

      const commaIndex = raw.indexOf(',');
      if (commaIndex >= 0) {
        // Comma is always the decimal separator.
        hasDecimalSeparator = true;
        integerDigits = raw.slice(0, commaIndex).replace(/\D/g, '');
        decimalDigits = raw
          .slice(commaIndex + 1)
          .replace(/\D/g, '')
          .slice(0, maxDecimals);
      } else {
        const dotCount = (raw.match(/\./g) ?? []).length;
        if (dotCount > 0) {
          const prevDotCount = (displayValue.match(/\./g) ?? []).length;
          const isAppending = incoming.startsWith(displayValue);
          const isDeleting =
            incoming.length < displayValue.length && displayValue.startsWith(incoming);
          // Dots inserted by our own thousands grouping are not "typed" by
          // the user. A newly added dot (or a pasted/replaced value) may be
          // decimal, but a plain backspace must keep dots as grouping.
          const userSuppliedDot =
            !isDeleting && (!isAppending || dotCount > prevDotCount);
          const lastDotIndex = raw.lastIndexOf('.');
          const beforeLastDot = raw.slice(0, lastDotIndex).replace(/\./g, '');
          const afterLastDot = raw
            .slice(lastDotIndex + 1)
            .replace(/\D/g, '')
            .slice(0, maxDecimals);
          // Three trailing digits are a thousands group (2.181.374); other
          // lengths (including empty, while the user is still typing) are
          // treated as the decimal part.
          const looksLikeDecimal = userSuppliedDot && afterLastDot.length !== 3;

          if (looksLikeDecimal) {
            hasDecimalSeparator = true;
            integerDigits = beforeLastDot.replace(/\D/g, '');
            decimalDigits = afterLastDot;
          } else {
            integerDigits = raw.replace(/\D/g, '');
          }
        } else {
          integerDigits = raw.replace(/\D/g, '');
        }
      }

      // Trim leading zeros but keep a single zero before the decimal comma.
      integerDigits = integerDigits.replace(/^0+(?=\d)/, '');
      if (!integerDigits && !hasDecimalSeparator) {
        integerDigits = '';
      }

      const numeric = Number(`${integerDigits || '0'}.${decimalDigits || '0'}`);
      const formattedInteger = integerDigits === '' ? '0' : formatInteger(integerDigits);
      const nextDisplay = hasDecimalSeparator
        ? `${formattedInteger},${decimalDigits}`
        : formattedInteger;

      restoreCaret.current = true;
      setDisplayValue(nextDisplay);
      // If the formatted value is identical, React will not re-render, so make
      // sure the DOM value is reset (e.g. after typing an extra decimal digit).
      if (nextDisplay === displayValue && inputRef.current) {
        inputRef.current.value = nextDisplay;
        const length = nextDisplay.length;
        inputRef.current.setSelectionRange(length, length);
        restoreCaret.current = false;
      }
      onChange(numeric);
    },
    [onChange, maxDecimals, displayValue],
  );

  const handleFocus = useCallback(() => {
    setIsFocused(true);
  }, []);

  const handleBlur = useCallback(() => {
    setIsFocused(false);
    setDisplayValue(formatValue(value, maxDecimals));
  }, [value, maxDecimals]);

  return (
    <div className="w-full">
      <div className="relative">
        {prefix && (
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-zinc-400 pointer-events-none">
            {prefix}
          </span>
        )}
        <input
          ref={inputRef}
          id={id}
          name={name}
          type="text"
          inputMode="decimal"
          value={displayValue}
          onChange={handleChange}
          onFocus={handleFocus}
          onBlur={handleBlur}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          min={min}
          className={cn(
            'flex h-9 w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 pr-3 py-1 text-sm shadow-sm transition-colors placeholder:text-zinc-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:cursor-not-allowed disabled:opacity-50 text-zinc-900 dark:text-zinc-100',
            prefix ? 'pl-9' : 'pl-3',
            error && 'border-rose-500 focus-visible:ring-rose-500',
            className,
          )}
        />
      </div>
      {error && <p className="mt-1 text-xs text-rose-500">{error}</p>}
    </div>
  );
};
