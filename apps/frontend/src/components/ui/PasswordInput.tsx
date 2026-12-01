'use client';

import {
  useId,
  useState,
  type FocusEvent,
  type InputHTMLAttributes,
  type KeyboardEvent,
} from 'react';
import { AlertTriangle, Eye, EyeOff } from 'lucide-react';

export interface PasswordInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string;
  hint?: string;
  error?: string;
}

/**
 * Accessible password field with show/hide toggle and real-time Caps Lock warning.
 */
export function PasswordInput({
  label,
  hint,
  error,
  id,
  className = '',
  disabled,
  onKeyDown,
  onKeyUp,
  onFocus,
  onBlur,
  ...props
}: PasswordInputProps) {
  const generatedId = useId();
  const inputId = id ?? props.name ?? generatedId;

  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);

  function checkKeyboardCapsLock(event: KeyboardEvent<HTMLInputElement>) {
    if (typeof event.getModifierState === 'function') {
      setCapsLockOn(event.getModifierState('CapsLock'));
    }
  }

  function handleFocus(event: FocusEvent<HTMLInputElement>) {
    const native = event.nativeEvent as unknown as { getModifierState?: (key: string) => boolean };
    if (typeof native?.getModifierState === 'function') {
      setCapsLockOn(native.getModifierState('CapsLock'));
    }
    onFocus?.(event);
  }

  function handleBlur(event: FocusEvent<HTMLInputElement>) {
    setCapsLockOn(false);
    onBlur?.(event);
  }

  return (
    <div className="space-y-1.5">
      <label htmlFor={inputId} className="block text-sm font-medium text-[var(--text)]">
        {label}
      </label>
      <div className="relative">
        <input
          id={inputId}
          type={showPassword ? 'text' : 'password'}
          disabled={disabled}
          onKeyDown={(event) => {
            checkKeyboardCapsLock(event);
            onKeyDown?.(event);
          }}
          onKeyUp={(event) => {
            checkKeyboardCapsLock(event);
            onKeyUp?.(event);
          }}
          onFocus={handleFocus}
          onBlur={handleBlur}
          className={`w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] py-2.5 pl-3.5 pr-11 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)]/70 transition-colors focus:border-[var(--primary)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
          {...props}
        />
        <button
          type="button"
          onClick={() => setShowPassword((prev) => !prev)}
          disabled={disabled}
          aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
          aria-pressed={showPassword}
          className="absolute inset-y-0 right-0 flex items-center px-3 text-[var(--text-muted)] transition-colors hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] rounded-r-xl disabled:cursor-not-allowed disabled:opacity-50"
        >
          {showPassword ? (
            <EyeOff className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Eye className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>
      {capsLockOn ? (
        <p
          role="status"
          aria-live="polite"
          className="flex items-center gap-1.5 text-xs font-medium text-amber-500"
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Caps Lock ativado</span>
        </p>
      ) : null}
      {error ? <p className="text-xs text-[var(--danger-text)]">{error}</p> : null}
      {hint ? <p className="text-xs text-[var(--text-muted)]">{hint}</p> : null}
    </div>
  );
}
