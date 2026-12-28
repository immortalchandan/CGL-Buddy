import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Circle,
  Download,
  Eraser,
  Grid3X3,
  Hand,
  Highlighter,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  MoreHorizontal,
  PenTool,
  Plus,
  QrCode,
  Redo2,
  Share2,
  Sparkles,
  Square,
  Star,
  Sun,
  Trash2,
  Triangle,
  Type,
  Undo2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { BoardShareModal } from '@/components/BoardQrModal';
import { WhiteboardCanvas } from '@/components/WhiteboardCanvas';
import { emitToast } from '@/components/ToastHost';
import { useWakeLock } from '@/hooks/useWakeLock';
import { setThemeColorMeta } from '@/lib/appRefresh';
import { pushCloudProgress } from '@/lib/cloudSync';
import { sendFriendRequest, sendWhiteboardInvite, useOnlineFriendsStore } from '@/lib/friendInvites';
import { renderMathText } from '@/lib/mathFormat';
import {
  BOARD_PALETTE_DARK,
  BOARD_PALETTE_LIGHT,
  HIGHLIGHTER_PALETTE,
  WhiteboardRoomClient,
  createInitialBoardState,
  detectDeviceKind,
  exportBoardPagePng,
  generateRoomCode,
  getOrCreatePeerId,
  getRecentRooms,
  getSavedPeerName,
  loadLocalBoardDraft,
  pickPeerColor,
  sanitizeRoomCode,
  saveLocalBoardDraft,
  savePeerName,
  type BoardConnectionStatus,
  type BoardElement,
  type BoardPaper,
  type BoardPeer,
  type BoardPoint,
  type BoardStateSnapshot,
  type BoardTool,
  type LiveStrokeDraft,
  type PeerCursor,
  type PeerQuestionAnswer,
  type RecentBoardEntry,
  type VanishStroke,
} from '@/lib/whiteboardSync';
import { useAppStore } from '@/store/useAppStore';

const EMPTY_FRIENDS: ReadonlyArray<{ userId: string; name: string; addedAt: number }> = [];

type UndoEntry =
  | { kind: 'add'; el: BoardElement }
  | { kind: 'update'; before: BoardElement; after: BoardElement }
  | { kind: 'delete'; els: BoardElement[] }
  | { kind: 'clear'; pageIdx: number; els: BoardElement[] };

const PAPER_ORDER: BoardPaper[] = ['grid', 'dots', 'ruled', 'axes', 'blank'];
const WIDTH_PRESETS = [3, 6, 11] as const;

export function WhiteboardPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const roomParam = sanitizeRoomCode(params.get('room'));
  const { hunterName, session } = useAppStore();
  const accountDisplayName =
    hunterName && hunterName !== 'Aspirant'
      ? hunterName
      : session?.email
        ? session.email.split('@')[0]
        : '';

  // Lobby state when no ?room= param
  const [joinCode, setJoinCode] = useState('');
  const [recentRooms, setRecentRooms] = useState<RecentBoardEntry[]>(() => getRecentRooms());

  if (!roomParam) {
    const startNewBoard = () => {
      const code = generateRoomCode();
      setParams({ room: code });
    };
    const joinExisting = (e: React.FormEvent) => {
      e.preventDefault();
      const raw = joinCode.trim();
      const urlMatch = raw.match(/[?&]room=([A-Za-z0-9]{4,12})/);
      const code = sanitizeRoomCode(urlMatch ? urlMatch[1] : raw);
      if (code.length < 4) {
        emitToast('Enter a 4–12 character room code.', 'warning');
        return;
      }
      setParams({ room: code });
    };

    return (
      <div className="flex min-h-[100dvh] flex-col" style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}>
        <header
          className="flex min-h-14 items-center justify-between border-b pb-1 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[max(0.25rem,env(safe-area-inset-top))] sm:px-6"
          style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
        >
          <button
            type="button"
            onClick={() => navigate('/')}
            className="btn-ghost inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to app
          </button>
          <span className="text-sm font-bold tracking-tight">Live Whiteboard</span>
          <span className="w-20" aria-hidden="true" />
        </header>

        <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-6 px-4 py-8 sm:px-6">
          <div className="space-y-2 text-center">
            <div
              className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-md"
              style={{ background: 'linear-gradient(135deg, #2563eb, #7c3aed)' }}
            >
              <PenTool className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
              Stylus Whiteboard &amp; Live Collab
            </h1>
            <p className="mx-auto max-w-md text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
              Write calculations on your phone with stylus while viewing the question on your laptop — or share a link so a friend can draw and explain back live.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <button
              type="button"
              onClick={startNewBoard}
              className="studio-card group flex flex-col items-start gap-2.5 p-5 text-left transition-transform hover:-translate-y-0.5"
            >
              <span
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-white"
                style={{ backgroundColor: '#2563eb' }}
              >
                <Plus className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <div className="text-base font-bold">Start New Board</div>
                <div className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                  Instant room code + QR for your phone &amp; friends. No login required.
                </div>
              </div>
              <span className="mt-auto inline-flex items-center gap-1 pt-2 text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                Create &amp; open <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </span>
            </button>

            <form
              onSubmit={joinExisting}
              className="studio-card flex flex-col justify-between gap-3 p-5"
            >
              <div>
                <span
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl"
                  style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent)' }}
                >
                  <Users className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="mt-2.5 text-base font-bold">Join Room Code</div>
                <div className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                  Paste a friend&apos;s code to see &amp; write on their board live.
                </div>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => {
                    const val = e.target.value;
                    const urlMatch = val.match(/[?&]room=([A-Za-z0-9]{4,12})/);
                    setJoinCode(urlMatch ? sanitizeRoomCode(urlMatch[1]) : sanitizeRoomCode(val));
                  }}
                  placeholder="e.g. K7M9QX"
                  aria-label="Room code"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="go"
                  className="input-studio min-w-0 flex-1 px-3 py-2 font-mono text-base font-bold tracking-widest uppercase sm:text-sm"
                />
                <button type="submit" className="btn-cta shrink-0 px-4 py-2 text-xs font-semibold">
                  Join
                </button>
              </div>
            </form>
          </div>

          {recentRooms.length > 0 && (
            <section className="studio-card space-y-2.5 p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  Recent Boards
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    localStorage.removeItem('cgl_wb_recent_v1');
                    setRecentRooms([]);
                  }}
                  className="text-[11px] font-medium hover:underline"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Clear list
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {recentRooms.map((r) => (
                  <button
                    key={r.roomId}
                    type="button"
                    onClick={() => setParams({ room: r.roomId })}
                    className="btn-subtle flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-bold tracking-wider">{r.roomId}</div>
                      <div className="truncate text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                        {r.label}
                      </div>
                    </div>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
                  </button>
                ))}
              </div>
            </section>
          )}
        </main>
      </div>
    );
  }

  return (
    <ActiveWhiteboardRoom
      roomId={roomParam}
      defaultName={accountDisplayName}
      onExit={() => {
        if (window.history.length > 1) navigate(-1);
        else navigate('/');
      }}
      onSwitchLobby={() => setParams({})}
    />
  );
}

