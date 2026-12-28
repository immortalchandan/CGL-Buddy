import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, ExternalLink, Lock, Share2, Unlock, Users, X } from 'lucide-react';
import { buildBoardUrl, type BoardPeer } from '@/lib/whiteboardSync';

export function QrCodeImage({ value, size = 188 }: { value: string; size?: number }) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (alive) setDataUrl(url);
      })
      .catch(() => {
        if (alive) setDataUrl('');
      });
    return () => {
      alive = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        className="flex items-center justify-center rounded-xl border bg-white text-[11px] text-slate-500"
        style={{ width: size, height: size, borderColor: 'var(--border)' }}
      >
        Generating QR…
      </div>
    );
  }

  return (
    <img
      src={dataUrl}
      width={size}
      height={size}
      alt="QR code to open this live whiteboard on phone"
      className="rounded-xl border bg-white p-1.5 shadow-sm"
      style={{ borderColor: 'var(--border)' }}
    />
  );
}

interface BoardShareModalProps {
  open: boolean;
  onClose: () => void;
  roomId: string;
  peers: BoardPeer[];
  lockedForGuests: boolean;
  isHost: boolean;
  onToggleLock?: () => void;
  peerName: string;
  onChangeName: (name: string) => void;
}

export function BoardShareModal({
  open,
  onClose,
  roomId,
  peers,
  lockedForGuests,
  isHost,
  onToggleLock,
  peerName,
  onChangeName,
}: BoardShareModalProps) {
  const [copied, setCopied] = useState(false);
  const [draftName, setDraftName] = useState(peerName);
  const url = buildBoardUrl(roomId);

  useEffect(() => {
    setDraftName(peerName);
  }, [peerName, open]);

  if (!open) return null;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback prompt
      window.prompt('Copy board link:', url);
    }
  };

  const nativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `CGL-Buddy Live Board (${roomId})`,
          text: `Join my live whiteboard (room ${roomId}) to draw & solve together:`,
          url,
        });
      } catch {
        // cancelled
      }
    } else {
      void copyLink();
    }
  };

  return (
    <div
      className="modal-backdrop fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Share live whiteboard"
      onClick={onClose}
    >
      <div
        className="modal-panel studio-card w-full max-w-md space-y-4 p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold tracking-tight">Share &amp; Connect Phone</h2>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Scan QR on phone for stylus writing, or send link to a friend — no login needed.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="btn-ghost inline-flex h-8 w-8 items-center justify-center"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-col items-center gap-3 rounded-xl border p-4" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}>
          <QrCodeImage value={url} size={172} />
          <div className="text-center">
            <div className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              Room Code
            </div>
            <div className="mt-0.5 font-mono text-2xl font-extrabold tracking-[0.18em]">
              {roomId}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            readOnly
            value={url}
            aria-label="Board share link"
            className="input-studio min-w-0 flex-1 truncate px-3 py-2 font-mono text-[11px]"
          />
          <button
            type="button"
            onClick={() => void copyLink()}
            className="btn-cta inline-flex h-9 shrink-0 items-center gap-1.5 px-3 text-xs font-semibold"
          >
            {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void nativeShare()}
            className="btn-subtle inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold"
          >
            <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
            Share Link
          </button>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-subtle inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            New Tab
          </a>
        </div>

        {/* Display Name */}
        <div className="space-y-1 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
          <label className="text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
            Your cursor name
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={draftName}
              maxLength={24}
              onChange={(e) => setDraftName(e.target.value)}
              onBlur={() => {
                if (draftName.trim()) onChangeName(draftName.trim());
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && draftName.trim()) onChangeName(draftName.trim());
              }}
              className="input-studio flex-1 px-2.5 py-1.5 text-base sm:text-xs"
              placeholder="Your name"
            />
            <button
              type="button"
              onClick={() => {
                if (draftName.trim()) onChangeName(draftName.trim());
              }}
              className="btn-subtle rounded-lg px-3 py-1.5 text-xs font-semibold"
            >
              Save
            </button>
          </div>
        </div>

        {/* Connected peers & collaborative toggle */}
        <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              Connected ({peers.length})
            </span>
            {isHost && onToggleLock && (
              <button
                type="button"
                onClick={onToggleLock}
                className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10.5px] font-semibold"
                style={{
                  borderColor: lockedForGuests ? 'var(--warning)' : 'var(--border)',
                  backgroundColor: lockedForGuests ? 'var(--warning-bg)' : 'var(--surface-2)',
                  color: lockedForGuests ? 'var(--warning)' : 'var(--text-secondary)',
                }}
              >
                {lockedForGuests ? <Lock className="h-3 w-3" aria-hidden="true" /> : <Unlock className="h-3 w-3" aria-hidden="true" />}
                {lockedForGuests ? 'View-only for guests' : 'Friends can draw'}
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {peers.map((p) => (
              <span
                key={p.peerId}
                className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
                style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: p.color }} aria-hidden="true" />
                {p.name}
                <span className="text-[9.5px] uppercase" style={{ color: 'var(--text-muted)' }}>
                  {p.device}
                </span>
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
