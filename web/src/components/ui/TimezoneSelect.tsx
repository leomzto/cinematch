'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Globe, Search } from 'lucide-react';

export const FALLBACK_IANA_TIMEZONES: readonly string[] = [
  'UTC',
  // America (Brasil & Américas)
  'America/Sao_Paulo',
  'America/Fortaleza',
  'America/Recife',
  'America/Bahia',
  'America/Belem',
  'America/Manaus',
  'America/Cuiaba',
  'America/Campo_Grande',
  'America/Porto_Velho',
  'America/Boa_Vista',
  'America/Rio_Branco',
  'America/Noronha',
  'America/Maceio',
  'America/Araguaina',
  'America/Santarem',
  'America/Argentina/Buenos_Aires',
  'America/Montevideo',
  'America/Asuncion',
  'America/Santiago',
  'America/La_Paz',
  'America/Lima',
  'America/Bogota',
  'America/Caracas',
  'America/Guayaquil',
  'America/Mexico_City',
  'America/Cancun',
  'America/Monterrey',
  'America/Tijuana',
  'America/Panama',
  'America/Costa_Rica',
  'America/Havana',
  'America/Santo_Domingo',
  'America/Puerto_Rico',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Phoenix',
  'America/Los_Angeles',
  'America/Anchorage',
  'America/Toronto',
  'America/Vancouver',
  // Europe
  'Europe/Lisbon',
  'Atlantic/Azores',
  'Europe/Madrid',
  'Europe/London',
  'Europe/Dublin',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Amsterdam',
  'Europe/Brussels',
  'Europe/Zurich',
  'Europe/Rome',
  'Europe/Vienna',
  'Europe/Prague',
  'Europe/Warsaw',
  'Europe/Stockholm',
  'Europe/Oslo',
  'Europe/Copenhagen',
  'Europe/Helsinki',
  'Europe/Athens',
  'Europe/Istanbul',
  'Europe/Moscow',
  // Asia
  'Asia/Dubai',
  'Asia/Riyadh',
  'Asia/Jerusalem',
  'Asia/Tehran',
  'Asia/Karachi',
  'Asia/Kolkata',
  'Asia/Dhaka',
  'Asia/Bangkok',
  'Asia/Jakarta',
  'Asia/Singapore',
  'Asia/Kuala_Lumpur',
  'Asia/Manila',
  'Asia/Hong_Kong',
  'Asia/Shanghai',
  'Asia/Taipei',
  'Asia/Seoul',
  'Asia/Tokyo',
  // Africa, Oceania & Pacific
  'Africa/Cairo',
  'Africa/Johannesburg',
  'Africa/Lagos',
  'Africa/Nairobi',
  'Africa/Casablanca',
  'Australia/Perth',
  'Australia/Adelaide',
  'Australia/Brisbane',
  'Australia/Sydney',
  'Australia/Melbourne',
  'Pacific/Auckland',
  'Pacific/Honolulu',
];

export function getSupportedTimeZones(currentValue?: string): string[] {
  let zones: string[] = [];

  try {
    const intlWithSupportedValues = Intl as unknown as {
      supportedValuesOf?: (key: string) => string[];
    };
    const supported = intlWithSupportedValues.supportedValuesOf?.('timeZone');
    if (Array.isArray(supported) && supported.length > 0) {
      zones = [...supported];
    }
  } catch {
    zones = [];
  }

  if (zones.length === 0) {
    zones = [...FALLBACK_IANA_TIMEZONES];
  }

  const seen = new Set(zones);
  if (!seen.has('UTC')) {
    zones.unshift('UTC');
    seen.add('UTC');
  }

  const trimmedCurrent = currentValue?.trim();
  if (trimmedCurrent && !seen.has(trimmedCurrent)) {
    zones.unshift(trimmedCurrent);
  }

  return zones;
}

export interface TimezoneSelectProps {
  label?: string;
  value: string;
  onChange: (timeZone: string) => void;
  disabled?: boolean;
  id?: string;
  hint?: string;
}

/**
 * Searchable IANA timezone selector using Intl.supportedValuesOf('timeZone') with a wide fallback,
 * always preserving the user's currently selected timezone.
 */
export function TimezoneSelect({
  label = 'Fuso horário',
  value,
  onChange,
  disabled = false,
  id,
  hint,
}: TimezoneSelectProps) {
  const generatedId = useId();
  const triggerId = id ?? `timezone-select-${generatedId}`;
  const listboxId = `${triggerId}-listbox`;

  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');

  const allZones = useMemo(() => getSupportedTimeZones(value), [value]);

  const filteredZones = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allZones;
    return allZones.filter((tz) => tz.toLowerCase().includes(q));
  }, [allZones, query]);

  useEffect(() => {
    if (!isOpen) return;
    searchInputRef.current?.focus();

    function handleOutsideClick(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    }

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isOpen]);

  return (
    <div ref={containerRef} className="relative space-y-1.5">
      <label htmlFor={triggerId} className="block text-[13px] font-medium text-[var(--text)]">
        {label}
      </label>

      <button
        id={triggerId}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        onClick={() => {
          setQuery('');
          setIsOpen((prev) => !prev);
        }}
        className="flex w-full items-center justify-between gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-3.5 py-2.5 text-left text-[13px] text-[var(--text)] transition-colors hover:border-[var(--gold)]/50 focus:border-[var(--gold)]/70 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
      >
        <span className="flex min-w-0 items-center gap-2">
          <Globe className="h-4 w-4 shrink-0 text-[var(--gold)]" aria-hidden="true" />
          <span className="truncate">{value || 'America/Sao_Paulo'}</span>
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform ${
            isOpen ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {isOpen ? (
        <div className="absolute left-0 right-0 z-30 mt-1 overflow-hidden rounded-[7px] border border-[var(--border)] bg-[var(--bg-elevated)] shadow-xl">
          <div className="flex items-center gap-2 border-b border-[var(--border)] px-3 py-2">
            <Search className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar fuso horário (ex.: Sao_Paulo, Lisbon, UTC)..."
              aria-label="Buscar fuso horário"
              className="w-full bg-transparent text-[13px] text-[var(--text)] placeholder:text-[var(--text-muted)]/75 focus:outline-none"
            />
          </div>

          <div
            id={listboxId}
            role="listbox"
            aria-label={label}
            className="max-h-60 overflow-y-auto p-1"
          >
            {filteredZones.length === 0 ? (
              <p className="px-3 py-2 text-xs text-[var(--text-muted)]">
                Nenhum fuso horário encontrado.
              </p>
            ) : (
              filteredZones.map((tz) => {
                const selected = tz === value;
                return (
                  <button
                    key={tz}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => {
                      onChange(tz);
                      setIsOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-[5px] px-3 py-2 text-left text-xs transition-colors ${
                      selected
                        ? 'bg-[var(--primary-tint)] font-semibold text-[var(--gold)]'
                        : 'text-[var(--text)] hover:bg-[var(--bg-muted)]'
                    }`}
                  >
                    <span className="truncate">{tz}</span>
                    {selected ? <Check className="h-3.5 w-3.5 shrink-0 text-[var(--gold)]" aria-hidden="true" /> : null}
                  </button>
                );
              })
            )}
          </div>
        </div>
      ) : null}

      {hint ? <p className="text-xs text-[var(--text-muted)]">{hint}</p> : null}
    </div>
  );
}
