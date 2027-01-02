import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, ExternalLink, Lock, Send, Share2, Star, Unlock, Users, X } from 'lucide-react';
import { emitToast } from '@/components/ToastHost';
import { copyTextSafe } from '@/lib/appRefresh';
import { sendFriendRequest, sendWhiteboardInvite, useOnlineFriendsStore } from '@/lib/friendInvites';
import { buildBoardUrl, type BoardPeer } from '@/lib/whiteboardSync';
import { useAppStore } from '@/store/useAppStore';

const EMPTY_FRIENDS: ReadonlyArray<{ userId: string; name: string; addedAt: number }> = [];

export function QrCodeImage({ value, size = 188 }: { value: string; size?: number }) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 2,
      color: { dark: '#090d14', light: '#ffffff' },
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
      decoding="async"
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
  topic?: string;
  questionNo?: string | number;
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
  topic,
  questionNo,
}: BoardShareModalProps) {
  const [copied, setCopied] = useState(false);
  const [draftName, setDraftName] = useState(peerName);
  const [sendingTo, setSendingTo] = useState<string | null>(null);
  const session = useAppStore((s) => s.session);
  const favoriteFriendsRaw = useAppStore((s) => s.favoriteFriends);
  const favoriteFriends = favoriteFriendsRaw ?? EMPTY_FRIENDS;
  const removeFavoriteFriend = useAppStore((s) => s.removeFavoriteFriend);
  const onlineById = useOnlineFriendsStore((s) => s.onlineById);
  const url = buildBoardUrl(roomId);
  const favSet = new Set(favoriteFriends.map((f) => f.userId));

  const prevOpenRef = useRef(false);
  useEffect(() => {
    if (open && !prevOpenRef.current) setDraftName(peerName);
    prevOpenRef.current = open;
  }, [peerName, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const copyLink = async () => {
    if (await copyTextSafe(url)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } else {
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
        className="modal-panel studio-card max-h-[calc(100dvh-2rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-full max-w-md space-y-4 overflow-y-auto overscroll-contain p-4 sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold tracking-tight">Share &amp; Connect Phone</h2>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Scan QR on phone for stylus writing, or send link to a friend — opens straight after sign-in.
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

        <div className="flex flex-col items-center gap-3 py-1">
          <QrCodeImage value={url} size={176} />
          <div className="text-center">
            <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Room code
            </div>
            <div className="tabular-nums mt-0.5 font-mono text-2xl font-semibold tracking-[0.14em]">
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
            className="input-studio h-9 min-w-0 flex-1 truncate px-3 font-mono text-base sm:text-xs"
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
            <span className="tabular-nums inline-flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              Connected ({peers.length})
            </span>
            {isHost && onToggleLock && (
              <button
                type="button"
                onClick={onToggleLock}
                className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold"
                style={{
                  borderColor: lockedForGuests ? 'var(--warning-border)' : 'var(--border)',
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
            {peers.map((p) => {
              const canFav = Boolean(session && p.userId && p.userId !== session.userId);
              const isFav = p.userId ? favSet.has(p.userId) : false;
              return (
                <span
                  key={p.peerId}
                  className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
                >
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: p.color }} aria-hidden="true" />
                  {p.name}
                  <span className="text-[11px] uppercase" style={{ color: 'var(--text-muted)' }}>
                    {p.device}
                  </span>
                  {canFav && p.userId && (
                    <button
                      type="button"
                      onClick={() => {
                        if (isFav) {
                          removeFavoriteFriend(p.userId!);
                          emitToast(`Removed ${p.name} from friends.`, 'info');
                        } else if (session) {
                          void sendFriendRequest({
                            toUserId: p.userId!,
                            fromUserId: session.userId,
                            fromName: peerName,
                          }).then((ok) =>
                            emitToast(
                              ok ? `Friend request sent to ${p.name}!` : `Could not reach ${p.name}.`,
                              ok ? 'success' : 'warning'
                            )
                          );
                        }
                      }}
                      title={isFav ? 'Remove friend' : 'Send friend request for mutual invites'}
                      aria-label={isFav ? `Remove friend ${p.name}` : `Add friend ${p.name}`}
                      className="ml-0.5 inline-flex items-center hover:scale-110 transition-transform"
                      style={{ color: isFav ? 'var(--warning)' : 'var(--text-muted)' }}
                    >
                      <Star className="h-3 w-3" fill={isFav ? 'var(--warning)' : 'none'} aria-hidden="true" />
                    </button>
                  )}
                </span>
              );
            })}
          </div>
        </div>

        {/* Favourite Friends — 1-tap Direct Invite (no room code needed!) */}
        {session && (
          <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                <Star className="h-3.5 w-3.5" style={{ color: 'var(--warning)' }} fill="var(--warning)" aria-hidden="true" />
                Favourite Friends
              </span>
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Direct invite — no code
              </span>
            </div>
            {favoriteFriends.length === 0 ? (
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Tap <strong className="font-semibold">★</strong> beside a signed-in peer to send a friend request. Once accepted, invite them directly here.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {favoriteFriends.map((f) => {
                  const isOnline = Boolean(onlineById[f.userId]);
                  const busy = sendingTo === f.userId;
                  return (
                    <div
                      key={f.userId}
                      className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs"
                      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)' }}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: isOnline ? 'var(--success)' : 'var(--text-muted)' }}
                          title={isOnline ? 'Online now' : 'Offline'}
                          aria-hidden="true"
                        />
                        <span className="truncate font-semibold">{f.name}</span>
                        <span className="text-[11px]" style={{ color: isOnline ? 'var(--success)' : 'var(--text-muted)' }}>
                          {isOnline ? 'Online' : 'Offline'}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setSendingTo(f.userId);
                            const ok = await sendWhiteboardInvite({
                              toUserId: f.userId,
                              fromUserId: session.userId,
                              fromName: peerName,
                              roomId,
                              topic,
                              questionNo,
                            });
                            setSendingTo(null);
                            emitToast(
                              ok ? `Invite sent to ${f.name}!` : `Could not reach ${f.name} right now.`,
                              ok ? 'success' : 'warning'
                            );
                          }}
                          className="btn-cta inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50"
                        >
                          <Send className="h-3 w-3" aria-hidden="true" />
                          {busy ? 'Sending…' : 'Invite'}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeFavoriteFriend(f.userId)}
                          aria-label={`Remove ${f.name}`}
                          className="btn-ghost inline-flex h-8 w-8 items-center justify-center rounded-lg"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
