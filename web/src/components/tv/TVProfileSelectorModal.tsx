'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Delete, Lock, ShieldCheck, User, X } from 'lucide-react';
import type { HouseholdProfileDto } from '@/lib/social-api';
import { verifyHouseholdProfilePin } from '@/lib/social-api';

export interface TVProfileSelectorModalProps {
  profiles: HouseholdProfileDto[];
  currentProfileId: string | null;
  isLightTheme?: boolean;
  returnFocusEl?: HTMLElement | null;
  onSelectProfile: (profile: HouseholdProfileDto) => void;
  onClose: () => void;
}

const KEYPAD_ROWS: Array<Array<string>> = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['DEL', '0', 'OK'],
];

export function TVProfileSelectorModal({
  profiles,
  currentProfileId,
  isLightTheme = false,
  returnFocusEl,
  onSelectProfile,
  onClose,
}: TVProfileSelectorModalProps) {
  const visibleProfiles = profiles.slice(0, 4);
  const currentProfile =
    visibleProfiles.find((p) => p.id === currentProfileId) ??
    profiles.find((p) => p.id === currentProfileId) ??
    null;

  const [pinTarget, setPinTarget] = useState<HouseholdProfileDto | null>(null);
  const [pinDigits, setPinDigits] = useState<string>('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const firstProfileBtnRef = useRef<HTMLButtonElement | null>(null);
  const firstKeypadBtnRef = useRef<HTMLButtonElement | null>(null);

  const restoreFocusAndClose = useCallback(() => {
    const ret = returnFocusEl;
    onClose();
    if (ret && typeof document !== 'undefined' && document.body.contains(ret)) {
      setTimeout(() => {
        if (document.body.contains(ret)) {
          ret.focus({ preventScroll: true });
        }
      }, 20);
    }
  }, [onClose, returnFocusEl]);

  useEffect(() => {
    const targetBtn = pinTarget ? firstKeypadBtnRef.current : firstProfileBtnRef.current;
    if (targetBtn) {
      targetBtn.focus({ preventScroll: true });
    }
  }, [pinTarget]);

  const submitPin = useCallback(
    async (target: HouseholdProfileDto, code: string) => {
      if (code.length !== 4 || verifying) return;
      setVerifying(true);
      setPinError(null);
      try {
        const res = await verifyHouseholdProfilePin(target.id, code);
        if (res.ok) {
          onSelectProfile(target);
          restoreFocusAndClose();
        } else {
          setPinError('PIN incorreto. Tente novamente.');
          setPinDigits('');
        }
      } catch {
        setPinError('Não foi possível validar o PIN agora.');
        setPinDigits('');
      } finally {
        setVerifying(false);
      }
    },
    [onSelectProfile, restoreFocusAndClose, verifying],
  );

  const handleDigitPress = useCallback(
    (digit: string) => {
      if (!pinTarget || verifying) return;
      setPinError(null);
      if (digit === 'DEL') {
        setPinDigits((prev) => prev.slice(0, -1));
        return;
      }
      if (digit === 'OK') {
        if (pinDigits.length === 4) {
          void submitPin(pinTarget, pinDigits);
        } else {
          setPinError('Digite os 4 dígitos do PIN.');
        }
        return;
      }
      setPinDigits((prev) => {
        if (prev.length >= 4) return prev;
        const next = `${prev}${digit}`;
        if (next.length === 4) {
          void submitPin(pinTarget, next);
        }
        return next;
      });
    },
    [pinDigits, pinTarget, submitPin, verifying],
  );

  const handleProfileClick = useCallback(
    (target: HouseholdProfileDto) => {
      const exitingKidsWithPin =
        Boolean(currentProfile?.isKids) && !target.isKids && Boolean(target.hasPin);
      if (exitingKidsWithPin) {
        setPinTarget(target);
        setPinDigits('');
        setPinError(null);
        return;
      }
      onSelectProfile(target);
      restoreFocusAndClose();
    },
    [currentProfile?.isKids, onSelectProfile, restoreFocusAndClose],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const code = e.keyCode;
      const isBack =
        e.key === 'Escape' ||
        e.key === 'Backspace' ||
        e.key === 'XF86Back' ||
        e.key === 'GoBack' ||
        e.key === 'BrowserBack' ||
        code === 10009 ||
        code === 461;

      if (isBack) {
        e.preventDefault();
        e.stopPropagation();
        if (pinTarget) {
          if (e.key === 'Backspace' && pinDigits.length > 0) {
            setPinDigits((prev) => prev.slice(0, -1));
            return;
          }
          setPinTarget(null);
          setPinDigits('');
          setPinError(null);
          return;
        }
        restoreFocusAndClose();
        return;
      }

      if (pinTarget && /^[0-9]$/.test(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        handleDigitPress(e.key);
        return;
      }

      if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown'
      ) {
        const container = dialogRef.current;
        if (!container) return;
        const buttons = Array.from(
          container.querySelectorAll<HTMLButtonElement>('button:not([disabled])'),
        ).filter((el) => el.offsetParent !== null);
        if (buttons.length === 0) return;

        const activeEl = document.activeElement as HTMLElement | null;
        const currentIdx = buttons.findIndex((b) => b === activeEl);
        if (currentIdx === -1) {
          e.preventDefault();
          buttons[0].focus({ preventScroll: true });
          return;
        }

        const currentRect = buttons[currentIdx].getBoundingClientRect();
        const cx = currentRect.left + currentRect.width / 2;
        const cy = currentRect.top + currentRect.height / 2;

        let bestBtn: HTMLButtonElement | null = null;
        let bestScore = Number.POSITIVE_INFINITY;

        for (let i = 0; i < buttons.length; i += 1) {
          if (i === currentIdx) continue;
          const r = buttons[i].getBoundingClientRect();
          const tx = r.left + r.width / 2;
          const ty = r.top + r.height / 2;
          const dx = tx - cx;
          const dy = ty - cy;

          if (e.key === 'ArrowLeft' && dx >= -6) continue;
          if (e.key === 'ArrowRight' && dx <= 6) continue;
          if (e.key === 'ArrowUp' && dy >= -6) continue;
          if (e.key === 'ArrowDown' && dy <= 6) continue;

          const primary =
            e.key === 'ArrowLeft' || e.key === 'ArrowRight' ? Math.abs(dx) : Math.abs(dy);
          const secondary =
            e.key === 'ArrowLeft' || e.key === 'ArrowRight' ? Math.abs(dy) : Math.abs(dx);
          const score = primary + secondary * 2.5;
          if (score < bestScore) {
            bestScore = score;
            bestBtn = buttons[i];
          }
        }

        if (bestBtn) {
          e.preventDefault();
          e.stopPropagation();
          bestBtn.focus({ preventScroll: true });
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [handleDigitPress, pinDigits.length, pinTarget, restoreFocusAndClose]);

  const surfaceClass = isLightTheme
    ? 'border-slate-300 bg-white text-slate-900'
    : 'border-white/15 bg-[#0d1424] text-white';

  const cardBaseClass = isLightTheme
    ? 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-900'
    : 'border-white/15 bg-white/5 hover:bg-white/10 text-white';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quem está assistindo?"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
    >
      <div
        ref={dialogRef}
        className={`w-full max-w-3xl rounded-3xl border p-6 sm:p-8 shadow-2xl ${surfaceClass}`}
      >
        <div className="flex items-center justify-between border-b border-current/10 pb-4">
          <div>
            <h2 className="text-2xl sm:text-3xl font-black tracking-tight">
              {pinTarget ? `PIN para ${pinTarget.name}` : 'Quem está assistindo?'}
            </h2>
            <p className="mt-1 text-xs sm:text-sm opacity-70">
              {pinTarget
                ? 'Perfil adulto protegido. Digite o PIN de 4 dígitos para sair do Modo Kids.'
                : 'Escolha um perfil da casa para personalizar recomendações e classificação etária.'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Fechar seleção de perfil"
            onClick={restoreFocusAndClose}
            className="ml-4 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-current/15 bg-current/5 transition focus:outline-none focus:ring-2 focus:ring-[#0064FF]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {!pinTarget ? (
          <div className="mt-6 flex flex-wrap items-stretch justify-center">
            {visibleProfiles.map((profile, idx) => {
              const isActive = profile.id === currentProfileId;
              return (
                <button
                  key={profile.id}
                  ref={idx === 0 ? firstProfileBtnRef : undefined}
                  type="button"
                  onClick={() => handleProfileClick(profile)}
                  className={`mr-4 mb-4 flex w-44 flex-col items-center rounded-2xl border p-5 text-center transition focus:outline-none focus:ring-4 focus:ring-[#0064FF] ${
                    isActive ? 'border-[#0064FF] bg-[#0064FF]/15' : cardBaseClass
                  }`}
                >
                  <div
                    className={`relative flex h-16 w-16 items-center justify-center rounded-2xl text-2xl font-black ${
                      profile.isKids
                        ? 'bg-amber-400/20 text-amber-400'
                        : 'bg-[#0064FF]/25 text-[#66a3ff]'
                    }`}
                  >
                    {profile.name.trim().charAt(0).toUpperCase() || (
                      <User className="h-7 w-7" />
                    )}
                    {profile.hasPin && (
                      <span
                        title="Protegido por PIN"
                        className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-white ring-2 ring-white/20"
                      >
                        <Lock className="h-3 w-3" />
                      </span>
                    )}
                  </div>

                  <span className="mt-3 w-full truncate text-base font-bold">
                    {profile.name}
                  </span>

                  <div className="mt-2 flex items-center justify-center">
                    {profile.isKids && (
                      <span className="mr-1.5 rounded-md bg-amber-400 px-2 py-0.5 text-[10px] font-black tracking-wider text-slate-950">
                        KIDS
                      </span>
                    )}
                    {isActive && (
                      <span className="inline-flex items-center rounded-md bg-[#0064FF] px-2 py-0.5 text-[10px] font-bold text-white">
                        <Check className="mr-1 h-3 w-3" />
                        Ativo
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="mt-6 flex flex-col items-center">
            <div className="mb-4 flex items-center">
              <ShieldCheck className="mr-2 h-5 w-5 text-[#0064FF]" />
              <div className="flex items-center">
                {[0, 1, 2, 3].map((slot) => (
                  <div
                    key={slot}
                    aria-label={`Dígito ${slot + 1}`}
                    className={`mr-2 flex h-12 w-12 items-center justify-center rounded-xl border text-xl font-black ${
                      pinDigits.length > slot
                        ? 'border-[#0064FF] bg-[#0064FF]/20'
                        : 'border-current/20 bg-current/5'
                    }`}
                  >
                    {pinDigits.length > slot ? '•' : ''}
                  </div>
                ))}
              </div>
            </div>

            {pinError && (
              <p role="alert" className="mb-3 text-sm font-bold text-rose-400">
                {pinError}
              </p>
            )}

            <div className="flex flex-col items-center">
              {KEYPAD_ROWS.map((row, rowIdx) => (
                <div key={rowIdx} className="mb-2.5 flex items-center justify-center">
                  {row.map((keyLabel, colIdx) => {
                    const isFirst = rowIdx === 0 && colIdx === 0;
                    const isConfirm = keyLabel === 'OK';
                    const isDel = keyLabel === 'DEL';
                    return (
                      <button
                        key={keyLabel}
                        ref={isFirst ? firstKeypadBtnRef : undefined}
                        type="button"
                        disabled={verifying}
                        aria-label={
                          isDel ? 'Apagar dígito' : isConfirm ? 'Confirmar PIN' : `Dígito ${keyLabel}`
                        }
                        onClick={() => handleDigitPress(keyLabel)}
                        className={`mr-2.5 flex h-14 w-20 items-center justify-center rounded-2xl border text-lg font-black transition focus:outline-none focus:ring-4 focus:ring-[#0064FF] disabled:opacity-50 ${
                          isConfirm
                            ? 'border-[#0064FF] bg-[#0064FF] text-white'
                            : cardBaseClass
                        }`}
                      >
                        {isDel ? <Delete className="h-5 w-5" /> : keyLabel}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                setPinTarget(null);
                setPinDigits('');
                setPinError(null);
              }}
              className="mt-3 rounded-xl border border-current/20 px-5 py-2.5 text-sm font-bold transition focus:outline-none focus:ring-2 focus:ring-[#0064FF]"
            >
              Voltar para perfis
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
