'use client';

interface SocialAuthButtonsProps {
  disabled?: boolean;
  loadingStrategy?: 'oauth_google' | 'oauth_apple' | null;
  onSelect: (strategy: 'oauth_google' | 'oauth_apple') => void;
  actionLabelPrefix?: 'Continuar' | 'Cadastrar';
}

export function SocialAuthButtons({
  disabled = false,
  loadingStrategy = null,
  onSelect,
  actionLabelPrefix = 'Continuar',
}: SocialAuthButtonsProps) {
  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
      <button
        type="button"
        disabled={disabled}
        onClick={() => onSelect('oauth_google')}
        className="inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-4 text-sm font-medium text-[var(--text)] transition-colors hover:border-[var(--gold)]/55 hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-60"
      >
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#EA4335"
            d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.9-5.4 3.9-3.2 0-5.9-2.7-5.9-6s2.7-6 5.9-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.4 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12s4.3 9.5 9.5 9.5c5.5 0 9.1-3.8 9.1-9.2 0-.6-.1-1.1-.2-1.6H12z"
          />
        </svg>
        <span>
          {loadingStrategy === 'oauth_google'
            ? 'Conectando...'
            : `${actionLabelPrefix} com Google`}
        </span>
      </button>

      <button
        type="button"
        disabled={disabled}
        onClick={() => onSelect('oauth_apple')}
        className="inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-4 text-sm font-medium text-[var(--text)] transition-colors hover:border-[var(--gold)]/55 hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-60"
      >
        <svg
          className="h-4 w-4 shrink-0 fill-current text-[var(--text)]"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path d="M16.37 12.74c-.02-2.21 1.81-3.28 1.89-3.33-1.03-1.51-2.64-1.72-3.21-1.74-1.35-.14-2.66.81-3.35.81-.7 0-1.76-.79-2.9-.77-1.48.02-2.85.87-3.61 2.2-1.55 2.69-.4 6.66 1.1 8.83.74 1.07 1.61 2.27 2.75 2.23 1.11-.04 1.53-.71 2.87-.71 1.34 0 1.72.71 2.88.69 1.19-.02 1.94-1.07 2.66-2.15.85-1.24 1.2-2.44 1.22-2.5-.03-.01-2.28-.87-2.3-3.56zM14.17 6.23c.61-.74 1.02-1.76.91-2.79-.88.04-1.97.59-2.6 1.32-.56.65-1.06 1.7-.93 2.7.99.08 2.01-.5 2.62-1.23z" />
        </svg>
        <span>
          {loadingStrategy === 'oauth_apple'
            ? 'Conectando...'
            : `${actionLabelPrefix} com Apple`}
        </span>
      </button>
    </div>
  );
}