function ActiveWhiteboardRoom({
  roomId,
  defaultName,
  onExit,
  onSwitchLobby,
}: {
  roomId: string;
  defaultName: string;
  onExit: () => void;
  onSwitchLobby: () => void;
}) {
  const navigate = useNavigate();
  const peerId = useMemo(() => getOrCreatePeerId(), []);
  const peerColor = useMemo(() => pickPeerColor(peerId), [peerId]);
  const [peerName, setPeerName] = useState(() => getSavedPeerName(defaultName));
  const customCursorEditedRef = useRef(false);

  // Keep whiteboard cursor name synced to signed-in account name unless user manually edited it here
  useEffect(() => {
    if (customCursorEditedRef.current) return;
    const acct = (defaultName || '').trim();
    if (acct && acct.toLowerCase() !== 'aspirant' && acct !== peerName) {
      setPeerName(acct.slice(0, 24));
      clientRef.current?.updatePeerMeta(acct.slice(0, 24));
    }
  }, [defaultName, peerName]);

  // Initial board state from local cache if available (new rooms inherit app dark/light theme)
  const [board, setBoard] = useState<BoardStateSnapshot>(() => {
    const cached = loadLocalBoardDraft(roomId);
    if (cached) return cached;
    const init = createInitialBoardState(roomId);
    const appTheme = useAppStore.getState().theme;
    init.theme = appTheme === 'light' || appTheme === 'sepia' ? 'paper' : 'dark';
    return init;
  });
  const boardRef = useRef(board);
  boardRef.current = board;

  const [status, setStatus] = useState<BoardConnectionStatus>('connecting');
  const [peers, setPeers] = useState<BoardPeer[]>([]);
  const [remoteDrafts, setRemoteDrafts] = useState<Record<string, LiveStrokeDraft>>({});
  const [remoteVanish, setRemoteVanish] = useState<Record<string, VanishStroke>>({});
  const [peerCursors, setPeerCursors] = useState<Record<string, PeerCursor>>({});
  // Per-question collaborative answer tracking (qKey -> peerId -> answer)
  const [peerAnswers, setPeerAnswers] = useState<Record<string, Record<string, PeerQuestionAnswer>>>({});
  const [myAnswers, setMyAnswers] = useState<Record<string, number>>({});
  const [showQSol, setShowQSol] = useState(false);
  const qShownAtRef = useRef<number>(Date.now());

  // Tool & stylus state (separate highlighter color defaulting to Apple Red #ff3b30)
  const [tool, setTool] = useState<BoardTool>('pen');
  const [inkIdx, setInkIdx] = useState(0);
  const [hlIdx, setHlIdx] = useState(0);
  const [strokeWidth, setStrokeWidth] = useState<number>(3);
  const [textSize] = useState<number>(34);
  const [vanishTtlMs, setVanishTtlMs] = useState<number>(2500);
  const [palmReject, setPalmReject] = useState<boolean>(false);
  const [stylusSeen, setStylusSeen] = useState<boolean>(false);
  const [shapesOpen, setShapesOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [inviteMenuOpen, setInviteMenuOpen] = useState(false);
  const [qCollapsed, setQCollapsed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [resetViewSignal, setResetViewSignal] = useState(0);
  const [fitContentSignal, setFitContentSignal] = useState(0);
  const [zoomStepSignal, setZoomStepSignal] = useState<{ n: number; factor: number }>({ n: 0, factor: 1 });

  // Scoped Undo / Redo (only undoes YOUR OWN edits so friends never overwrite each other)
  const undoStackRef = useRef<UndoEntry[]>([]);
  const redoStackRef = useRef<UndoEntry[]>([]);
  const [undoCount, setUndoCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);

  const clientRef = useRef<WhiteboardRoomClient | null>(null);
  const draftSaveTimerRef = useRef<number | null>(null);
  const remoteVanishClearTimerRef = useRef<number | null>(null);

  const penPalette = board.theme === 'dark' ? BOARD_PALETTE_DARK : BOARD_PALETTE_LIGHT;

  // Edge-to-edge OLED status bar match on iPhone 16 Pro Max / Android PWAs
  useEffect(() => {
    return setThemeColorMeta(board.theme === 'dark' ? '#000000' : '#e2e8f0');
  }, [board.theme]);

  // Keep phone/tablet screen awake while collaborating on whiteboard
  useWakeLock(true);
  const isHighlighter = tool === 'highlighter';
  const activePalette = isHighlighter ? HIGHLIGHTER_PALETTE : penPalette;
  const activeColorIdx = isHighlighter ? hlIdx : inkIdx;
  const activeColor = activePalette[activeColorIdx % activePalette.length];
  const curPage = board.pages[board.activePage] ?? board.pages[0];
  const curQ = curPage.question ?? null;
  const curQKey = curQ ? curQ.id || curQ.prompt.slice(0, 64) : '';
  const myChoice = curQKey ? (myAnswers[curQKey] ?? null) : null;
  const session = useAppStore((s) => s.session);
  const syncStatus = useAppStore((s) => s.syncStatus);
  const setAuthOpen = useAppStore((s) => s.setAuthOpen);
  const savedRecForQ = useAppStore((s) => (curQ?.id ? s.solvedById?.[curQ.id] : undefined));
  const favoriteFriendsRaw = useAppStore((s) => s.favoriteFriends);
  const favoriteFriends = favoriteFriendsRaw ?? EMPTY_FRIENDS;
  const onlineById = useOnlineFriendsStore((s) => s.onlineById);
  const invitableFriends = useMemo(() => {
    const myId = session?.userId ?? '';
    return favoriteFriends
      .filter((f) => f?.userId && f.userId !== myId)
      .map((f) => ({
        userId: f.userId,
        name: f.name,
        online: Boolean(onlineById[f.userId]),
      }))
      .sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
  }, [favoriteFriends, onlineById, session?.userId]);
  const removeFavoriteFriend = useAppStore((s) => s.removeFavoriteFriend);
  const curPeerAnsList = curQKey
    ? Object.values(peerAnswers[curQKey] ?? {}).filter(
        (a) => a.peerId !== peerId && peers.some((p) => p.peerId === a.peerId)
      )
    : [];

  useEffect(() => {
    setShowQSol(false);
    qShownAtRef.current = Date.now();
  }, [curQKey]);

  const handleSelectQuestionOption = (choice: number) => {
    if (!curQ || !curQKey || myChoice !== null) return;
    const sec = Math.max(0.5, (Date.now() - qShownAtRef.current) / 1000);
    const hasAnswer = typeof curQ.ans === 'number';
    const isOk = hasAnswer ? choice === curQ.ans : undefined;

    setMyAnswers((prev) => ({ ...prev, [curQKey]: choice }));
    clientRef.current?.sendQuestionAnswer({
      qKey: curQKey,
      peerId,
      name: peerName,
      color: peerColor,
      choice,
      ok: isOk,
    });

    // Save personal progress into Zustand store (cloud-synced to Supabase hunter_saves) when in Practice mode!
    if (curQ.id && hasAnswer && curQ.opts && curQ.opts.length > 0) {
      const store = useAppStore.getState();
      const correct = Boolean(isOk);
      store.recordAnswer({
        id: curQ.id,
        subject: curQ.subject || 'Quant',
        topic: curQ.topic || 'General',
        pid: curQ.pid || curQ.topic || 'General',
        q: curQ.prompt,
        opts: curQ.opts,
        ans: curQ.ans as number,
        sol: curQ.sol ?? '',
        shortcut: curQ.shortcut ?? '',
        correct,
        sec,
      });
      if ((curQ.subject || 'Quant') === 'Quant' && curQ.topic) {
        store.recordTypeSrsBatch([
          {
            subject: curQ.subject || 'Quant',
            chapter: curQ.topic,
            pattern: curQ.pid || curQ.topic,
            outcome: correct ? 'correct' : 'wrong',
            sec,
            timed: false,
          },
        ]);
      }
      // Flush immediately to Supabase hunter_saves so iPhone/Android tab switches never drop collaborator progress
      if (store.session) {
        void pushCloudProgress(true);
        emitToast(
          correct ? 'Correct! Saved to your account.' : 'Added to your Mistake Vault & synced.',
          correct ? 'success' : 'info'
        );
      } else {
        emitToast(
          correct ? 'Correct! Saved locally — sign in to sync.' : 'Saved locally — sign in to keep Mistake Vault.',
          correct ? 'success' : 'info'
        );
      }
    }
  };

  const handleRoomQuestionNav = (delta: -1 | 1) => {
    if (!curQ?.canNavigate) return;
    clientRef.current?.sendQuestionNav(delta);
    emitToast(delta > 0 ? 'Loading next question for everyone…' : 'Loading previous question…', 'info');
  };
  const isHost = !board.hostPeerId || board.hostPeerId === peerId || (peers.length > 0 && peers[0].peerId === peerId);
  const readOnly = board.lockedForGuests && !isHost;

  // Save draft debounced to localStorage
  useEffect(() => {
    if (draftSaveTimerRef.current) window.clearTimeout(draftSaveTimerRef.current);
    draftSaveTimerRef.current = window.setTimeout(() => {
      saveLocalBoardDraft(board);
    }, 350);
    return () => {
      if (draftSaveTimerRef.current) window.clearTimeout(draftSaveTimerRef.current);
    };
  }, [board]);

  // Connect to Supabase Realtime room
  useEffect(() => {
    const myPeer: BoardPeer = {
      peerId,
      userId: session?.userId,
      name: peerName,
      color: peerColor,
      device: detectDeviceKind(),
      joinedAt: Date.now(),
    };

    const client = new WhiteboardRoomClient(roomId, myPeer, {
      onStatus: setStatus,
      onPeers: (list) => {
        setPeers(list);
        const activeIds = new Set(list.map((p) => p.peerId));
        activeIds.add(peerId);
        setPeerCursors((prev) => {
          let changed = false;
          const next: Record<string, PeerCursor> = {};
          for (const [k, v] of Object.entries(prev)) {
            if (activeIds.has(k)) next[k] = v;
            else changed = true;
          }
          return changed ? next : prev;
        });
        setRemoteDrafts((prev) => {
          let changed = false;
          const next: Record<string, LiveStrokeDraft> = {};
          for (const [k, v] of Object.entries(prev)) {
            if (activeIds.has(v.authorId)) next[k] = v;
            else changed = true;
          }
          return changed ? next : prev;
        });
      },
      onPeerLeave: (leftId) => {
        setPeers((prev) => prev.filter((p) => p.peerId !== leftId));
        setPeerCursors((prev) => {
          if (!(leftId in prev)) return prev;
          const next = { ...prev };
          delete next[leftId];
          return next;
        });
        setRemoteDrafts((prev) => {
          let changed = false;
          const next: Record<string, LiveStrokeDraft> = {};
          for (const [k, v] of Object.entries(prev)) {
            if (v.authorId !== leftId) next[k] = v;
            else changed = true;
          }
          return changed ? next : prev;
        });
        setPeerAnswers((prev) => {
          let changed = false;
          const next: Record<string, Record<string, PeerQuestionAnswer>> = {};
          for (const [qk, byPeer] of Object.entries(prev)) {
            if (leftId in byPeer) {
              changed = true;
              const copy = { ...byPeer };
              delete copy[leftId];
              next[qk] = copy;
            } else {
              next[qk] = byPeer;
            }
          }
          return changed ? next : prev;
        });
      },
      onSyncRequest: () => {
        // Respond if we have any content or are the earliest peer
        const snap = boardRef.current;
        if (snap.elements.length > 0 || snap.pages.some((p) => p.question) || snap.pages.length > 1) {
          client.sendSyncState(snap);
        }
      },
      onSyncState: (snap) => {
        setBoard((prev) => {
          // Merge by element id so local strokes drawn while joining aren't wiped
          const byId = new Map<string, BoardElement>();
          for (const el of snap.elements) byId.set(el.id, el);
          for (const el of prev.elements) {
            const existing = byId.get(el.id);
            if (!existing || el.createdAt > existing.createdAt) byId.set(el.id, el);
          }
          const mergedEls = Array.from(byId.values()).sort((a, b) => a.createdAt - b.createdAt);
          return {
            ...snap,
            pages: snap.pages.length >= prev.pages.length ? snap.pages : prev.pages,
            elements: mergedEls,
            activePage: Math.min(snap.activePage, Math.max(snap.pages.length, prev.pages.length) - 1),
          };
        });
      },
      onStrokeStart: (draft) => {
        setRemoteDrafts((prev) => ({ ...prev, [draft.id]: draft }));
      },
      onStrokeChunk: (id, pts) => {
        setRemoteDrafts((prev) => {
          const cur = prev[id];
          if (!cur) return prev;
          return { ...prev, [id]: { ...cur, pts: [...cur.pts, ...pts] } };
        });
      },
      onStrokeEnd: (el) => {
        setRemoteDrafts((prev) => {
          if (!(el.id in prev)) return prev;
          const next = { ...prev };
          delete next[el.id];
          return next;
        });
        setBoard((prev) => {
          const exists = prev.elements.some((e) => e.id === el.id);
          const nextEls = exists
            ? prev.elements.map((e) => (e.id === el.id ? el : e))
            : [...prev.elements, el];
          return { ...prev, elements: nextEls, updatedAt: Date.now() };
        });
      },
      onVanishStart: (stroke) => {
        // Cancel pending group clear while peer is still actively explaining
        if (remoteVanishClearTimerRef.current) {
          window.clearTimeout(remoteVanishClearTimerRef.current);
          remoteVanishClearTimerRef.current = null;
        }
        setRemoteVanish((prev) => ({ ...prev, [stroke.id]: stroke }));
      },
      onVanishChunk: (id, pts) => {
        setRemoteVanish((prev) => {
          const cur = prev[id];
          if (!cur) return prev;
          return { ...prev, [id]: { ...cur, pts: [...cur.pts, ...pts] } };
        });
      },
      onVanishEnd: (id) => {
        setRemoteVanish((prev) => {
          const cur = prev[id];
          if (!cur) return prev;
          const endedAt = Date.now();
          const next = { ...prev, [id]: { ...cur, endedAt } };
          // Reset single group clear timer on every lift so entire explanation fades together!
          if (remoteVanishClearTimerRef.current) window.clearTimeout(remoteVanishClearTimerRef.current);
          const groupTtl = Math.max(...Object.values(next).map((s) => s.ttlMs || 2500));
          remoteVanishClearTimerRef.current = window.setTimeout(() => {
            setRemoteVanish((p) => {
              const vals = Object.values(p);
              if (vals.some((s) => s.endedAt === undefined)) return p;
              return {};
            });
          }, groupTtl + 1100);
          return next;
        });
      },
      onUpsertElement: (el) => {
        setBoard((prev) => {
          const exists = prev.elements.some((e) => e.id === el.id);
          const nextEls = exists
            ? prev.elements.map((e) => (e.id === el.id ? el : e))
            : [...prev.elements, el];
          return { ...prev, elements: nextEls, updatedAt: Date.now() };
        });
      },
      onDeleteElements: (ids) => {
        const set = new Set(ids);
        setBoard((prev) => ({
          ...prev,
          elements: prev.elements.filter((e) => !set.has(e.id)),
          updatedAt: Date.now(),
        }));
      },
      onClearPage: (pIdx) => {
        setBoard((prev) => ({
          ...prev,
          elements: prev.elements.filter((e) => e.pageIdx !== pIdx),
          updatedAt: Date.now(),
        }));
      },
      onMeta: (patch) => {
        setBoard((prev) => ({
          ...prev,
          ...patch,
          updatedAt: Date.now(),
        }));
      },
      onCursor: (cursor) => {
        setPeerCursors((prev) => ({ ...prev, [cursor.peerId]: cursor }));
      },
      onQuestionAnswer: (ans) => {
        setPeerAnswers((prev) => ({
          ...prev,
          [ans.qKey]: { ...(prev[ans.qKey] ?? {}), [ans.peerId]: ans },
        }));
      },
      onQuestionSync: ({ pageIdx, pageLabel, question, paper, switchPage }) => {
        setBoard((prev) => {
          const nextPages = [...prev.pages];
          while (nextPages.length <= pageIdx) {
            const i = nextPages.length;
            nextPages.push({
              id: `pg_${Date.now().toString(36)}_${i}`,
              label: i === pageIdx ? pageLabel : `Page ${i + 1}`,
              paper: paper ?? prev.pages[prev.activePage]?.paper ?? 'grid',
              question: null,
            });
          }
          nextPages[pageIdx] = {
            ...nextPages[pageIdx],
            label: pageLabel || nextPages[pageIdx].label,
            paper: paper ?? nextPages[pageIdx].paper,
            question,
          };
          return {
            ...prev,
            pages: nextPages,
            activePage: switchPage ? pageIdx : prev.activePage,
            updatedAt: Date.now(),
          };
        });
        if (switchPage) setQCollapsed(false);
      },
    });

    clientRef.current = client;
    return () => {
      client.destroy();
      clientRef.current = null;
    };
  }, [roomId, peerId, peerColor]);

  // Clean up stale remote cursors
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now();
      setPeerCursors((prev) => {
        let changed = false;
        const next: Record<string, PeerCursor> = {};
        for (const [k, v] of Object.entries(prev)) {
          if (now - v.updatedAt < 5000) next[k] = v;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, 2500);
    return () => window.clearInterval(id);
  }, []);

  // Track fullscreen changes
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const syncUndoState = () => {
    setUndoCount(undoStackRef.current.length);
    setRedoCount(redoStackRef.current.length);
  };

  const pushUndoEntry = (entry: UndoEntry) => {
    undoStackRef.current = [...undoStackRef.current.slice(-60), entry];
    redoStackRef.current = [];
    syncUndoState();
  };

  const handleCommitElement = useCallback((el: BoardElement, prev?: BoardElement | null) => {
    setBoard((cur) => {
      const exists = cur.elements.some((e) => e.id === el.id);
      const nextEls = exists
        ? cur.elements.map((e) => (e.id === el.id ? el : e))
        : [...cur.elements, el];
      return { ...cur, elements: nextEls, updatedAt: Date.now() };
    });
    if (prev) {
      // Collapse continuous text drag into one undo entry
      const last = undoStackRef.current[undoStackRef.current.length - 1];
      if (last && last.kind === 'update' && last.after.id === el.id) {
        last.after = el;
      } else {
        pushUndoEntry({ kind: 'update', before: prev, after: el });
      }
      clientRef.current?.sendUpsertElement(el);
    } else {
      pushUndoEntry({ kind: 'add', el });
      if (el.kind === 'stroke') {
        clientRef.current?.sendStrokeEnd(el);
      } else {
        clientRef.current?.sendUpsertElement(el);
      }
    }
  }, []);

  const handleDeleteElements = useCallback((ids: string[]) => {
    const idSet = new Set(ids);
    const removed = boardRef.current.elements.filter((e) => idSet.has(e.id));
    if (removed.length === 0) return;
    setBoard((cur) => ({
      ...cur,
      elements: cur.elements.filter((e) => !idSet.has(e.id)),
      updatedAt: Date.now(),
    }));
    pushUndoEntry({ kind: 'delete', els: removed });
    clientRef.current?.sendDeleteElements(ids);
  }, []);

  const handleUndo = useCallback(() => {
    const entry = undoStackRef.current.pop();
    if (!entry) return;
    redoStackRef.current.push(entry);
    syncUndoState();

    if (entry.kind === 'add') {
      setBoard((cur) => ({ ...cur, elements: cur.elements.filter((e) => e.id !== entry.el.id) }));
      clientRef.current?.sendDeleteElements([entry.el.id]);
    } else if (entry.kind === 'update') {
      setBoard((cur) => ({
        ...cur,
        elements: cur.elements.map((e) => (e.id === entry.before.id ? entry.before : e)),
      }));
      clientRef.current?.sendUpsertElement(entry.before);
    } else if (entry.kind === 'delete' || entry.kind === 'clear') {
      setBoard((cur) => ({
        ...cur,
        elements: [...cur.elements, ...entry.els],
      }));
      for (const el of entry.els) clientRef.current?.sendUpsertElement(el);
    }
  }, []);

  const handleRedo = useCallback(() => {
    const entry = redoStackRef.current.pop();
    if (!entry) return;
    undoStackRef.current.push(entry);
    syncUndoState();

    if (entry.kind === 'add') {
      setBoard((cur) => ({ ...cur, elements: [...cur.elements, entry.el] }));
      clientRef.current?.sendUpsertElement(entry.el);
    } else if (entry.kind === 'update') {
      setBoard((cur) => ({
        ...cur,
        elements: cur.elements.map((e) => (e.id === entry.after.id ? entry.after : e)),
      }));
      clientRef.current?.sendUpsertElement(entry.after);
    } else if (entry.kind === 'delete' || entry.kind === 'clear') {
      const ids = entry.els.map((e) => e.id);
      const set = new Set(ids);
      setBoard((cur) => ({ ...cur, elements: cur.elements.filter((e) => !set.has(e.id)) }));
      clientRef.current?.sendDeleteElements(ids);
    }
  }, []);

  // Keyboard shortcuts on laptop
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (e.key.toLowerCase() === 'p') setTool('pen');
      else if (e.key.toLowerCase() === 'e') setTool('eraser');
      else if (e.key.toLowerCase() === 'h') setTool('highlighter');
      else if (e.key.toLowerCase() === 't') setTool('text');
      else if (e.key.toLowerCase() === 'l') setTool('laser');
      else if (e.key.toLowerCase() === 'v') setTool('pan');
      else if (e.key.toLowerCase() === 'f') setFitContentSignal((n) => n + 1);
      else if ((e.ctrlKey || e.metaKey) && e.key === '0') {
        e.preventDefault();
        setResetViewSignal((n) => n + 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleUndo, handleRedo]);

  const handleClearPage = () => {
    const pIdx = board.activePage;
    const removed = board.elements.filter((e) => e.pageIdx === pIdx);
    if (removed.length === 0) return;
    pushUndoEntry({ kind: 'clear', pageIdx: pIdx, els: removed });
    setBoard((cur) => ({
      ...cur,
      elements: cur.elements.filter((e) => e.pageIdx !== pIdx),
      updatedAt: Date.now(),
    }));
    clientRef.current?.sendClearPage(pIdx);
    emitToast(`Cleared ${curPage.label}. Undo to restore.`, 'info');
  };

  const handleCyclePaper = () => {
    const nextPaper = PAPER_ORDER[(PAPER_ORDER.indexOf(curPage.paper) + 1) % PAPER_ORDER.length];
    const nextPages = board.pages.map((p, i) => (i === board.activePage ? { ...p, paper: nextPaper } : p));
    setBoard((cur) => ({ ...cur, pages: nextPages }));
    clientRef.current?.sendMeta({ pages: nextPages });
  };

  const handleToggleTheme = () => {
    const nextTheme = board.theme === 'paper' ? 'dark' : 'paper';
    setBoard((cur) => ({ ...cur, theme: nextTheme }));
    clientRef.current?.sendMeta({ theme: nextTheme });
  };

  const handleAddPage = () => {
    if (board.pages.length >= 20) return;
    const nextIdx = board.pages.length;
    const nextPages = [
      ...board.pages,
      { id: `pg_${Date.now().toString(36)}`, label: `Page ${nextIdx + 1}`, paper: curPage.paper, question: null },
    ];
    setBoard((cur) => ({ ...cur, pages: nextPages, activePage: nextIdx }));
    clientRef.current?.sendMeta({ pages: nextPages, activePage: nextIdx });
  };

  const handleSetPage = (idx: number) => {
    const clamped = Math.max(0, Math.min(board.pages.length - 1, idx));
    setBoard((cur) => ({ ...cur, activePage: clamped }));
    clientRef.current?.sendMeta({ activePage: clamped });
  };

  const handleToggleLock = () => {
    const next = !board.lockedForGuests;
    setBoard((cur) => ({ ...cur, lockedForGuests: next, hostPeerId: cur.hostPeerId ?? peerId }));
    clientRef.current?.sendMeta({ lockedForGuests: next, hostPeerId: board.hostPeerId ?? peerId });
  };

  const handleExportPng = async () => {
    const blob = await exportBoardPagePng(board, board.activePage);
    if (!blob) {
      emitToast('Could not export image.', 'warning');
      return;
    }
    const fname = `CGL-Board-${roomId}-P${board.activePage + 1}.png`;
    const file = new File([blob], fname, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] }) && detectDeviceKind() === 'phone') {
      try {
        await navigator.share({ files: [file], title: fname });
        return;
      } catch {
        // fallback to download
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fname;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    emitToast(`Saved ${fname}`, 'success');
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen?.();
    } else {
      void document.documentElement.requestFullscreen?.();
    }
  };

  const handleChangeName = (name: string) => {
    customCursorEditedRef.current = true;
    setPeerName(name);
    savePeerName(name);
    clientRef.current?.updatePeerMeta(name);
  };

  const statusColor = status === 'live' ? '#10b981' : status === 'connecting' ? '#f59e0b' : '#fb7185';
  const isShapeActive = ['line', 'arrow', 'rect', 'circle', 'triangle', 'axes'].includes(tool);

  const shapeTools: Array<{ id: BoardTool; label: string; icon: typeof Minus }> = [
    { id: 'line', label: 'Line', icon: Minus },
    { id: 'arrow', label: 'Arrow', icon: ArrowRight },
    { id: 'rect', label: 'Rect', icon: Square },
    { id: 'circle', label: 'Circle', icon: Circle },
    { id: 'triangle', label: 'Triangle', icon: Triangle },
    { id: 'axes', label: 'X/Y Axes', icon: Grid3X3 },
  ];

  const hapticTick = () => {
    try {
      navigator.vibrate?.(8);
    } catch {
      // iOS Safari silently skips vibrate
    }
  };

  return (
    <div
      className="fixed inset-0 flex flex-col overflow-hidden overscroll-none"
      style={{
        backgroundColor: board.theme === 'dark' ? '#000000' : '#e2e8f0',
        color: 'var(--text)',
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      {/* Top Compact Frosted Glass Bar — pure black OLED harmony & Dynamic Island safe areas */}
      <header
        className="z-20 flex shrink-0 touch-manipulation items-center justify-between gap-1 border-b pb-2 pl-[max(0.4rem,env(safe-area-inset-left))] pr-[max(0.4rem,env(safe-area-inset-right))] pt-[max(0.5rem,env(safe-area-inset-top))] backdrop-blur-xl sm:gap-2 sm:px-4"
        style={{
          backgroundColor: board.theme === 'dark' ? 'rgba(10, 10, 12, 0.88)' : 'rgba(255, 255, 255, 0.92)',
          borderColor: board.theme === 'dark' ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.10)',
          color: board.theme === 'dark' ? '#f8fafc' : '#0f172a',
          boxShadow: board.theme === 'dark' ? 'inset 0 -1px 0 rgba(255,255,255,0.03)' : '0 1px 12px rgba(15,23,42,0.06)',
        }}
      >
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <button
            type="button"
            onClick={onExit}
            aria-label="Back"
            className="btn-ghost inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-xl transition-transform active:scale-95 sm:h-8 sm:w-8"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-[10.5px] font-bold shadow-xs transition-transform active:scale-95 sm:gap-1.5 sm:px-2.5 sm:text-[11.5px]"
            style={{
              borderColor: board.theme === 'dark' ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.12)',
              backgroundColor: board.theme === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.04)',
            }}
            title="Show room code & QR"
          >
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full sm:h-2 sm:w-2"
              style={{
                backgroundColor: statusColor,
                boxShadow: status === 'live' ? '0 0 8px rgba(16,185,129,0.75)' : undefined,
              }}
              aria-hidden="true"
            />
            <span className="font-mono tracking-[0.04em] sm:tracking-[0.1em]">{roomId}</span>
          </button>
          <span
            className="hidden items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold sm:inline-flex"
            style={{
              borderColor: board.theme === 'dark' ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.09)',
              backgroundColor: board.theme === 'dark' ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.03)',
              color: 'var(--text-secondary)',
            }}
          >
            <Users className="h-3 w-3" aria-hidden="true" />
            {Math.max(1, peers.length)}
          </span>
        </div>

        {/* Sleek Pill Page Switcher */}
        <div
          className="flex shrink-0 items-center gap-0 rounded-full border p-0.5 sm:gap-0.5"
          style={{
            borderColor: board.theme === 'dark' ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.1)',
            backgroundColor: board.theme === 'dark' ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.03)',
          }}
        >
          <button
            type="button"
            disabled={board.activePage === 0}
            onClick={() => handleSetPage(board.activePage - 1)}
            aria-label="Previous page"
            className="btn-ghost inline-flex h-6 w-6 items-center justify-center rounded-full disabled:opacity-30 sm:h-7 sm:w-7"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <span className="min-w-[28px] text-center text-[10.5px] font-bold tabular-nums sm:min-w-[38px] sm:text-[11px]">
            {board.activePage + 1}/{board.pages.length}
          </span>
          <button
            type="button"
            disabled={board.activePage >= board.pages.length - 1}
            onClick={() => handleSetPage(board.activePage + 1)}
            aria-label="Next page"
            className="btn-ghost inline-flex h-6 w-6 items-center justify-center rounded-full disabled:opacity-30 sm:h-7 sm:w-7"
          >
            <ChevronRight className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
          </button>
          {!readOnly && (
            <button
              type="button"
              onClick={handleAddPage}
              aria-label="Add page"
              title="Add new page"
              className="btn-subtle inline-flex h-6 items-center gap-0.5 rounded-full px-1.5 text-[11px] font-semibold sm:h-7 sm:rounded-md sm:px-2"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden md:inline">Page</span>
            </button>
          )}
        </div>

        {/* Actions */}
        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
          <button
            type="button"
            onClick={handleToggleTheme}
            aria-label="Toggle board theme"
            title={board.theme === 'dark' ? 'Switch to white paper' : 'Switch to dark slate'}
            className="btn-ghost inline-flex h-7 w-7 items-center justify-center rounded-lg sm:h-8 sm:w-8"
          >
            {board.theme === 'dark' ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
          </button>
          <button
            type="button"
            onClick={() => void handleExportPng()}
            aria-label="Export PNG"
            title="Save page as PNG"
            className="btn-ghost inline-flex h-7 w-7 items-center justify-center rounded-lg sm:h-8 sm:w-8"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            className="btn-ghost hidden h-8 w-8 items-center justify-center rounded-lg sm:inline-flex"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" aria-hidden="true" /> : <Maximize2 className="h-4 w-4" aria-hidden="true" />}
          </button>
          <div className="relative">
            <button
              type="button"
              onClick={() => setInviteMenuOpen((v) => !v)}
              aria-label="Invite friends to room"
              aria-expanded={inviteMenuOpen}
              className="btn-cta inline-flex h-7 items-center gap-1.5 px-2 text-xs font-semibold sm:h-8 sm:px-3"
            >
              <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Invite</span>
            </button>
            {inviteMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setInviteMenuOpen(false)}
                  aria-hidden="true"
                />
                <div
                  className="absolute right-0 top-10 z-40 w-60 space-y-2.5 rounded-2xl border p-3 shadow-2xl backdrop-blur-xl"
                  style={{
                    backgroundColor: board.theme === 'dark' ? 'rgba(18, 18, 22, 0.96)' : 'rgba(255, 255, 255, 0.97)',
                    borderColor: board.theme === 'dark' ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.12)',
                    color: board.theme === 'dark' ? '#f8fafc' : '#0f172a',
                  }}
                >
                  {session && invitableFriends.length > 0 ? (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold">Invite a friend</span>
                        <button
                          type="button"
                          onClick={() => setInviteMenuOpen(false)}
                          aria-label="Close invite menu"
                          className="inline-flex h-5 w-5 items-center justify-center rounded opacity-70 hover:opacity-100"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                      <div className="max-h-56 space-y-1 overflow-y-auto">
                        {invitableFriends.map((f) => (
                          <button
                            key={f.userId}
                            type="button"
                            onClick={async () => {
                              const ok = await sendWhiteboardInvite({
                                toUserId: f.userId,
                                fromUserId: session.userId,
                                fromName: peerName,
                                roomId,
                                topic: curQ?.topic,
                                questionNo: curQ?.questionNo,
                              });
                              setInviteMenuOpen(false);
                              emitToast(
                                ok ? `Invited ${f.name} to room ${roomId}!` : `Could not reach ${f.name}.`,
                                ok ? 'success' : 'warning'
                              );
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left text-xs font-semibold transition-opacity hover:opacity-85"
                            style={{
                              borderColor: board.theme === 'dark' ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.10)',
                              backgroundColor: board.theme === 'dark' ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.04)',
                            }}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: f.online ? '#10b981' : '#94a3b8' }}
                                aria-hidden="true"
                              />
                              <span className="truncate">{f.name}</span>
                            </span>
                            <span className="shrink-0 text-[10.5px] font-bold" style={{ color: '#3b82f6' }}>
                              Invite
                            </span>
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setInviteMenuOpen(false);
                          setShareOpen(true);
                        }}
                        className="flex w-full items-center justify-center gap-1.5 border-t pt-2 text-[11px] font-semibold opacity-75 hover:opacity-100"
                        style={{ borderColor: board.theme === 'dark' ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.1)' }}
                      >
                        <QrCode className="h-3 w-3" aria-hidden="true" />
                        Use QR / link instead
                      </button>
                    </>
                  ) : (
                    <>
                      <div>
                        <div className="text-xs font-bold">{session ? 'No friends yet' : 'Invite to live room'}</div>
                        <p className="mt-0.5 text-[11px] opacity-70">
                          {session
                            ? 'Add friends from Roadmap Rivals for 1-tap invites, or share QR.'
                            : 'Sign in to add friends for 1-tap invites, or share QR.'}
                        </p>
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setInviteMenuOpen(false);
                            if (session) navigate('/quant-plan');
                            else setAuthOpen(true);
                          }}
                          className="btn-cta inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold"
                        >
                          <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                          {session ? 'Add Friends' : 'Sign in to Add Friends'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setInviteMenuOpen(false);
                            setShareOpen(true);
                          }}
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold"
                          style={{
                            borderColor: board.theme === 'dark' ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.14)',
                          }}
                        >
                          <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                          Show QR / Link
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            aria-label="Share QR or link"
            title="Show QR code, room link & settings"
            className="btn-ghost inline-flex h-7 w-7 items-center justify-center rounded-lg sm:h-8 sm:w-8"
          >
            <QrCode className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Optional Pinned Interactive Question Banner (synced across all room peers + updates personal progress) */}
      {curPage.question && (
        <div
          className="z-10 shrink-0 border-b px-3 py-2 text-xs"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-[10.5px] font-bold" style={{ color: 'var(--accent)' }}>
                <span>
                  {[curPage.question.subject, curPage.question.topic, curPage.question.questionNo ? `Q${curPage.question.questionNo}` : '']
                    .filter(Boolean)
                    .join(' · ') || 'Pinned Question'}
                </span>
                {typeof curPage.question.navIdx === 'number' && typeof curPage.question.navTotal === 'number' && (
                  <span
                    className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums"
                    style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                  >
                    {curPage.question.navIdx + 1}/{curPage.question.navTotal}
                  </span>
                )}
                {savedRecForQ && (
                  <span
                    className="rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                    style={{
                      backgroundColor: savedRecForQ.ok ? 'var(--success-bg)' : 'var(--danger-bg)',
                      color: savedRecForQ.ok ? 'var(--success)' : 'var(--danger)',
                    }}
                    title={session ? 'Saved to your account' : 'Saved on this device'}
                  >
                    {savedRecForQ.ok ? 'Saved ✓' : 'Saved ✗'}
                  </span>
                )}
                {!session ? (
                  <button
                    type="button"
                    onClick={() => setAuthOpen(true)}
                    className="rounded-full border px-2 py-0.5 text-[10px] font-bold hover:opacity-85"
                    style={{ borderColor: 'var(--warning)', backgroundColor: 'var(--warning-bg)', color: 'var(--warning)' }}
                    title="Sign in so your individual question progress saves across devices"
                  >
                    Guest · Sign in to save
                  </button>
                ) : (
                  <span
                    className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold"
                    style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                    title={`Saving to ${session.email} (${syncStatus})`}
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{
                        backgroundColor:
                          syncStatus === 'synced' ? '#10b981' : syncStatus === 'syncing' ? '#f59e0b' : syncStatus === 'error' ? '#ef4444' : '#94a3b8',
                      }}
                      aria-hidden="true"
                    />
                    {syncStatus === 'syncing' ? 'Saving…' : syncStatus === 'error' ? 'Retry' : 'Saved'}
                  </span>
                )}
                {curPeerAnsList.map((pa) => {
                  const isOk = pa.ok === true;
                  const isBad = pa.ok === false;
                  const matchedPeer = peers.find((p) => p.peerId === pa.peerId);
                  const canFav = Boolean(session && matchedPeer?.userId && matchedPeer.userId !== session.userId);
                  const isFav = matchedPeer?.userId
                    ? favoriteFriends.some((f) => f.userId === matchedPeer.userId)
                    : false;
                  return (
                    <span
                      key={pa.peerId}
                      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold"
                      style={{
                        borderColor: isOk ? 'var(--success)' : isBad ? 'var(--danger)' : pa.color,
                        backgroundColor: isOk ? 'var(--success-bg)' : isBad ? 'var(--danger-bg)' : 'var(--surface-2)',
                        color: isOk ? 'var(--success)' : isBad ? 'var(--danger)' : 'var(--text)',
                      }}
                    >
                      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: isOk ? 'var(--success)' : isBad ? 'var(--danger)' : pa.color }} aria-hidden="true" />
                      {pa.name}:{' '}
                      {myChoice !== null ? `${String.fromCharCode(65 + pa.choice)} · ` : ''}
                      {isOk ? '✓ Correct' : isBad ? '✗ Wrong' : 'answered'}
                      {canFav && matchedPeer?.userId && (
                        <button
                          type="button"
                          onClick={() => {
                            if (isFav) {
                              removeFavoriteFriend(matchedPeer.userId!);
                              emitToast(`Removed ${pa.name} from friends.`, 'info');
                            } else if (session) {
                              void sendFriendRequest({
                                toUserId: matchedPeer.userId!,
                                fromUserId: session.userId,
                                fromName: peerName,
                              }).then((ok) =>
                                emitToast(
                                  ok ? `Friend request sent to ${pa.name}!` : `Could not reach ${pa.name}.`,
                                  ok ? 'success' : 'warning'
                                )
                              );
                            }
                          }}
                          title={isFav ? 'Remove friend' : 'Send friend request'}
                          aria-label={isFav ? `Remove friend ${pa.name}` : `Add friend ${pa.name}`}
                          className="ml-0.5 inline-flex items-center"
                          style={{ color: isFav ? '#f59e0b' : 'var(--text-muted)' }}
                        >
                          <Star className="h-2.5 w-2.5" fill={isFav ? '#f59e0b' : 'none'} aria-hidden="true" />
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
              {!qCollapsed && (
                <>
                  <div className="mt-1 max-h-24 overflow-y-auto text-[12px] font-medium leading-snug sm:text-[13px]">
                    {renderMathText(curPage.question.prompt)}
                  </div>
                  {curPage.question.opts && curPage.question.opts.length > 0 && (
                    <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
                      {curPage.question.opts.map((o, i) => {
                        const letter = String.fromCharCode(65 + i);
                        const hasAns = typeof curPage.question?.ans === 'number';
                        const isPicked = myChoice === i;
                        const isCorrectOpt = hasAns && curPage.question?.ans === i;
                        let bg = 'var(--surface-2)';
                        let border = 'var(--border)';
                        let fg = 'var(--text)';
                        if (myChoice !== null && hasAns) {
                          if (isCorrectOpt) {
                            bg = 'var(--success-bg)';
                            border = 'var(--success)';
                            fg = 'var(--success)';
                          } else if (isPicked) {
                            bg = 'var(--danger-bg)';
                            border = 'var(--danger)';
                            fg = 'var(--danger)';
                          }
                        } else if (isPicked) {
                          bg = 'var(--accent-bg)';
                          border = 'var(--accent)';
                          fg = 'var(--accent)';
                        }
                        return (
                          <button
                            key={i}
                            type="button"
                            disabled={myChoice !== null}
                            onClick={() => handleSelectQuestionOption(i)}
                            className="flex items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-[11px] font-medium leading-tight transition-colors disabled:cursor-default"
                            style={{ backgroundColor: bg, borderColor: border, color: fg }}
                          >
                            <span className="shrink-0 font-bold">({letter})</span>
                            <span className="min-w-0 flex-1">{renderMathText(o)}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {myChoice !== null && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
                      {typeof curPage.question.ans === 'number' && (
                        <span
                          className="rounded-full px-2 py-0.5 text-[10.5px] font-bold"
                          style={{
                            backgroundColor: myChoice === curPage.question.ans ? 'var(--success-bg)' : 'var(--danger-bg)',
                            color: myChoice === curPage.question.ans ? 'var(--success)' : 'var(--danger)',
                          }}
                        >
                          {myChoice === curPage.question.ans
                            ? `✓ Correct (${String.fromCharCode(65 + myChoice)})`
                            : `✗ Wrong — Correct is (${String.fromCharCode(65 + curPage.question.ans)})`}
                        </span>
                      )}
                      {curPage.question.sol && (
                        <button
                          type="button"
                          onClick={() => setShowQSol((v) => !v)}
                          className="text-[11px] font-semibold underline"
                          style={{ color: 'var(--accent)' }}
                        >
                          {showQSol ? 'Hide solution' : 'Show solution'}
                        </button>
                      )}
                    </div>
                  )}
                  {myChoice !== null && curPage.question.sol && showQSol && (
                    <div
                      className="mt-1 max-h-24 overflow-y-auto rounded-lg border p-2 text-[11px] leading-snug"
                      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
                    >
                      {renderMathText(curPage.question.sol)}
                    </div>
                  )}
                </>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {curPage.question.canNavigate && (
                <>
                  <button
                    type="button"
                    disabled={curPage.question.navIdx === 0}
                    onClick={() => handleRoomQuestionNav(-1)}
                    className="btn-subtle inline-flex h-7 items-center gap-0.5 rounded-md px-2 text-[10.5px] font-semibold disabled:opacity-35"
                    title="Move room to previous question"
                    aria-label="Previous question"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden md:inline">Prev</span>
                  </button>
                  <button
                    type="button"
                    disabled={
                      typeof curPage.question.navIdx === 'number' &&
                      typeof curPage.question.navTotal === 'number' &&
                      curPage.question.navIdx + 1 >= curPage.question.navTotal
                    }
                    onClick={() => handleRoomQuestionNav(1)}
                    className="btn-cta inline-flex h-7 items-center gap-0.5 rounded-md px-2 text-[10.5px] font-bold disabled:opacity-35"
                    title="Move everyone to next question"
                    aria-label="Next question"
                  >
                    <span className="hidden md:inline">Next Q</span>
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setQCollapsed((v) => !v)}
                className="btn-ghost inline-flex h-6 w-6 items-center justify-center rounded"
                aria-label={qCollapsed ? 'Expand question' : 'Collapse question'}
              >
                {qCollapsed ? <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />}
              </button>
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => {
                    const nextPages = board.pages.map((p, i) => (i === board.activePage ? { ...p, question: null } : p));
                    setBoard((cur) => ({ ...cur, pages: nextPages }));
                    clientRef.current?.sendMeta({ pages: nextPages });
                  }}
                  className="btn-ghost inline-flex h-6 w-6 items-center justify-center rounded"
                  aria-label="Remove pinned question"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Read-only Guest Notice */}
      {readOnly && (
        <div
          className="z-10 flex shrink-0 items-center justify-center gap-2 border-b px-3 py-1 text-[11px] font-semibold"
          style={{ backgroundColor: 'var(--warning-bg)', borderColor: 'var(--warning-border)', color: 'var(--warning)' }}
        >
          View-only mode — host paused guest editing. Pinch/drag to pan &amp; zoom.
        </div>
      )}

      {/* Main Interactive Canvas */}
      <div className="relative min-h-0 flex-1">
        <WhiteboardCanvas
          pageIdx={board.activePage}
          paper={curPage.paper}
          theme={board.theme}
          elements={board.elements}
          remoteDrafts={remoteDrafts}
          remoteVanish={remoteVanish}
          peerCursors={peerCursors}
          tool={tool}
          color={activeColor}
          strokeWidth={strokeWidth}
          textSize={textSize}
          vanishTtlMs={vanishTtlMs}
          authorId={peerId}
          palmReject={palmReject}
          readOnly={readOnly}
          onStylusDetected={() => {
            if (!stylusSeen) {
              setStylusSeen(true);
              setPalmReject(true);
              emitToast('Stylus detected — Palm rejection turned ON.', 'info');
            }
          }}
          onStrokeStart={(draft) => clientRef.current?.sendStrokeStart(draft)}
          onStrokeChunk={(id, pts: BoardPoint[]) => clientRef.current?.sendStrokeChunk(id, pts)}
          onVanishStart={(v) => clientRef.current?.sendVanishStart(v)}
          onVanishChunk={(id, pts: BoardPoint[]) => clientRef.current?.sendVanishChunk(id, pts)}
          onVanishEnd={(id) => clientRef.current?.sendVanishEnd(id)}
          onCommitElement={handleCommitElement}
          onDeleteElements={handleDeleteElements}
          onCursor={(x, y, laser) => clientRef.current?.sendCursor(x, y, board.activePage, laser)}
          onZoomChange={setZoom}
          resetViewSignal={resetViewSignal}
          fitContentSignal={fitContentSignal}
          zoomStepSignal={zoomStepSignal}
        />

        {/* Floating Infinite Canvas Zoom & Recenter HUD — OLED frosted pill */}
        <div
          className={`absolute bottom-[calc(max(0.65rem,env(safe-area-inset-bottom))+4.35rem)] left-[max(0.625rem,env(safe-area-inset-left))] z-10 touch-manipulation items-center gap-0.5 rounded-full border p-0.5 backdrop-blur-xl xl:bottom-[max(1rem,env(safe-area-inset-bottom))] ${
            mobileMoreOpen ? 'hidden sm:flex' : 'flex'
          }`}
          style={{
            backgroundColor: board.theme === 'dark' ? 'rgba(18, 18, 22, 0.84)' : 'rgba(255, 255, 255, 0.92)',
            borderColor: board.theme === 'dark' ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.14)',
            color: board.theme === 'dark' ? '#f8fafc' : '#0f172a',
            boxShadow:
              board.theme === 'dark'
                ? 'inset 0 1px 0 rgba(255,255,255,0.1), 0 8px 24px rgba(0,0,0,0.65)'
                : '0 8px 24px rgba(15,23,42,0.12)',
          }}
          aria-label="Canvas zoom controls"
        >
          <button
            type="button"
            onClick={() => setZoomStepSignal((s) => ({ n: s.n + 1, factor: 0.8 }))}
            aria-label="Zoom out"
            title="Zoom out"
            className="btn-ghost inline-flex h-7 w-7 items-center justify-center rounded-full"
          >
            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setResetViewSignal((n) => n + 1)}
            title="Reset zoom & return to origin (0, 0)"
            className="min-w-[44px] rounded-full px-1.5 py-1 text-[10.5px] font-bold tabular-nums hover:opacity-80"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoomStepSignal((s) => ({ n: s.n + 1, factor: 1.25 }))}
            aria-label="Zoom in"
            title="Zoom in"
            className="btn-ghost inline-flex h-7 w-7 items-center justify-center rounded-full"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <span className="mx-0.5 h-4 w-[1px]" style={{ backgroundColor: 'var(--border)' }} aria-hidden="true" />
          <button
            type="button"
            onClick={() => setFitContentSignal((n) => n + 1)}
            title="Fit all strokes into view"
            className="btn-ghost inline-flex h-7 items-center rounded-full px-2 text-[10.5px] font-semibold"
          >
            Fit
          </button>
        </div>

        {/* Subtle Lobby Shortcut on Bottom-Left */}
        <button
          type="button"
          onClick={onSwitchLobby}
          className="absolute left-2.5 top-2.5 z-10 hidden items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-semibold opacity-75 transition-opacity hover:opacity-100 md:inline-flex"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
        >
          <Share2 className="h-3 w-3" aria-hidden="true" />
          Rooms
        </button>

        {/* Vanishing Explainer Pen Timer Pill (left-anchored on phones so it never touches Palm Lock) */}
        {tool === 'laser' && !readOnly && (
          <div
            className="absolute left-[max(0.625rem,env(safe-area-inset-left))] top-2.5 z-10 flex touch-manipulation items-center gap-1 rounded-full border px-2.5 py-1 shadow-md sm:left-1/2 sm:-translate-x-1/2"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'rgba(255,59,48,0.45)' }}
          >
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: '#ff3b30', boxShadow: '0 0 8px #ff3b30' }} aria-hidden="true" />
            <span className="mr-0.5 text-[10.5px] font-bold" style={{ color: '#ff3b30' }}>
              <span className="sm:hidden">Fade:</span>
              <span className="hidden sm:inline">Explainer fades:</span>
            </span>
            {[1500, 2500, 5000].map((ms) => {
              const on = vanishTtlMs === ms;
              return (
                <button
                  key={ms}
                  type="button"
                  onClick={() => setVanishTtlMs(ms)}
                  className="rounded-full px-2 py-0.5 text-[10.5px] font-bold tabular-nums transition-colors"
                  style={{
                    backgroundColor: on ? '#ff3b30' : 'var(--surface-2)',
                    color: on ? '#ffffff' : 'var(--text-secondary)',
                  }}
                >
                  {ms / 1000}s
                </button>
              );
            })}
          </div>
        )}

        {/* Palm Rejection Pill (Phone/Tablet) */}
        {!readOnly && (
          <button
            type="button"
            onClick={() => setPalmReject((v) => !v)}
            aria-pressed={palmReject}
            title="When ON: stylus draws, single finger pans screen (stops palm dots)"
            className="absolute right-2.5 top-2.5 z-10 inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10.5px] font-bold shadow-sm transition-colors"
            style={{
              backgroundColor: palmReject ? '#2563eb' : 'var(--surface)',
              borderColor: palmReject ? '#2563eb' : 'var(--border-strong)',
              color: palmReject ? '#ffffff' : 'var(--text-secondary)',
            }}
          >
            <Hand className="h-3 w-3" aria-hidden="true" />
            {palmReject ? 'Palm Lock ON' : 'Palm Lock'}
          </button>
        )}

        {/* Shape Picker Popover */}
        {shapesOpen && !readOnly && (
          <div
            className="absolute bottom-[calc(max(0.65rem,env(safe-area-inset-bottom))+8.6rem)] left-1/2 z-30 flex -translate-x-1/2 touch-manipulation items-center gap-1 rounded-2xl border p-1.5 shadow-2xl backdrop-blur-md sm:bottom-[calc(max(0.65rem,env(safe-area-inset-bottom))+4.6rem)]"
            style={{ backgroundColor: 'color-mix(in srgb, var(--surface) 94%, transparent)', borderColor: 'var(--border-strong)' }}
          >
            {shapeTools.map((sh) => {
              const active = tool === sh.id;
              return (
                <button
                  key={sh.id}
                  type="button"
                  onClick={() => {
                    setTool(sh.id);
                    setShapesOpen(false);
                    setMobileMoreOpen(false);
                  }}
                  className="inline-flex h-10 w-10 flex-col items-center justify-center rounded-xl text-[9px] font-semibold"
                  style={{
                    backgroundColor: active ? 'var(--accent-bg)' : 'transparent',
                    color: active ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                  title={sh.label}
                  aria-label={sh.label}
                >
                  <sh.icon className="h-4 w-4" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        )}

        {/* Mobile "More" Drawer (secondary tools, colors, widths, paper, redo, clear) */}
        {mobileMoreOpen && !readOnly && (
          <div
            className="absolute bottom-[calc(max(0.65rem,env(safe-area-inset-bottom))+4.35rem)] left-[max(0.75rem,env(safe-area-inset-left))] right-[max(0.75rem,env(safe-area-inset-right))] z-30 touch-manipulation space-y-3 rounded-2xl border p-3 shadow-2xl backdrop-blur-md sm:hidden"
            style={{ backgroundColor: 'color-mix(in srgb, var(--surface) 96%, transparent)', borderColor: 'var(--border-strong)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { id: 'text', label: 'Text', icon: Type },
                    { id: 'pan', label: 'Pan', icon: Hand },
                  ] as const
                ).map((t) => {
                  const active = tool === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setTool(t.id);
                        setMobileMoreOpen(false);
                      }}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold"
                      style={{
                        backgroundColor: active ? '#2563eb' : 'var(--surface-2)',
                        borderColor: active ? '#2563eb' : 'var(--border)',
                        color: active ? '#ffffff' : 'var(--text)',
                      }}
                    >
                      <t.icon className="h-3.5 w-3.5" aria-hidden="true" />
                      {t.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    setShapesOpen((v) => !v);
                    setMobileMoreOpen(false);
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold"
                  style={{
                    backgroundColor: isShapeActive ? '#2563eb' : 'var(--surface-2)',
                    borderColor: isShapeActive ? '#2563eb' : 'var(--border)',
                    color: isShapeActive ? '#ffffff' : 'var(--text)',
                  }}
                >
                  <Triangle className="h-3.5 w-3.5" aria-hidden="true" />
                  Shape
                </button>
              </div>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                aria-label="Close tools"
                className="btn-ghost inline-flex h-8 w-8 items-center justify-center rounded-lg"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {activePalette.map((c, idx) => {
                  const active = activeColorIdx === idx;
                  return (
                    <button
                      key={c}
                      type="button"
                      aria-label={`${isHighlighter ? 'Highlighter' : 'Ink'} color ${idx + 1}`}
                      onClick={() => {
                        if (isHighlighter) setHlIdx(idx);
                        else {
                          setInkIdx(idx);
                          if (tool === 'eraser' || tool === 'pan' || tool === 'laser') setTool('pen');
                        }
                      }}
                      className="h-7 w-7 rounded-full border-2 transition-transform"
                      style={{
                        backgroundColor: c,
                        borderColor: active ? (isHighlighter ? '#ff3b30' : '#2563eb') : 'var(--border-strong)',
                        transform: active ? 'scale(1.16)' : undefined,
                      }}
                    />
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-t pt-2.5" style={{ borderColor: 'var(--border)' }}>
              <div className="flex items-center gap-1.5">
                {WIDTH_PRESETS.map((w) => {
                  const active = strokeWidth === w;
                  return (
                    <button
                      key={w}
                      type="button"
                      aria-label={`Width ${w}`}
                      onClick={() => setStrokeWidth(w)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border"
                      style={{
                        borderColor: active ? '#2563eb' : 'var(--border)',
                        backgroundColor: active ? 'var(--accent-bg)' : 'var(--surface-2)',
                      }}
                    >
                      <span className="rounded-full" style={{ width: w + 4, height: w + 4, backgroundColor: 'var(--text)' }} />
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={handleCyclePaper}
                  className="btn-subtle inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold capitalize"
                >
                  <Grid3X3 className="h-3.5 w-3.5" aria-hidden="true" />
                  {curPage.paper}
                </button>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={redoCount === 0}
                  onClick={handleRedo}
                  aria-label="Redo"
                  className="btn-subtle inline-flex h-8 w-8 items-center justify-center rounded-lg disabled:opacity-35"
                >
                  <Redo2 className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleClearPage();
                    setMobileMoreOpen(false);
                  }}
                  aria-label="Clear page"
                  className="btn-subtle inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold"
                  style={{ color: 'var(--danger)' }}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Floating Apple Freeform-Style Tool Dock (Mobile quick-pill + Tablet/Laptop full capsule) */}
        {!readOnly && (
          <div className="pointer-events-none fixed inset-x-0 bottom-[max(0.65rem,env(safe-area-inset-bottom))] z-20 flex justify-center px-2">
            {/* Mobile Portrait Thumb Quick-Bar (<640px): Oversized Pen · Mark · Erase + secondary Explain / Undo / More */}
            <div
              className="pointer-events-auto flex touch-manipulation items-center gap-1 rounded-[24px] border p-1.5 backdrop-blur-2xl sm:hidden"
              style={{
                backgroundColor: board.theme === 'dark' ? 'rgba(18, 18, 22, 0.88)' : 'rgba(255, 255, 255, 0.92)',
                borderColor: board.theme === 'dark' ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.12)',
                boxShadow:
                  board.theme === 'dark'
                    ? 'inset 0 1px 0 rgba(255,255,255,0.12), 0 14px 36px rgba(0,0,0,0.72)'
                    : 'inset 0 1px 0 rgba(255,255,255,0.9), 0 14px 32px rgba(15,23,42,0.18)',
              }}
              role="toolbar"
              aria-label="Quick drawing tools"
            >
              {(
                [
                  { id: 'pen', label: 'Pen', icon: PenTool, accent: '#2563eb', primary: true },
                  { id: 'highlighter', label: 'Mark', icon: Highlighter, accent: HIGHLIGHTER_PALETTE[hlIdx % HIGHLIGHTER_PALETTE.length], primary: true },
                  { id: 'eraser', label: 'Erase', icon: Eraser, accent: '#2563eb', primary: true },
                  { id: 'laser', label: 'Explain', icon: Sparkles, accent: '#ff1900', primary: false },
                ] as const
              ).map((t) => {
                const active = tool === t.id;
                const isTint = t.id === 'laser' || t.id === 'highlighter';
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-label={t.id === 'highlighter' ? 'Highlighter' : t.label}
                    aria-pressed={active}
                    onClick={() => {
                      hapticTick();
                      setTool(t.id);
                      setShapesOpen(false);
                      setMobileMoreOpen(false);
                    }}
                    className={
                      t.primary
                        ? 'relative inline-flex h-[54px] min-w-[60px] flex-col items-center justify-center gap-0.5 rounded-[16px] border px-2 text-[10.5px] font-bold leading-none transition-all duration-150 active:scale-95'
                        : 'relative inline-flex h-[46px] min-w-[46px] flex-col items-center justify-center gap-0.5 rounded-[14px] border px-1.5 text-[9.5px] font-bold leading-none transition-all duration-150 active:scale-95'
                    }
                    style={{
                      backgroundColor: active
                        ? t.accent
                        : board.theme === 'dark'
                          ? 'rgba(255,255,255,0.06)'
                          : 'rgba(15,23,42,0.04)',
                      borderColor: active ? t.accent : 'transparent',
                      boxShadow: active ? `0 6px 18px -4px ${t.accent}aa, inset 0 1px 0 rgba(255,255,255,0.28)` : undefined,
                      color: active ? (t.accent === '#ffd60a' ? '#0f172a' : '#ffffff') : isTint ? t.accent : 'var(--text-secondary)',
                    }}
                  >
                    <t.icon className={t.primary ? 'h-[22px] w-[22px] shrink-0' : 'h-[18px] w-[18px] shrink-0'} aria-hidden="true" />
                    <span>{t.label}</span>
                    {t.id === 'pen' && !active && (
                      <span
                        className="absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full ring-1 ring-white/70"
                        style={{ backgroundColor: penPalette[inkIdx % penPalette.length] }}
                        aria-hidden="true"
                      />
                    )}
                    {t.id === 'highlighter' && !active && (
                      <span
                        className="absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full ring-1 ring-white/70"
                        style={{ backgroundColor: HIGHLIGHTER_PALETTE[hlIdx % HIGHLIGHTER_PALETTE.length] }}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
              <span className="mx-0.5 h-7 w-[1px]" style={{ backgroundColor: 'var(--border)' }} aria-hidden="true" />
              <button
                type="button"
                disabled={undoCount === 0}
                onClick={() => {
                  hapticTick();
                  handleUndo();
                }}
                aria-label="Undo"
                className="inline-flex h-11 w-10 items-center justify-center rounded-xl transition-transform active:scale-95 disabled:opacity-30"
                style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
              >
                <Undo2 className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  hapticTick();
                  setShapesOpen(false);
                  setMobileMoreOpen((v) => !v);
                }}
                aria-label="More tools and colors"
                aria-expanded={mobileMoreOpen}
                className="relative inline-flex h-11 w-10 items-center justify-center rounded-xl border transition-transform active:scale-95"
                style={{
                  backgroundColor: mobileMoreOpen ? 'var(--accent-bg)' : 'var(--surface-2)',
                  borderColor: mobileMoreOpen ? 'var(--accent)' : 'transparent',
                  color: 'var(--text)',
                }}
              >
                <MoreHorizontal className="h-[18px] w-[18px]" aria-hidden="true" />
                <span
                  className="absolute bottom-1 right-1 h-2 w-2 rounded-full ring-1 ring-white/80"
                  style={{ backgroundColor: activeColor }}
                  aria-hidden="true"
                />
              </button>
            </div>

            {/* Tablet & Laptop Centered Glass Capsule Dock (>=640px) */}
            <div
              className="pointer-events-auto hidden max-w-[96vw] items-center gap-1.5 overflow-x-auto rounded-[22px] border px-2.5 py-1.5 backdrop-blur-2xl no-scrollbar sm:flex"
              style={{
                backgroundColor: board.theme === 'dark' ? 'rgba(18, 18, 22, 0.86)' : 'rgba(255, 255, 255, 0.90)',
                borderColor: board.theme === 'dark' ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.12)',
                boxShadow:
                  board.theme === 'dark'
                    ? 'inset 0 1px 0 rgba(255,255,255,0.12), 0 14px 36px rgba(0,0,0,0.72)'
                    : 'inset 0 1px 0 rgba(255,255,255,0.9), 0 14px 32px rgba(15,23,42,0.18)',
              }}
              role="toolbar"
              aria-label="Whiteboard tools"
            >
              {/* Primary Always-At-Hand Cluster: Pen · Highlighter · Eraser · Explain */}
              <div className="flex shrink-0 items-center gap-1">
                {(
                  [
                    { id: 'pen', label: 'Pen', key: 'P', icon: PenTool, accent: '#2563eb' },
                    { id: 'highlighter', label: 'Mark', key: 'H', icon: Highlighter, accent: HIGHLIGHTER_PALETTE[hlIdx % HIGHLIGHTER_PALETTE.length] },
                    { id: 'eraser', label: 'Erase', key: 'E', icon: Eraser, accent: '#2563eb' },
                    { id: 'laser', label: 'Explain', key: 'L', icon: Sparkles, accent: '#ff3b30' },
                  ] as const
                ).map((t) => {
                  const active = tool === t.id;
                  const isTint = t.id === 'laser' || t.id === 'highlighter';
                  return (
                    <button
                      key={t.id}
                      type="button"
                      title={`${t.label} (${t.key})`}
                      aria-label={t.label}
                      aria-pressed={active}
                      onClick={() => {
                        setTool(t.id);
                        setShapesOpen(false);
                      }}
                      className="inline-flex h-10 min-w-[40px] items-center justify-center gap-1.5 rounded-xl border px-2.5 text-[11.5px] font-bold transition-transform active:scale-95"
                      style={{
                        backgroundColor: active ? t.accent : 'var(--surface-2)',
                        borderColor: active ? t.accent : 'transparent',
                        color: active ? (t.accent === '#ffd60a' ? '#0f172a' : '#ffffff') : isTint ? t.accent : 'var(--text-secondary)',
                      }}
                    >
                      <t.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="hidden lg:inline">{t.label}</span>
                    </button>
                  );
                })}
              </div>

              <span className="mx-0.5 h-6 w-[1px] shrink-0" style={{ backgroundColor: 'var(--border)' }} aria-hidden="true" />

              {/* Secondary Tools: Text · Shape · Pan */}
              <div className="flex shrink-0 items-center gap-1">
                {(
                  [
                    { id: 'text', label: 'Text', key: 'T', icon: Type },
                    { id: 'pan', label: 'Pan', key: 'V / Space', icon: Hand },
                  ] as const
                ).map((t) => {
                  const active = tool === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      title={`${t.label} (${t.key})`}
                      aria-label={t.label}
                      aria-pressed={active}
                      onClick={() => {
                        setTool(t.id);
                        setShapesOpen(false);
                      }}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-xl border transition-colors"
                      style={{
                        backgroundColor: active ? '#2563eb' : 'transparent',
                        borderColor: active ? '#2563eb' : 'transparent',
                        color: active ? '#ffffff' : 'var(--text-secondary)',
                      }}
                    >
                      <t.icon className="h-4 w-4" aria-hidden="true" />
                    </button>
                  );
                })}
                <button
                  type="button"
                  title="Shapes (Line, Arrow, Rect, Circle, Triangle, Axes)"
                  aria-label="Shapes"
                  aria-pressed={isShapeActive || shapesOpen}
                  onClick={() => setShapesOpen((v) => !v)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl border"
                  style={{
                    backgroundColor: isShapeActive || shapesOpen ? '#2563eb' : 'transparent',
                    borderColor: isShapeActive || shapesOpen ? '#2563eb' : 'transparent',
                    color: isShapeActive || shapesOpen ? '#ffffff' : 'var(--text-secondary)',
                  }}
                >
                  <Triangle className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <span className="mx-0.5 h-6 w-[1px] shrink-0" style={{ backgroundColor: 'var(--border)' }} aria-hidden="true" />

              {/* Context-aware Palette (Apple vibrant highlighter colors when Mark active!) & Widths */}
              <div className="flex shrink-0 items-center gap-1.5">
                {activePalette.map((c, idx) => {
                  const active = activeColorIdx === idx && tool !== 'eraser' && tool !== 'pan';
                  return (
                    <button
                      key={c}
                      type="button"
                      aria-label={`${isHighlighter ? 'Highlighter' : 'Ink'} color ${idx + 1}`}
                      onClick={() => {
                        if (isHighlighter) {
                          setHlIdx(idx);
                        } else {
                          setInkIdx(idx);
                          if (tool === 'eraser' || tool === 'pan' || tool === 'laser') setTool('pen');
                        }
                      }}
                      className="h-6 w-6 rounded-full border-2 transition-transform"
                      style={{
                        backgroundColor: c,
                        borderColor: active ? (isHighlighter ? '#ff3b30' : '#2563eb') : 'var(--border-strong)',
                        transform: active ? 'scale(1.18)' : undefined,
                      }}
                    />
                  );
                })}
                <span className="mx-0.5 h-5 w-[1px]" style={{ backgroundColor: 'var(--border)' }} aria-hidden="true" />
                {WIDTH_PRESETS.map((w) => {
                  const active = strokeWidth === w;
                  return (
                    <button
                      key={w}
                      type="button"
                      aria-label={`Stroke width ${w}`}
                      onClick={() => setStrokeWidth(w)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border"
                      style={{
                        borderColor: active ? '#2563eb' : 'transparent',
                        backgroundColor: active ? 'var(--accent-bg)' : 'transparent',
                      }}
                    >
                      <span className="rounded-full" style={{ width: w + 4, height: w + 4, backgroundColor: 'var(--text)' }} />
                    </button>
                  );
                })}
              </div>

              <span className="mx-0.5 h-6 w-[1px] shrink-0" style={{ backgroundColor: 'var(--border)' }} aria-hidden="true" />

              {/* Paper / Undo / Redo / Clear */}
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={handleCyclePaper}
                  title="Cycle paper grid"
                  className="btn-subtle inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[10.5px] font-semibold capitalize"
                >
                  <Grid3X3 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden xl:inline">{curPage.paper}</span>
                </button>
                <button
                  type="button"
                  disabled={undoCount === 0}
                  onClick={handleUndo}
                  title="Undo (Ctrl+Z)"
                  aria-label="Undo"
                  className="btn-subtle inline-flex h-8 w-8 items-center justify-center rounded-lg disabled:opacity-35"
                >
                  <Undo2 className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={redoCount === 0}
                  onClick={handleRedo}
                  title="Redo (Ctrl+Shift+Z)"
                  aria-label="Redo"
                  className="btn-subtle inline-flex h-8 w-8 items-center justify-center rounded-lg disabled:opacity-35"
                >
                  <Redo2 className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={handleClearPage}
                  title="Clear page"
                  aria-label="Clear page"
                  className="btn-subtle inline-flex h-8 w-8 items-center justify-center rounded-lg"
                  style={{ color: 'var(--danger)' }}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <BoardShareModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        roomId={roomId}
        peers={peers}
        lockedForGuests={board.lockedForGuests}
        isHost={isHost}
        onToggleLock={handleToggleLock}
        peerName={peerName}
        onChangeName={handleChangeName}
        topic={curQ?.topic}
        questionNo={curQ?.questionNo}
      />
    </div>
  );
}
