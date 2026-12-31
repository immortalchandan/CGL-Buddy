import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import {
  type TtsLang,
  getRankedVoices,
  getSavedRate,
  getSavedVoiceUri,
  isTtsSupported,
  pickBestVoice,
  saveRate,
  saveVoiceUri,
  speakText,
  stopSpeech,
  subscribeTts,
} from '@/lib/naturalTts';

interface VoicePickerButtonProps {
  lang?: TtsLang;
  compact?: boolean;
}

const SPEED_OPTIONS = [0.85, 0.94, 1.08] as const;

export function VoicePickerButton({ lang = 'en', compact = false }: VoicePickerButtonProps) {
  const [open, setOpen] = useState(false);
  const [, setTick] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => subscribeTts(() => setTick((t) => t + 1)), []);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [open]);

  if (!isTtsSupported()) return null;

  const voices = getRankedVoices(lang);
  const best = pickBestVoice(lang);
  const savedUri = getSavedVoiceUri();
  const rate = getSavedRate();
  const shortName = best ? best.label.split(' (')[0].replace(/ · .*$/, '') : 'Voice';
  const isIos = typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent);

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Choose natural voice and speed"
        title="Voice settings (picks Natural/Enhanced voices)"
        className={`btn-subtle inline-flex items-center gap-1 rounded-lg font-semibold ${
          compact ? 'h-7 px-2 text-[10.5px]' : 'h-8 px-2.5 text-[11px]'
        }`}
      >
        <span className="max-w-[78px] truncate">{shortName}</span>
        <ChevronDown className="h-3 w-3 shrink-0 opacity-70" aria-hidden="true" />
      </button>

      {open && (
        <div
          className="absolute right-0 top-[calc(100%+6px)] z-[110] w-[272px] rounded-xl border p-3 shadow-2xl"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text)',
          }}
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11.5px] font-semibold">Narration Voice</span>
            <button
              type="button"
              onClick={() => {
                stopSpeech();
                setOpen(false);
              }}
              aria-label="Close voice settings"
              className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="mb-2.5 flex items-center gap-1">
            {SPEED_OPTIONS.map((sp) => {
              const on = Math.abs(rate - sp) < 0.03;
              return (
                <button
                  key={sp}
                  type="button"
                  onClick={() => saveRate(sp)}
                  className="h-7 flex-1 rounded-lg border font-mono text-[10.5px] font-semibold transition-colors"
                  style={{
                    borderColor: on ? 'var(--accent)' : 'var(--border)',
                    backgroundColor: on ? 'var(--accent-bg)' : 'var(--bg)',
                    color: on ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  {sp === 0.94 ? '1×' : sp === 0.85 ? '0.85×' : '1.1×'}
                </button>
              );
            })}
          </div>

          {voices.length === 0 ? (
            <p className="py-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              No system voices reported yet. Tap Play once to load browser voices.
            </p>
          ) : (
            <div className="max-h-[210px] space-y-1 overflow-y-auto pr-0.5">
              {voices.map((rv) => {
                const selected = savedUri ? rv.voice.voiceURI === savedUri : best?.voice.voiceURI === rv.voice.voiceURI;
                return (
                  <button
                    key={rv.voice.voiceURI}
                    type="button"
                    onClick={() => {
                      saveVoiceUri(rv.voice.voiceURI);
                      speakText(
                        lang === 'hi'
                          ? 'Article 14 guarantees equality before the law.'
                          : 'Article 14 guarantees equality before the law and equal protection.',
                        {
                          key: '__voice_preview__',
                          lang,
                          forceVoiceUri: rv.voice.voiceURI,
                        }
                      );
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[11px] transition-colors hover:border-[var(--accent)]"
                    style={{
                      borderColor: selected ? 'var(--accent)' : 'var(--border)',
                      backgroundColor: selected ? 'var(--accent-bg)' : 'transparent',
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold">{rv.label}</div>
                      {rv.tier !== 'standard' && (
                        <div className="text-[9.5px] font-semibold uppercase tracking-wide" style={{ color: rv.tier === 'neural' ? 'var(--success)' : 'var(--accent)' }}>
                          {rv.tier === 'neural' ? 'Natural Neural' : 'Enhanced'}
                        </div>
                      )}
                    </div>
                    {selected && <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          )}

          <p className="mt-2 border-t pt-2 text-[10px] leading-snug" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
            {isIos
              ? 'Best on iPhone: Settings → Accessibility → Spoken Content → Voices → download Enhanced voice.'
              : 'Best quality: Microsoft Edge (Online Natural voices) or Chrome Google UK/US voices.'}
          </p>
        </div>
      )}
    </div>
  );
}
