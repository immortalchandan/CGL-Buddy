import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  Copy,
  Download,
  Eraser,
  ExternalLink,
  Hand,
  Highlighter,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  PenTool,
  QrCode,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { QrCodeImage } from '@/components/BoardQrModal';
import { emitToast } from '@/components/ToastHost';
import { WhiteboardCanvas } from '@/components/WhiteboardCanvas';
import { hapticTap, setThemeColorMeta } from '@/lib/appRefresh';
import { sendWhiteboardInvite, useOnlineFriendsStore } from '@/lib/friendInvites';
import {
  HIGHLIGHTER_PALETTE,
  WhiteboardRoomClient,
  buildBoardUrl,
  createInitialBoardState,
  detectDeviceKind,
  exportBoardPagePng,
  generateRoomCode,
  getOrCreatePeerId,
  getSavedPeerName,
  pickPeerColor,
  type BoardConnectionStatus,
  type BoardElement,
  type BoardPaper,
  type BoardPeer,
  type BoardPoint,
  type BoardQuestion,
  type BoardStateSnapshot,
  type BoardTool,
  type LiveStrokeDraft,
  type PeerCursor,
  type PeerQuestionAnswer,
  type VanishStroke,
} from '@/lib/whiteboardSync';
import { useAppStore } from '@/store/useAppStore';

const EMPTY_FRIENDS: ReadonlyArray<{ userId: string; name: string; addedAt: number }> = [];

type SheetMode = 'draw' | 'type' | 'live';
type PaperStyle = 'grid' | 'dots' | 'blank';

interface RoughSheetProps {
  open: boolean;
  onClose: () => void;
  /** Pass true inside the light-themed CBT exam simulator (Eduquity / TCS iON). */
  forceLight?: boolean;
  /** Optional label so scratch context is clear. */
  contextLabel?: string;
  /** Optional current question snapshot to push to paired phone / friend whiteboard (NEVER include answers inside CBT). */
  questionSnapshot?: BoardQuestion | null;
  /** Optional callback triggered when any peer in the room taps Prev/Next Q. */
  onQuestionNav?: (delta: -1 | 1) => void;
  /** Host's selected option index (0-based) so peers see host answered without spoiling. */
  hostPickedChoice?: number | null;
  /** Direct 1-tap friend invite trigger from question header bar (creates/reuses live room & sends Q immediately). */
  externalInvite?: { seq: number; userId: string; name: string } | null;
}

const PEN_WIDTHS = [2, 4, 7] as const;
const LIGHT_INKS = ['#0f172a', '#1d4ed8', '#dc2626', '#059669'] as const;
const DARK_INKS = ['#f8fafc', '#818cf8', '#fb7185', '#34d399'] as const;

export function RoughSheet({
  open,
  onClose,
  forceLight = false,
  contextLabel = 'Scratchpad',
  questionSnapshot = null,
  onQuestionNav,
  hostPickedChoice = null,
  externalInvite = null,
}: RoughSheetProps) {
  const navigate = useNavigate();
  const { hunterName } = useAppStore();
  const session = useAppStore((s) => s.session);
  const setAuthOpen = useAppStore((s) => s.setAuthOpen);
  const favoriteFriendsRaw = useAppStore((s) => s.favoriteFriends);
  const favoriteFriends = favoriteFriendsRaw ?? EMPTY_FRIENDS;
  const onlineById = useOnlineFriendsStore((s) => s.onlineById);
  // Strictly friends-only direct invite list (no strangers from public presence lobby!)
  const invitableFriends = useMemo(() => {
    const myId = session?.userId ?? '';
    return favoriteFriends
      .filter((f) => f?.userId && f.userId !== myId)
      .map((f) => ({
        userId: f.userId,
        name: f.name,
        online: Boolean(onlineById[f.userId]),
        fav: true,
      }))
      .sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
  }, [favoriteFriends, onlineById, session?.userId]);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [mode, setMode] = useState<SheetMode>('draw');
  const [paper, setPaper] = useState<PaperStyle>('grid');
  const [expanded, setExpanded] = useState(false);
  const [peek, setPeek] = useState(false);
  const [inkIdx, setInkIdx] = useState(0);
  const [penWidth, setPenWidth] = useState<number>(3);
  const [notes, setNotes] = useState('');

  // Infinite vector canvas state for local Draw mode (never distorts on expand/collapse!)
  const [localElements, setLocalElements] = useState<BoardElement[]>([]);
  const [localTool, setLocalTool] = useState<BoardTool>('pen');
  const [localHlIdx, setLocalHlIdx] = useState(0);
  const [localFitSignal, setLocalFitSignal] = useState(0);
  const [localResetSignal, setLocalResetSignal] = useState(0);
  const [localZoom, setLocalZoom] = useState(1);
  const [drawMoreOpen, setDrawMoreOpen] = useState(false);
  const localElementsRef = useRef<BoardElement[]>([]);
  localElementsRef.current = localElements;
  const localUndoRef = useRef<Array<{ kind: 'add'; el: BoardElement } | { kind: 'del'; els: BoardElement[] }>>([]);
  const [undoCount, setUndoCount] = useState(0);

  // Live phone-mirror whiteboard state (lazy-initialized only when user taps "Phone")
  const [liveRoomId, setLiveRoomId] = useState<string>('');
  const [qrOpen, setQrOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [liveStatus, setLiveStatus] = useState<BoardConnectionStatus>('connecting');
  const [livePeers, setLivePeers] = useState<BoardPeer[]>([]);
  const [liveBoard, setLiveBoard] = useState<BoardStateSnapshot | null>(null);
  const [remoteDrafts, setRemoteDrafts] = useState<Record<string, LiveStrokeDraft>>({});
  const [remoteVanish, setRemoteVanish] = useState<Record<string, VanishStroke>>({});
  const [peerCursors, setPeerCursors] = useState<Record<string, PeerCursor>>({});
  const [livePeerAnswers, setLivePeerAnswers] = useState<Record<string, Record<string, PeerQuestionAnswer>>>({});
  const [liveTool, setLiveTool] = useState<BoardTool>('pen');
  const [liveHlIdx, setLiveHlIdx] = useState(0);
  const [liveFitSignal, setLiveFitSignal] = useState(0);
  const liveUndoRef = useRef<BoardElement[]>([]);
  const [liveUndoCount, setLiveUndoCount] = useState(0);

  const liveBoardRef = useRef<BoardStateSnapshot | null>(null);
  liveBoardRef.current = liveBoard;
  const onQuestionNavRef = useRef(onQuestionNav);
  onQuestionNavRef.current = onQuestionNav;
  const questionSnapshotRef = useRef(questionSnapshot);
  questionSnapshotRef.current = questionSnapshot;
  const lastSyncedQKeyRef = useRef<string>('');
  const prevSoloQKeyRef = useRef<string>('');
  const handledExternalInviteSeqRef = useRef<number>(0);
  const liveClientRef = useRef<WhiteboardRoomClient | null>(null);
  const remoteVanishClearTimerRef = useRef<number | null>(null);
  const peerId = useMemo(() => getOrCreatePeerId(), []);
  const peerColor = useMemo(() => pickPeerColor(peerId), [peerId]);

  const prevOpenRef = useRef<boolean>(false);

  const isLightTheme =
    forceLight ||
    (typeof document !== 'undefined' &&
      (document.documentElement.getAttribute('data-theme') === 'light' ||
        document.documentElement.getAttribute('data-theme') === 'sepia'));

  const inks = isLightTheme ? LIGHT_INKS : DARK_INKS;

  // Default straight to Pen whenever Rough Sheet opens (never leaves user stuck on Eraser or Type!)
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setLocalTool('pen');
      setLiveTool('pen');
      setDrawMoreOpen(false);
      if (!externalInvite) {
        const hasRemotePeer = livePeers.some((p) => p.peerId !== peerId);
        setMode(hasRemotePeer ? 'live' : 'draw');
      }
    }
    prevOpenRef.current = open;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Match iOS status bar to pure black OLED canvas when expanded in dark mode
  useEffect(() => {
    if (!open || !expanded || isLightTheme) return;
    return setThemeColorMeta('#000000');
  }, [open, expanded, isLightTheme]);

  // Export/share local rough work as crisp PNG (iOS share sheet when available, else download)
  const handleExportLocalPng = useCallback(async () => {
    if (localElementsRef.current.length === 0) {
      emitToast('Write something on the rough sheet first.', 'info');
      return;
    }
    const snap = createInitialBoardState('ROUGH');
    snap.theme = isLightTheme ? 'paper' : 'dark';
    snap.pages[0].paper = paper as BoardPaper;
    snap.pages[0].question = questionSnapshot;
    snap.elements = localElementsRef.current;
    const blob = await exportBoardPagePng(snap, 0);
    if (!blob) {
      emitToast('Could not export image.', 'warning');
      return;
    }
    const fileName = `cgl-rough-${questionSnapshot?.questionNo ? `q${questionSnapshot.questionNo}` : Date.now()}.png`;
    try {
      const file = new File([blob], fileName, { type: 'image/png' });
      const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean; share?: (d: { files: File[]; title?: string }) => Promise<void> };
      if (nav.canShare?.({ files: [file] }) && nav.share) {
        await nav.share({ files: [file], title: 'CGL-Buddy Rough Work' });
        return;
      }
    } catch {
      // user cancelled share sheet or unsupported — fall back to direct download
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    emitToast('Saved rough work PNG.', 'success');
  }, [isLightTheme, paper, questionSnapshot]);

  // Auto-clear local Rough Sheet when moving to the next question while solving solo
  const activeQKey = questionSnapshot ? questionSnapshot.id || questionSnapshot.prompt.slice(0, 64) : '';
  useEffect(() => {
    if (!activeQKey) return;
    if (prevSoloQKeyRef.current && prevSoloQKeyRef.current !== activeQKey) {
      const hasRemotePeer = Boolean(liveRoomId && livePeers.some((p) => p.peerId !== peerId));
      if (!hasRemotePeer) {
        setLocalElements([]);
        localUndoRef.current = [];
        setUndoCount(0);
        setNotes('');
        setLocalResetSignal((n) => n + 1);
      }
    }
    prevSoloQKeyRef.current = activeQKey;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeQKey]);

  // Connect live room when activated (carries over local rough strokes so nothing is lost!)
  useEffect(() => {
    if (!liveRoomId) return;
    const init = createInitialBoardState(liveRoomId);
    init.theme = isLightTheme ? 'paper' : 'dark';
    init.hostPeerId = peerId;
    init.pages[0].paper = paper;
    if (localElementsRef.current.length > 0) {
      init.elements = [...localElementsRef.current];
    }
    if (questionSnapshot) {
      init.pages[0].question = questionSnapshot;
    }
    setLiveBoard(init);

    const client = new WhiteboardRoomClient(
      liveRoomId,
      {
        peerId,
        userId: session?.userId,
        name: getSavedPeerName(hunterName),
        color: peerColor,
        device: detectDeviceKind(),
        joinedAt: Date.now(),
      },
      {
        onStatus: (st) => {
          setLiveStatus(st);
          // Re-push active question as soon as socket connects so room peers never miss it
          if (st === 'live') {
            window.setTimeout(() => {
              const snap = liveBoardRef.current;
              const q = questionSnapshotRef.current;
              if (!snap || !q) return;
              const pg = snap.pages[snap.activePage] ?? snap.pages[0];
              client.sendQuestionSync({
                pageIdx: snap.activePage,
                pageLabel: pg?.label || `Page ${snap.activePage + 1}`,
                question: q,
                paper: pg?.paper,
                switchPage: true,
              });
            }, 180);
          }
        },
        onPeers: (list) => {
          setLivePeers(list);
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
          setLivePeers((prev) => prev.filter((p) => p.peerId !== leftId));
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
          setLivePeerAnswers((prev) => {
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
          const snap = liveBoardRef.current;
          if (snap) client.sendSyncState(snap);
          const q = questionSnapshotRef.current;
          if (snap && q) {
            const pg = snap.pages[snap.activePage] ?? snap.pages[0];
            client.sendQuestionSync({
              pageIdx: snap.activePage,
              pageLabel: pg?.label || `Page ${snap.activePage + 1}`,
              question: q,
              paper: pg?.paper,
              switchPage: true,
            });
          }
        },
        onSyncState: (snap) => {
          setLiveBoard((prev) => {
            if (!prev) return snap;
            const byId = new Map<string, BoardElement>();
            for (const el of snap.elements) byId.set(el.id, el);
            for (const el of prev.elements) byId.set(el.id, el);
            return { ...snap, elements: Array.from(byId.values()) };
          });
        },
        onStrokeStart: (draft) => setRemoteDrafts((p) => ({ ...p, [draft.id]: draft })),
        onStrokeChunk: (id, pts) =>
          setRemoteDrafts((p) => {
            const c = p[id];
            return c ? { ...p, [id]: { ...c, pts: [...c.pts, ...pts] } } : p;
          }),
        onStrokeEnd: (el) => {
          setRemoteDrafts((p) => {
            if (!(el.id in p)) return p;
            const n = { ...p };
            delete n[el.id];
            return n;
          });
          setLiveBoard((prev) =>
            prev
              ? {
                  ...prev,
                  elements: prev.elements.some((e) => e.id === el.id)
                    ? prev.elements.map((e) => (e.id === el.id ? el : e))
                    : [...prev.elements, el],
                }
              : prev
          );
        },
        onVanishStart: (v) => {
          if (remoteVanishClearTimerRef.current) {
            window.clearTimeout(remoteVanishClearTimerRef.current);
            remoteVanishClearTimerRef.current = null;
          }
          setRemoteVanish((p) => ({ ...p, [v.id]: v }));
        },
        onVanishChunk: (id, pts) =>
          setRemoteVanish((p) => {
            const c = p[id];
            return c ? { ...p, [id]: { ...c, pts: [...c.pts, ...pts] } } : p;
          }),
        onVanishEnd: (id) =>
          setRemoteVanish((p) => {
            const c = p[id];
            if (!c) return p;
            const next = { ...p, [id]: { ...c, endedAt: Date.now() } };
            if (remoteVanishClearTimerRef.current) window.clearTimeout(remoteVanishClearTimerRef.current);
            const groupTtl = Math.max(...Object.values(next).map((s) => s.ttlMs || 2500));
            remoteVanishClearTimerRef.current = window.setTimeout(() => {
              setRemoteVanish((cur) => {
                if (Object.values(cur).some((s) => s.endedAt === undefined)) return cur;
                return {};
              });
            }, groupTtl + 1100);
            return next;
          }),
        onUpsertElement: (el) => {
          setLiveBoard((prev) =>
            prev
              ? {
                  ...prev,
                  elements: prev.elements.some((e) => e.id === el.id)
                    ? prev.elements.map((e) => (e.id === el.id ? el : e))
                    : [...prev.elements, el],
                }
              : prev
          );
        },
        onDeleteElements: (ids) => {
          const set = new Set(ids);
          setLiveBoard((prev) =>
            prev ? { ...prev, elements: prev.elements.filter((e) => !set.has(e.id)) } : prev
          );
        },
        onClearPage: (pIdx) => {
          setLiveBoard((prev) =>
            prev ? { ...prev, elements: prev.elements.filter((e) => e.pageIdx !== pIdx) } : prev
          );
        },
        onMeta: (patch) => {
          setLiveBoard((prev) => (prev ? { ...prev, ...patch } : prev));
        },
        onCursor: (cursor) => setPeerCursors((p) => ({ ...p, [cursor.peerId]: cursor })),
        onQuestionAnswer: (ans) => {
          setLivePeerAnswers((prev) => ({
            ...prev,
            [ans.qKey]: { ...(prev[ans.qKey] ?? {}), [ans.peerId]: ans },
          }));
        },
        onQuestionNav: (delta) => {
          onQuestionNavRef.current?.(delta);
        },
      }
    );

    liveClientRef.current = client;
    return () => {
      client.destroy();
      liveClientRef.current = null;
      setLivePeers([]);
      setPeerCursors({});
      setRemoteDrafts({});
      setRemoteVanish({});
      setLivePeerAnswers({});
    };
    // Intentionally connect once per roomId
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveRoomId]);

  const startLivePairing = () => {
    setDrawMoreOpen(false);
    setQrOpen(false);
    setMode('live');
    if (!liveRoomId) {
      setLiveRoomId(generateRoomCode());
    }
    // Always open straight to friend picker when friends exist (no forced QR/Link clutter);
    // when no friends exist, the clean inline prompt offers Add Friends or Show QR.
    setInviteOpen(!livePeers.some((p) => p.peerId !== peerId));
  };

  const pushCurrentQuestion = useCallback(() => {
    if (!questionSnapshot || !liveBoardRef.current || !liveClientRef.current) return;
    const cur = liveBoardRef.current;
    const qKey = questionSnapshot.id || questionSnapshot.prompt.slice(0, 64);
    lastSyncedQKeyRef.current = qKey;

    // If another page already holds this exact question, jump straight to it (preserves everyone's ink!)
    const existingIdx = cur.pages.findIndex((p) => {
      const pk = p.question ? p.question.id || p.question.prompt.slice(0, 64) : '';
      return pk === qKey;
    });
    if (existingIdx >= 0) {
      const nextPages = cur.pages.map((p, i) => (i === existingIdx ? { ...p, question: questionSnapshot } : p));
      const next = { ...cur, pages: nextPages, activePage: existingIdx };
      liveBoardRef.current = next;
      setLiveBoard(next);
      liveClientRef.current.sendQuestionSync({
        pageIdx: existingIdx,
        pageLabel: nextPages[existingIdx].label,
        question: questionSnapshot,
        paper: nextPages[existingIdx].paper,
        switchPage: true,
      });
      return;
    }

    const activePg = cur.pages[cur.activePage] ?? cur.pages[0];
    const hasStrokesOnActive = cur.elements.some((e) => e.pageIdx === cur.activePage);
    if (!activePg.question || !hasStrokesOnActive || cur.pages.length >= 20) {
      const nextPages = cur.pages.map((p, i) =>
        i === cur.activePage ? { ...p, question: questionSnapshot } : p
      );
      const next = { ...cur, pages: nextPages };
      liveBoardRef.current = next;
      setLiveBoard(next);
      liveClientRef.current.sendQuestionSync({
        pageIdx: cur.activePage,
        pageLabel: activePg.label,
        question: questionSnapshot,
        paper: activePg.paper,
        switchPage: true,
      });
    } else {
      // Auto-create a fresh clean page for the new question so previous question's rough work stays intact
      const nextIdx = cur.pages.length;
      const newLabel = `Q${questionSnapshot.questionNo ?? nextIdx + 1}`;
      const nextPages = [
        ...cur.pages,
        {
          id: `pg_${Date.now().toString(36)}`,
          label: newLabel,
          paper: activePg.paper,
          question: questionSnapshot,
        },
      ];
      const next = { ...cur, pages: nextPages, activePage: nextIdx };
      liveBoardRef.current = next;
      setLiveBoard(next);
      liveClientRef.current.sendQuestionSync({
        pageIdx: nextIdx,
        pageLabel: newLabel,
        question: questionSnapshot,
        paper: activePg.paper,
        switchPage: true,
      });
    }
  }, [questionSnapshot]);

  // Auto-sync question whenever host advances Next / Prev while paired with a live room
  const liveBoardReady = liveBoard !== null;
  useEffect(() => {
    if (!liveRoomId || !liveBoardReady || !questionSnapshot || !liveClientRef.current) return;
    const qKey = questionSnapshot.id || questionSnapshot.prompt.slice(0, 64);
    if (lastSyncedQKeyRef.current === qKey) return;
    pushCurrentQuestion();
  }, [liveRoomId, liveBoardReady, questionSnapshot, pushCurrentQuestion]);

  // Broadcast host's own option selection so peers in the room see live progress status
  useEffect(() => {
    if (!liveRoomId || !liveClientRef.current || !questionSnapshot || hostPickedChoice === null || hostPickedChoice === undefined) return;
    const qKey = questionSnapshot.id || questionSnapshot.prompt.slice(0, 64);
    liveClientRef.current.sendQuestionAnswer({
      qKey,
      peerId,
      name: getSavedPeerName(hunterName),
      color: peerColor,
      choice: hostPickedChoice,
      ok: typeof questionSnapshot.ans === 'number' ? hostPickedChoice === questionSnapshot.ans : undefined,
    });
  }, [liveRoomId, questionSnapshot, hostPickedChoice, peerId, hunterName, peerColor]);

  // Handle direct 1-tap friend invite fired from the Question header bar
  useEffect(() => {
    if (!externalInvite || externalInvite.seq === handledExternalInviteSeqRef.current) return;
    if (!session?.userId) return;
    handledExternalInviteSeqRef.current = externalInvite.seq;
    setMode('live');
    setQrOpen(false);
    const room = liveRoomId || generateRoomCode();
    if (!liveRoomId) setLiveRoomId(room);
    void sendWhiteboardInvite({
      toUserId: externalInvite.userId,
      fromUserId: session.userId,
      fromName: getSavedPeerName(hunterName),
      roomId: room,
      topic: questionSnapshotRef.current?.topic,
      questionNo: questionSnapshotRef.current?.questionNo,
    }).then((ok) => {
      emitToast(
        ok
          ? `Invited ${externalInvite.name} to Q${questionSnapshotRef.current?.questionNo ?? ''}!`
          : `Could not reach ${externalInvite.name}.`,
        ok ? 'success' : 'warning'
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalInvite?.seq]);

  const copyLiveLink = async () => {
    if (!liveRoomId) return;
    const url = buildBoardUrl(liveRoomId);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1600);
    } catch {
      window.prompt('Copy board link:', url);
    }
  };

  // Close cleanly on Escape without triggering parent hotkeys
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (qrOpen) {
          setQrOpen(false);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, qrOpen, onClose]);

  const handleLocalCommit = useCallback((el: BoardElement) => {
    setLocalElements((prev) => {
      const exists = prev.some((e) => e.id === el.id);
      return exists ? prev.map((e) => (e.id === el.id ? el : e)) : [...prev, el];
    });
    localUndoRef.current = [...localUndoRef.current.slice(-60), { kind: 'add', el }];
    setUndoCount(localUndoRef.current.length);
  }, []);

  const handleLocalDelete = useCallback((ids: string[]) => {
    const idSet = new Set(ids);
    const removed = localElementsRef.current.filter((e) => idSet.has(e.id));
    if (removed.length === 0) return;
    setLocalElements((prev) => prev.filter((e) => !idSet.has(e.id)));
    localUndoRef.current = [...localUndoRef.current.slice(-60), { kind: 'del', els: removed }];
    setUndoCount(localUndoRef.current.length);
  }, []);

  const handleUndo = () => {
    const last = localUndoRef.current.pop();
    setUndoCount(localUndoRef.current.length);
    if (!last) return;
    if (last.kind === 'add') {
      setLocalElements((prev) => prev.filter((e) => e.id !== last.el.id));
    } else {
      setLocalElements((prev) => [...prev, ...last.els]);
    }
  };

  const handleClear = () => {
    if (mode === 'type') {
      if (!notes) return;
      setNotes('');
      return;
    }
    if (mode === 'live' && liveBoard && liveClientRef.current) {
      const pIdx = liveBoard.activePage;
      setLiveBoard({
        ...liveBoard,
        elements: liveBoard.elements.filter((e) => e.pageIdx !== pIdx),
      });
      liveClientRef.current.sendClearPage(pIdx);
      return;
    }
    if (localElementsRef.current.length === 0) return;
    localUndoRef.current = [...localUndoRef.current.slice(-60), { kind: 'del', els: [...localElementsRef.current] }];
    setUndoCount(localUndoRef.current.length);
    setLocalElements([]);
  };

  // Escape closes popovers first, then closes the Rough Sheet cleanly without exiting Practice
  useEffect(() => {
    if (!open) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (drawMoreOpen) setDrawMoreOpen(false);
      else if (inviteOpen) setInviteOpen(false);
      else if (qrOpen) setQrOpen(false);
      else onClose();
    };
    window.addEventListener('keydown', onEsc, true);
    return () => window.removeEventListener('keydown', onEsc, true);
  }, [open, drawMoreOpen, inviteOpen, qrOpen, onClose]);

  if (!open) return null;

  const surfaceBg = forceLight
    ? peek
      ? 'rgba(255, 255, 255, 0.86)'
      : '#ffffff'
    : peek
      ? 'color-mix(in srgb, var(--surface) 84%, transparent)'
      : 'var(--surface)';

  const borderCol = forceLight ? '#cbd5e1' : 'var(--border-strong)';
  const textCol = forceLight ? '#0f172a' : 'var(--text)';
  const mutedCol = forceLight ? '#475569' : 'var(--text-muted)';
  const chipBg = forceLight ? '#f1f5f9' : 'var(--surface-2)';
  const activeBg = forceLight ? '#1d4ed8' : 'var(--accent)';
  const liveUrl = liveRoomId ? buildBoardUrl(liveRoomId) : '';
  const liveDotColor = liveStatus === 'live' ? '#10b981' : liveStatus === 'connecting' ? '#f59e0b' : '#fb7185';
  const curLivePage = liveBoard ? liveBoard.pages[liveBoard.activePage] ?? liveBoard.pages[0] : null;
  const localBoardTheme = isLightTheme ? 'paper' : 'dark';

  const sheetNode = (
    <aside
      role="dialog"
      aria-label="Rough Sheet scratchpad"
      onKeyDown={(e) => e.stopPropagation()}
      onTransitionEnd={undefined}
      className={`fixed z-[70] flex flex-col overflow-hidden overscroll-none border shadow-2xl transition-[width,height] duration-200 ${
        expanded
          ? 'inset-3 rounded-2xl pt-[env(safe-area-inset-top)] sm:inset-6'
          : 'inset-x-0 bottom-0 h-[48dvh] rounded-t-2xl md:inset-y-0 md:left-auto md:right-0 md:h-[100dvh] md:w-[35vw] md:rounded-none md:border-y-0 md:border-r-0 md:border-l'
      }`}
      style={{
        backgroundColor: surfaceBg,
        borderColor: borderCol,
        color: textCol,
        backdropFilter: peek ? 'blur(12px)' : undefined,
        WebkitUserSelect: 'none',
        WebkitTouchCallout: 'none',
        touchAction: 'none',
      }}
    >
      {/* Subtle Native Sheet Handle (mobile only) */}
      {!expanded && (
        <div className="order-1 flex shrink-0 justify-center pt-1 pb-0.5 md:hidden" aria-hidden="true">
          <span className="h-1 w-9 rounded-full opacity-35" style={{ backgroundColor: mutedCol }} />
        </div>
      )}
      {/* Compact Single-Row Header Bar (prevents wrapping on iPhone 16 Pro Max portrait) */}
      <div
        className="order-1 flex shrink-0 flex-nowrap items-center justify-between gap-1.5 overflow-x-auto border-b px-2.5 py-1.5 no-scrollbar sm:px-3 sm:py-2"
        style={{ borderColor: borderCol }}
      >
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-[11.5px] font-bold sm:text-xs">
            <PenTool className="h-3.5 w-3.5" style={{ color: activeBg }} aria-hidden="true" />
            <span className="hidden xs:inline sm:inline">Rough</span>
            <span className="hidden sm:inline"> Sheet</span>
          </span>
          <span className="hidden text-[10.5px] sm:inline" style={{ color: mutedCol }}>
            {mode === 'live' && liveRoomId ? liveRoomId : contextLabel}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {/* Draw / Type / Phone Live Switch */}
          <div className="inline-flex rounded-lg border p-0.5" style={{ borderColor: borderCol, backgroundColor: chipBg }}>
            <button
              type="button"
              onClick={() => setMode('draw')}
              aria-pressed={mode === 'draw'}
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: mode === 'draw' ? activeBg : 'transparent',
                color: mode === 'draw' ? '#fff' : mutedCol,
              }}
            >
              <PenTool className="h-3 w-3" aria-hidden="true" />
              Draw
            </button>
            <button
              type="button"
              onClick={() => {
                setDrawMoreOpen(false);
                setMode('type');
              }}
              aria-pressed={mode === 'type'}
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: mode === 'type' ? activeBg : 'transparent',
                color: mode === 'type' ? '#fff' : mutedCol,
              }}
            >
              <Type className="h-3 w-3" aria-hidden="true" />
              Type
            </button>
            <button
              type="button"
              onClick={startLivePairing}
              aria-pressed={mode === 'live'}
              title="Invite friends or pair another device"
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: mode === 'live' ? activeBg : 'transparent',
                color: mode === 'live' ? '#fff' : mutedCol,
              }}
            >
              <UserPlus className="h-3 w-3" aria-hidden="true" />
              Invite
              {liveRoomId && (
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: liveDotColor }} aria-hidden="true" />
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setPeek((v) => !v)}
            aria-pressed={peek}
            title="Toggle translucent Peek mode"
            className="hidden rounded-md border px-2 py-1 text-[10.5px] font-semibold sm:inline-flex"
            style={{
              borderColor: peek ? activeBg : borderCol,
              backgroundColor: peek ? (forceLight ? '#dbeafe' : 'var(--accent-bg)') : chipBg,
              color: peek ? activeBg : mutedCol,
            }}
          >
            Peek
          </button>

          <button
            type="button"
            onClick={() => {
              setExpanded((v) => !v);
            }}
            aria-label={expanded ? 'Dock rough sheet' : 'Expand rough sheet'}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border"
            style={{ borderColor: borderCol, backgroundColor: chipBg, color: mutedCol }}
          >
            {expanded ? <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" /> : <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close rough sheet"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border"
            style={{ borderColor: borderCol, backgroundColor: chipBg, color: mutedCol }}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Tool Strip: BOTTOM thumb-zone on mobile (order-3), TOP on tablet/desktop (md:order-2)! */}
      <div
        className="order-3 flex shrink-0 flex-nowrap items-center justify-between gap-1.5 overflow-x-auto border-t px-2 pb-[max(0.4rem,env(safe-area-inset-bottom))] pt-1.5 no-scrollbar md:order-2 md:flex-wrap md:border-b md:border-t-0 md:px-3 md:pb-1.5"
        style={{ borderColor: borderCol, backgroundColor: chipBg }}
      >
        {mode === 'draw' ? (
          <>
            {/* Mobile Compact Strip (<640px): Same compact row height, wider Pen · Mark · Erase | Undo · More | ISOLATED Delete */}
            <div className="flex w-full items-center justify-between gap-1 sm:hidden">
              <div className="flex min-w-0 flex-1 items-center gap-1">
                {(
                  [
                    { id: 'pen', label: 'Pen', icon: PenTool, accent: activeBg },
                    { id: 'highlighter', label: 'Mark', icon: Highlighter, accent: HIGHLIGHTER_PALETTE[localHlIdx % HIGHLIGHTER_PALETTE.length] },
                    { id: 'eraser', label: 'Erase', icon: Eraser, accent: activeBg },
                  ] as const
                ).map((t) => {
                  const on = localTool === t.id;
                  const tinted = t.id === 'highlighter';
                  const darkText = on && t.accent === '#ffd60a';
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-label={t.id === 'highlighter' ? 'Highlighter' : t.label}
                      aria-pressed={on}
                      onClick={() => {
                        hapticTap(6);
                        setLocalTool(t.id);
                        setDrawMoreOpen(false);
                      }}
                      className="relative inline-flex h-10 min-w-[58px] max-w-[92px] flex-1 items-center justify-center gap-1 rounded-xl border px-1.5 text-[11px] font-bold leading-none transition-all active:scale-95"
                      style={{
                        borderColor: on ? t.accent : borderCol,
                        backgroundColor: on ? t.accent : surfaceBg,
                        color: on ? (darkText ? '#0f172a' : '#fff') : tinted ? t.accent : textCol,
                      }}
                    >
                      <t.icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                      <span>{t.label}</span>
                      {t.id === 'pen' && !on && (
                        <span
                          className="absolute right-1 top-1 h-2 w-2 rounded-full ring-1 ring-white/80"
                          style={{ backgroundColor: inks[inkIdx % inks.length] }}
                          aria-hidden="true"
                        />
                      )}
                      {t.id === 'highlighter' && !on && (
                        <span
                          className="absolute right-1 top-1 h-2 w-2 rounded-full ring-1 ring-white/80"
                          style={{ backgroundColor: HIGHLIGHTER_PALETTE[localHlIdx % HIGHLIGHTER_PALETTE.length] }}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  disabled={undoCount === 0}
                  onClick={handleUndo}
                  aria-label="Undo stroke"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border transition-transform active:scale-95 disabled:opacity-35"
                  style={{ borderColor: borderCol, backgroundColor: surfaceBg, color: textCol }}
                >
                  <Undo2 className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setDrawMoreOpen((v) => !v)}
                  aria-label="More rough sheet tools"
                  aria-expanded={drawMoreOpen}
                  className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border transition-transform active:scale-95"
                  style={{
                    borderColor: drawMoreOpen || localTool === 'laser' || localTool === 'pan' ? (localTool === 'laser' ? '#ff1900' : activeBg) : borderCol,
                    backgroundColor: drawMoreOpen ? activeBg : surfaceBg,
                    color: drawMoreOpen ? '#fff' : localTool === 'laser' ? '#ff1900' : textCol,
                  }}
                >
                  <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                  <span
                    className="absolute bottom-1 right-1 h-2 w-2 rounded-full ring-1 ring-white/80"
                    style={{
                      backgroundColor:
                        localTool === 'laser'
                          ? '#ff1900'
                          : localTool === 'highlighter'
                            ? HIGHLIGHTER_PALETTE[localHlIdx % HIGHLIGHTER_PALETTE.length]
                            : inks[inkIdx % inks.length],
                    }}
                    aria-hidden="true"
                  />
                </button>
                {/* Isolated big Delete/Clear button on far right edge for fast 1-tap wipe */}
                <span className="ml-1 flex items-center border-l pl-1.5" style={{ borderColor: borderCol }}>
                  <button
                    type="button"
                    onClick={() => {
                      hapticTap(10);
                      handleClear();
                    }}
                    aria-label="Clear sheet"
                    title="Clear rough sheet (undo available)"
                    className="inline-flex h-10 w-10 items-center justify-center rounded-xl border transition-transform active:scale-95"
                    style={{
                      borderColor: forceLight ? '#fca5a5' : 'var(--danger-border, var(--danger))',
                      backgroundColor: forceLight ? '#fef2f2' : 'var(--danger-bg)',
                      color: forceLight ? '#dc2626' : 'var(--danger)',
                    }}
                  >
                    <Trash2 className="h-[18px] w-[18px]" aria-hidden="true" />
                  </button>
                </span>
              </div>
            </div>

            {/* Tablet & Desktop Full Toolbar (>=640px) */}
            <div className="hidden shrink-0 items-center gap-1 sm:flex">
              {(
                [
                  { id: 'pen', label: 'Pen', icon: PenTool, accent: activeBg },
                  { id: 'highlighter', label: 'Mark', icon: Highlighter, accent: HIGHLIGHTER_PALETTE[localHlIdx % HIGHLIGHTER_PALETTE.length] },
                  { id: 'eraser', label: 'Erase', icon: Eraser, accent: activeBg },
                  { id: 'laser', label: 'Explain', icon: Sparkles, accent: '#ff1900' },
                  { id: 'pan', label: 'Pan', icon: Hand, accent: activeBg },
                ] as const
              ).map((t) => {
                const on = localTool === t.id;
                const tinted = t.id === 'laser' || t.id === 'highlighter';
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-label={t.label}
                    aria-pressed={on}
                    title={t.label}
                    onClick={() => setLocalTool(t.id)}
                    className={`inline-flex h-6 shrink-0 items-center justify-center gap-1 rounded-md border text-[10.5px] font-bold ${t.id === 'pen' ? 'px-2' : 'w-6'}`}
                    style={{
                      borderColor: on ? t.accent : borderCol,
                      backgroundColor: on ? t.accent : 'transparent',
                      color: on ? (t.accent === '#ffd60a' ? '#0f172a' : '#fff') : tinted ? t.accent : mutedCol,
                    }}
                  >
                    <t.icon className="h-3 w-3 shrink-0" aria-hidden="true" />
                    {t.id === 'pen' && <span>Pen</span>}
                  </button>
                );
              })}
              <span className="mx-0.5 h-4 w-[1px] shrink-0" style={{ backgroundColor: borderCol }} aria-hidden="true" />
              {(localTool === 'highlighter' ? HIGHLIGHTER_PALETTE.slice(0, 4) : inks).map((c, idx) => {
                const selected = localTool === 'highlighter' ? localHlIdx === idx : localTool !== 'eraser' && localTool !== 'pan' && localTool !== 'laser' && inkIdx === idx;
                return (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Ink color ${idx + 1}`}
                    onClick={() => {
                      if (localTool === 'highlighter') setLocalHlIdx(idx);
                      else {
                        setInkIdx(idx);
                        if (localTool === 'eraser' || localTool === 'pan' || localTool === 'laser') setLocalTool('pen');
                      }
                    }}
                    className="h-4 w-4 shrink-0 rounded-full border-2 transition-transform"
                    style={{
                      backgroundColor: c,
                      borderColor: selected ? activeBg : borderCol,
                      transform: selected ? 'scale(1.18)' : undefined,
                    }}
                  />
                );
              })}
              <span className="mx-0.5 h-4 w-[1px] shrink-0" style={{ backgroundColor: borderCol }} aria-hidden="true" />
              {PEN_WIDTHS.map((w) => {
                const on = penWidth === w;
                return (
                  <button
                    key={w}
                    type="button"
                    aria-label={`Pen size ${w}`}
                    onClick={() => {
                      setPenWidth(w);
                      if (localTool === 'eraser' || localTool === 'pan') setLocalTool('pen');
                    }}
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border"
                    style={{
                      borderColor: on ? activeBg : 'transparent',
                      backgroundColor: on ? (forceLight ? '#dbeafe' : 'var(--accent-bg)') : 'transparent',
                    }}
                  >
                    <span className="rounded-full" style={{ width: w + 3, height: w + 3, backgroundColor: inks[inkIdx % inks.length] }} />
                  </button>
                );
              })}
            </div>

            <div className="hidden shrink-0 items-center gap-1 sm:flex">
              <button
                type="button"
                onClick={() => setLocalResetSignal((n) => n + 1)}
                title="Reset zoom to 100%"
                className="rounded-md border px-1.5 py-0.5 text-[10px] font-bold tabular-nums"
                style={{ borderColor: borderCol, color: mutedCol }}
              >
                {Math.round(localZoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setLocalFitSignal((n) => n + 1)}
                title="Fit all strokes into view"
                className="rounded-md border px-1.5 py-0.5 text-[10px] font-bold"
                style={{ borderColor: borderCol, color: textCol }}
              >
                Fit
              </button>
              <button
                type="button"
                onClick={() => setPaper((p) => (p === 'grid' ? 'dots' : p === 'dots' ? 'blank' : 'grid'))}
                className="rounded-md border px-2 py-0.5 text-[10.5px] font-semibold capitalize"
                style={{ borderColor: borderCol, color: mutedCol }}
                title="Cycle paper background"
              >
                {paper}
              </button>
              <button
                type="button"
                disabled={localElements.length === 0}
                onClick={() => void handleExportLocalPng()}
                aria-label="Save rough work PNG"
                title="Save rough work as PNG"
                className="inline-flex h-6 w-6 items-center justify-center rounded-md border disabled:opacity-35"
                style={{ borderColor: borderCol, color: textCol }}
              >
                <Download className="h-3 w-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={undoCount === 0}
                onClick={handleUndo}
                aria-label="Undo stroke"
                className="inline-flex h-6 w-6 items-center justify-center rounded-md border disabled:opacity-35"
                style={{ borderColor: borderCol, color: textCol }}
              >
                <Undo2 className="h-3 w-3" aria-hidden="true" />
              </button>
              <span className="ml-2 flex items-center border-l pl-2" style={{ borderColor: borderCol }}>
                <button
                  type="button"
                  onClick={handleClear}
                  aria-label="Clear sheet"
                  title="Clear rough sheet (undo available)"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-transform active:scale-95"
                  style={{
                    borderColor: forceLight ? '#fca5a5' : 'var(--danger-border, var(--danger))',
                    backgroundColor: forceLight ? '#fef2f2' : 'var(--danger-bg)',
                    color: forceLight ? '#dc2626' : 'var(--danger)',
                  }}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </span>
            </div>
          </>
        ) : mode === 'live' ? (
          <>
            {/* Mobile Compact Strip (<640px): Identical 53px bar to Draw mode — live controls tucked cleanly into ••• */}
            <div className="flex w-full items-center justify-between gap-1 sm:hidden">
              <div className="flex min-w-0 flex-1 items-center gap-1">
                {(
                  [
                    { id: 'pen', label: 'Pen', icon: PenTool, accent: activeBg },
                    { id: 'highlighter', label: 'Mark', icon: Highlighter, accent: HIGHLIGHTER_PALETTE[liveHlIdx % HIGHLIGHTER_PALETTE.length] },
                    { id: 'eraser', label: 'Erase', icon: Eraser, accent: activeBg },
                  ] as const
                ).map((t) => {
                  const on = liveTool === t.id;
                  const tinted = t.id === 'highlighter';
                  const darkText = on && t.accent === '#ffd60a';
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-label={t.id === 'highlighter' ? 'Highlighter' : t.label}
                      aria-pressed={on}
                      onClick={() => {
                        hapticTap(6);
                        setLiveTool(t.id);
                        setDrawMoreOpen(false);
                      }}
                      className="relative inline-flex h-10 min-w-[58px] max-w-[92px] flex-1 items-center justify-center gap-1 rounded-xl border px-1.5 text-[11px] font-bold leading-none transition-all active:scale-95"
                      style={{
                        borderColor: on ? t.accent : borderCol,
                        backgroundColor: on ? t.accent : surfaceBg,
                        color: on ? (darkText ? '#0f172a' : '#fff') : tinted ? t.accent : textCol,
                      }}
                    >
                      <t.icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                      <span>{t.label}</span>
                      {t.id === 'pen' && !on && (
                        <span
                          className="absolute right-1 top-1 h-2 w-2 rounded-full ring-1 ring-white/80"
                          style={{ backgroundColor: inks[inkIdx % inks.length] }}
                          aria-hidden="true"
                        />
                      )}
                      {t.id === 'highlighter' && !on && (
                        <span
                          className="absolute right-1 top-1 h-2 w-2 rounded-full ring-1 ring-white/80"
                          style={{ backgroundColor: HIGHLIGHTER_PALETTE[liveHlIdx % HIGHLIGHTER_PALETTE.length] }}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  disabled={liveUndoCount === 0}
                  onClick={() => {
                    const last = liveUndoRef.current.pop();
                    setLiveUndoCount(liveUndoRef.current.length);
                    if (!last) return;
                    setLiveBoard((prev) =>
                      prev ? { ...prev, elements: prev.elements.filter((e) => e.id !== last.id) } : prev
                    );
                    liveClientRef.current?.sendDeleteElements([last.id]);
                  }}
                  aria-label="Undo last live stroke"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border transition-transform active:scale-95 disabled:opacity-35"
                  style={{ borderColor: borderCol, backgroundColor: surfaceBg, color: textCol }}
                >
                  <Undo2 className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setDrawMoreOpen((v) => !v)}
                  aria-label="More live room tools"
                  aria-expanded={drawMoreOpen}
                  className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border transition-transform active:scale-95"
                  style={{
                    borderColor: drawMoreOpen || liveTool === 'laser' || liveTool === 'pan' ? (liveTool === 'laser' ? '#ff1900' : activeBg) : borderCol,
                    backgroundColor: drawMoreOpen ? activeBg : surfaceBg,
                    color: drawMoreOpen ? '#fff' : liveTool === 'laser' ? '#ff1900' : textCol,
                  }}
                >
                  <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                  <span
                    className="absolute bottom-1 right-1 h-2 w-2 rounded-full ring-1 ring-white/80"
                    style={{ backgroundColor: liveTool === 'laser' ? '#ff1900' : liveDotColor }}
                    aria-hidden="true"
                  />
                </button>
                <span className="ml-1 flex items-center border-l pl-1.5" style={{ borderColor: borderCol }}>
                  <button
                    type="button"
                    onClick={() => {
                      hapticTap(10);
                      handleClear();
                    }}
                    aria-label="Clear live board page"
                    title="Clear live board page"
                    className="inline-flex h-10 w-10 items-center justify-center rounded-xl border transition-transform active:scale-95"
                    style={{
                      borderColor: forceLight ? '#fca5a5' : 'var(--danger-border, var(--danger))',
                      backgroundColor: forceLight ? '#fef2f2' : 'var(--danger-bg)',
                      color: forceLight ? '#dc2626' : 'var(--danger)',
                    }}
                  >
                    <Trash2 className="h-[18px] w-[18px]" aria-hidden="true" />
                  </button>
                </span>
              </div>
            </div>

            {/* Tablet & Desktop Full Live Toolbar (>=640px) */}
            <div className="hidden w-full flex-col gap-1.5 text-[11px] sm:flex">
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto no-scrollbar">
                <span
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-bold"
                  style={{ borderColor: borderCol, color: textCol }}
                >
                  <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: liveDotColor }} aria-hidden="true" />
                  {liveRoomId}
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-semibold" style={{ color: mutedCol }}>
                  <Users className="h-3 w-3" aria-hidden="true" />
                  {Math.max(1, livePeers.length)}
                </span>
                {questionSnapshot &&
                  Object.values(livePeerAnswers[questionSnapshot.id || questionSnapshot.prompt.slice(0, 64)] ?? {})
                    .filter((a) => a.peerId !== peerId && livePeers.some((p) => p.peerId === a.peerId))
                    .map((pa) => {
                      const ok = pa.ok === true;
                      const bad = pa.ok === false;
                      return (
                        <span
                          key={pa.peerId}
                          className="inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-bold"
                          style={{
                            borderColor: ok ? 'var(--success)' : bad ? 'var(--danger)' : pa.color,
                            backgroundColor: ok ? 'var(--success-bg)' : bad ? 'var(--danger-bg)' : chipBg,
                            color: ok ? (forceLight ? '#047857' : 'var(--success)') : bad ? (forceLight ? '#be123c' : 'var(--danger)') : textCol,
                          }}
                        >
                          {pa.name}: {String.fromCharCode(65 + pa.choice)}
                          {ok ? ' ✓' : bad ? ' ✗' : ''}
                        </span>
                      );
                    })}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setQrOpen(false);
                    setInviteOpen((v) => !v);
                  }}
                  aria-pressed={inviteOpen}
                  className="inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10.5px] font-bold"
                  style={{
                    borderColor: inviteOpen ? activeBg : borderCol,
                    backgroundColor: inviteOpen ? activeBg : 'transparent',
                    color: inviteOpen ? '#fff' : textCol,
                  }}
                >
                  <UserPlus className="h-3 w-3" aria-hidden="true" />
                  Friends
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInviteOpen(false);
                    setQrOpen((v) => !v);
                  }}
                  aria-label="Show QR or share link"
                  title="Show QR code or copy link"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md border"
                  style={{
                    borderColor: qrOpen ? activeBg : borderCol,
                    backgroundColor: qrOpen ? activeBg : 'transparent',
                    color: qrOpen ? '#fff' : mutedCol,
                  }}
                >
                  <QrCode className="h-3 w-3" aria-hidden="true" />
                </button>
                <span className="ml-2 flex items-center border-l pl-2" style={{ borderColor: borderCol }}>
                  <button
                    type="button"
                    onClick={handleClear}
                    aria-label="Clear live board page"
                    title="Clear live board page"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-transform active:scale-95"
                    style={{
                      borderColor: forceLight ? '#fca5a5' : 'var(--danger-border, var(--danger))',
                      backgroundColor: forceLight ? '#fef2f2' : 'var(--danger-bg)',
                      color: forceLight ? '#dc2626' : 'var(--danger)',
                    }}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </span>
              </div>
            </div>

            <div className="flex flex-nowrap items-center justify-between gap-1 border-t pt-1.5 sm:flex-wrap sm:gap-1.5" style={{ borderColor: borderCol }}>
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'pen', label: 'Pen', icon: PenTool, accent: activeBg, primary: true },
                    { id: 'highlighter', label: 'Mark', icon: Highlighter, accent: HIGHLIGHTER_PALETTE[liveHlIdx % HIGHLIGHTER_PALETTE.length], primary: true },
                    { id: 'eraser', label: 'Erase', icon: Eraser, accent: activeBg, primary: true },
                    { id: 'laser', label: 'Explain', icon: Sparkles, accent: '#ff1900', primary: false },
                    { id: 'pan', label: 'Pan', icon: Hand, accent: activeBg, primary: false },
                  ] as const
                ).map((t) => {
                  const on = liveTool === t.id;
                  const tinted = t.id === 'laser' || t.id === 'highlighter';
                  return (
                    <button
                      key={t.id}
                      type="button"
                      title={t.label}
                      aria-label={t.id === 'highlighter' ? 'Highlighter' : t.label}
                      aria-pressed={on}
                      onClick={() => {
                        hapticTap(6);
                        setLiveTool(t.id);
                      }}
                      className={
                        t.primary
                          ? 'inline-flex h-9 w-10 items-center justify-center rounded-lg border transition-transform active:scale-95 sm:h-6 sm:w-6 sm:rounded-md'
                          : 'inline-flex h-7 w-7 items-center justify-center rounded-lg border transition-transform active:scale-95 sm:h-6 sm:w-6 sm:rounded-md'
                      }
                      style={{
                        backgroundColor: on ? t.accent : 'transparent',
                        borderColor: on ? t.accent : borderCol,
                        color: on ? (t.accent === '#ffd60a' ? '#0f172a' : '#fff') : tinted ? t.accent : mutedCol,
                      }}
                    >
                      <t.icon className={t.primary ? 'h-[18px] w-[18px] sm:h-3 sm:w-3' : 'h-3.5 w-3.5 sm:h-3 sm:w-3'} aria-hidden="true" />
                    </button>
                  );
                })}
                <span className="mx-0.5 h-4 w-[1px]" style={{ backgroundColor: borderCol }} aria-hidden="true" />
                {(liveTool === 'highlighter' ? HIGHLIGHTER_PALETTE.slice(0, 4) : inks).map((c, i) => {
                  const on = liveTool === 'highlighter' ? liveHlIdx === i : inkIdx === i;
                  return (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Live color ${i + 1}`}
                      onClick={() => {
                        if (liveTool === 'highlighter') setLiveHlIdx(i);
                        else {
                          setInkIdx(i);
                          if (liveTool === 'eraser' || liveTool === 'pan' || liveTool === 'laser') setLiveTool('pen');
                        }
                      }}
                      className="h-[18px] w-[18px] rounded-full border sm:h-4 sm:w-4"
                      style={{
                        backgroundColor: c,
                        borderColor: on ? activeBg : borderCol,
                        transform: on ? 'scale(1.15)' : undefined,
                      }}
                    />
                  );
                })}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => setLiveFitSignal((n) => n + 1)}
                  title="Fit phone strokes into view"
                  className="h-7 rounded-md border px-1.5 text-[10px] font-bold sm:h-auto sm:py-0.5"
                  style={{ borderColor: borderCol, color: textCol }}
                >
                  Fit
                </button>
                <button
                  type="button"
                  disabled={liveUndoCount === 0}
                  onClick={() => {
                    const last = liveUndoRef.current.pop();
                    setLiveUndoCount(liveUndoRef.current.length);
                    if (!last) return;
                    setLiveBoard((prev) =>
                      prev ? { ...prev, elements: prev.elements.filter((e) => e.id !== last.id) } : prev
                    );
                    liveClientRef.current?.sendDeleteElements([last.id]);
                  }}
                  aria-label="Undo last live stroke"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border disabled:opacity-35 sm:h-6 sm:w-6"
                  style={{ borderColor: borderCol, color: textCol }}
                >
                  <Undo2 className="h-3.5 w-3.5 sm:h-3 sm:w-3" aria-hidden="true" />
                </button>
              </div>
            </div>
            </div>
          </>
        ) : (
          <div className="flex w-full items-center justify-between text-[11px]" style={{ color: mutedCol }}>
            <span>Quick rough work — ratios, algebra, multiplication</span>
            <button
              type="button"
              onClick={handleClear}
              className="ml-2 inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-transform active:scale-95"
              style={{
                borderColor: forceLight ? '#fca5a5' : 'var(--danger-border, var(--danger))',
                backgroundColor: forceLight ? '#fef2f2' : 'var(--danger-bg)',
                color: forceLight ? '#dc2626' : 'var(--danger)',
              }}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Clear
            </button>
          </div>
        )}
      </div>

      {/* Surface Area — Infinite 1:1 Vector Canvas (middle order-2 on mobile so tools sit at thumb edge!) */}
      <div className="relative order-2 min-h-0 flex-1 overflow-hidden md:order-3">
        {mode === 'live' && drawMoreOpen && (
          <>
            <div
              className="absolute inset-0 z-20 sm:hidden"
              onClick={() => setDrawMoreOpen(false)}
              aria-hidden="true"
            />
            <div
              className="absolute bottom-2 left-2.5 right-2.5 z-30 space-y-2.5 rounded-2xl border p-3 shadow-2xl backdrop-blur-xl sm:hidden"
              style={{
                backgroundColor: forceLight ? 'rgba(255,255,255,0.95)' : 'color-mix(in srgb, var(--surface) 95%, transparent)',
                borderColor: borderCol,
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-bold"
                    style={{ borderColor: borderCol, color: textCol }}
                  >
                    <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: liveDotColor }} aria-hidden="true" />
                    {liveRoomId}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-semibold" style={{ color: mutedCol }}>
                    <Users className="h-3 w-3" aria-hidden="true" />
                    {Math.max(1, livePeers.length)}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setDrawMoreOpen(false);
                      setQrOpen(false);
                      setInviteOpen((v) => !v);
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-bold"
                    style={{
                      borderColor: inviteOpen ? activeBg : borderCol,
                      backgroundColor: inviteOpen ? activeBg : chipBg,
                      color: inviteOpen ? '#fff' : textCol,
                    }}
                  >
                    <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    Friends
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawMoreOpen(false);
                      setInviteOpen(false);
                      setQrOpen(true);
                    }}
                    aria-label="Show QR or share link"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border"
                    style={{ borderColor: borderCol, backgroundColor: chipBg, color: textCol }}
                  >
                    <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {questionSnapshot &&
                Object.values(livePeerAnswers[questionSnapshot.id || questionSnapshot.prompt.slice(0, 64)] ?? {})
                  .filter((a) => a.peerId !== peerId && livePeers.some((p) => p.peerId === a.peerId)).length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {Object.values(livePeerAnswers[questionSnapshot.id || questionSnapshot.prompt.slice(0, 64)] ?? {})
                      .filter((a) => a.peerId !== peerId && livePeers.some((p) => p.peerId === a.peerId))
                      .map((pa) => {
                        const ok = pa.ok === true;
                        const bad = pa.ok === false;
                        return (
                          <span
                            key={pa.peerId}
                            className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-bold"
                            style={{
                              borderColor: ok ? 'var(--success)' : bad ? 'var(--danger)' : pa.color,
                              backgroundColor: ok ? 'var(--success-bg)' : bad ? 'var(--danger-bg)' : chipBg,
                              color: ok ? (forceLight ? '#047857' : 'var(--success)') : bad ? (forceLight ? '#be123c' : 'var(--danger)') : textCol,
                            }}
                          >
                            {pa.name}: {String.fromCharCode(65 + pa.choice)}
                            {ok ? ' ✓' : bad ? ' ✗' : ''}
                          </span>
                        );
                      })}
                  </div>
                )}

              <div className="flex items-center justify-between gap-2 border-t pt-2" style={{ borderColor: borderCol }}>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setLiveTool('laser');
                      setDrawMoreOpen(false);
                    }}
                    aria-pressed={liveTool === 'laser'}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-bold"
                    style={{
                      borderColor: liveTool === 'laser' ? '#ff1900' : borderCol,
                      backgroundColor: liveTool === 'laser' ? '#ff1900' : chipBg,
                      color: liveTool === 'laser' ? '#fff' : '#ff1900',
                    }}
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    Explain
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLiveTool('pan');
                      setDrawMoreOpen(false);
                    }}
                    aria-pressed={liveTool === 'pan'}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-bold"
                    style={{
                      borderColor: liveTool === 'pan' ? activeBg : borderCol,
                      backgroundColor: liveTool === 'pan' ? activeBg : chipBg,
                      color: liveTool === 'pan' ? '#fff' : textCol,
                    }}
                  >
                    <Hand className="h-3.5 w-3.5" aria-hidden="true" />
                    Pan
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLiveFitSignal((n) => n + 1);
                      setDrawMoreOpen(false);
                    }}
                    className="inline-flex h-8 items-center rounded-lg border px-2.5 text-[11px] font-bold"
                    style={{ borderColor: borderCol, backgroundColor: chipBg, color: textCol }}
                  >
                    Fit
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  {(liveTool === 'highlighter' ? HIGHLIGHTER_PALETTE.slice(0, 4) : inks).map((c, i) => {
                    const on = liveTool === 'highlighter' ? liveHlIdx === i : inkIdx === i;
                    return (
                      <button
                        key={c}
                        type="button"
                        aria-label={`Live color ${i + 1}`}
                        onClick={() => {
                          if (liveTool === 'highlighter') setLiveHlIdx(i);
                          else {
                            setInkIdx(i);
                            if (liveTool === 'eraser' || liveTool === 'pan' || liveTool === 'laser') setLiveTool('pen');
                          }
                        }}
                        className="h-6 w-6 rounded-full border-2 transition-transform"
                        style={{
                          backgroundColor: c,
                          borderColor: on ? activeBg : borderCol,
                          transform: on ? 'scale(1.14)' : undefined,
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          </>
        )}
        {mode === 'draw' && drawMoreOpen && (
          <>
            <div
              className="absolute inset-0 z-20 sm:hidden"
              onClick={() => setDrawMoreOpen(false)}
              aria-hidden="true"
            />
            <div
              className="absolute bottom-2 left-2.5 right-2.5 z-30 space-y-2.5 rounded-2xl border p-3 shadow-2xl backdrop-blur-xl sm:hidden"
              style={{
                backgroundColor: forceLight ? 'rgba(255,255,255,0.95)' : 'color-mix(in srgb, var(--surface) 95%, transparent)',
                borderColor: borderCol,
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setLocalTool('laser');
                      setDrawMoreOpen(false);
                    }}
                    aria-pressed={localTool === 'laser'}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-bold"
                    style={{
                      borderColor: localTool === 'laser' ? '#ff1900' : borderCol,
                      backgroundColor: localTool === 'laser' ? '#ff1900' : chipBg,
                      color: localTool === 'laser' ? '#fff' : '#ff1900',
                    }}
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    Explain
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLocalTool('pan');
                      setDrawMoreOpen(false);
                    }}
                    aria-pressed={localTool === 'pan'}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-bold"
                    style={{
                      borderColor: localTool === 'pan' ? activeBg : borderCol,
                      backgroundColor: localTool === 'pan' ? activeBg : chipBg,
                      color: localTool === 'pan' ? '#fff' : textCol,
                    }}
                  >
                    <Hand className="h-3.5 w-3.5" aria-hidden="true" />
                    Pan
                  </button>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setLocalResetSignal((n) => n + 1);
                      setDrawMoreOpen(false);
                    }}
                    className="rounded-lg border px-2 py-1 text-[10.5px] font-bold tabular-nums"
                    style={{ borderColor: borderCol, backgroundColor: chipBg, color: mutedCol }}
                  >
                    {Math.round(localZoom * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLocalFitSignal((n) => n + 1);
                      setDrawMoreOpen(false);
                    }}
                    className="rounded-lg border px-2.5 py-1 text-[10.5px] font-bold"
                    style={{ borderColor: borderCol, backgroundColor: chipBg, color: textCol }}
                  >
                    Fit
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {(localTool === 'highlighter' ? HIGHLIGHTER_PALETTE.slice(0, 4) : inks).map((c, idx) => {
                    const selected =
                      localTool === 'highlighter'
                        ? localHlIdx === idx
                        : localTool !== 'eraser' && localTool !== 'pan' && localTool !== 'laser' && inkIdx === idx;
                    return (
                      <button
                        key={c}
                        type="button"
                        aria-label={`Color ${idx + 1}`}
                        onClick={() => {
                          if (localTool === 'highlighter') setLocalHlIdx(idx);
                          else {
                            setInkIdx(idx);
                            if (localTool === 'eraser' || localTool === 'pan' || localTool === 'laser') setLocalTool('pen');
                          }
                        }}
                        className="h-7 w-7 rounded-full border-2 transition-transform"
                        style={{
                          backgroundColor: c,
                          borderColor: selected ? activeBg : borderCol,
                          transform: selected ? 'scale(1.14)' : undefined,
                        }}
                      />
                    );
                  })}
                </div>
                <div className="flex items-center gap-1">
                  {PEN_WIDTHS.map((w) => {
                    const on = penWidth === w;
                    return (
                      <button
                        key={w}
                        type="button"
                        aria-label={`Width ${w}`}
                        onClick={() => setPenWidth(w)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border"
                        style={{
                          borderColor: on ? activeBg : borderCol,
                          backgroundColor: on ? (forceLight ? '#dbeafe' : 'var(--accent-bg)') : chipBg,
                        }}
                      >
                        <span className="rounded-full" style={{ width: w + 4, height: w + 4, backgroundColor: textCol }} />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-1.5 border-t pt-2" style={{ borderColor: borderCol }}>
                {(['grid', 'dots', 'blank'] as const).map((ps) => {
                  const on = paper === ps;
                  return (
                    <button
                      key={ps}
                      type="button"
                      onClick={() => {
                        hapticTap(6);
                        setPaper(ps);
                      }}
                      className="flex-1 rounded-lg border py-1 text-[11px] font-semibold capitalize"
                      style={{
                        borderColor: on ? activeBg : borderCol,
                        backgroundColor: on ? activeBg : chipBg,
                        color: on ? '#fff' : textCol,
                      }}
                    >
                      {ps}
                    </button>
                  );
                })}
                <button
                  type="button"
                  disabled={localElements.length === 0}
                  onClick={() => {
                    hapticTap(8);
                    setDrawMoreOpen(false);
                    void handleExportLocalPng();
                  }}
                  aria-label="Save rough work PNG"
                  className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold disabled:opacity-40"
                  style={{ borderColor: borderCol, backgroundColor: chipBg, color: textCol }}
                >
                  <Download className="h-3 w-3" aria-hidden="true" />
                  Save
                </button>
              </div>
            </div>
          </>
        )}
        {mode === 'draw' ? (
          <WhiteboardCanvas
            pageIdx={0}
            paper={paper as BoardPaper}
            theme={localBoardTheme}
            elements={localElements}
            remoteDrafts={{}}
            peerCursors={{}}
            tool={localTool}
            color={
              localTool === 'highlighter'
                ? HIGHLIGHTER_PALETTE[localHlIdx % HIGHLIGHTER_PALETTE.length]
                : inks[inkIdx % inks.length]
            }
            strokeWidth={penWidth}
            textSize={28}
            vanishTtlMs={2500}
            authorId={peerId}
            palmReject={false}
            compact
            defaultZoom={1}
            fitContentSignal={localFitSignal}
            resetViewSignal={localResetSignal}
            onZoomChange={setLocalZoom}
            onCommitElement={handleLocalCommit}
            onDeleteElements={handleLocalDelete}
          />
        ) : mode === 'live' && liveBoard && curLivePage ? (
          <>
            <WhiteboardCanvas
              pageIdx={liveBoard.activePage}
              paper={curLivePage.paper as BoardPaper}
              theme={liveBoard.theme}
              elements={liveBoard.elements}
              remoteDrafts={remoteDrafts}
              remoteVanish={remoteVanish}
              peerCursors={peerCursors}
              tool={liveTool}
              color={
                liveTool === 'highlighter'
                  ? HIGHLIGHTER_PALETTE[liveHlIdx % HIGHLIGHTER_PALETTE.length]
                  : liveBoard.theme === 'dark'
                    ? DARK_INKS[inkIdx % DARK_INKS.length]
                    : LIGHT_INKS[inkIdx % LIGHT_INKS.length]
              }
              strokeWidth={Math.max(3, penWidth * 1.4)}
              textSize={32}
              vanishTtlMs={2500}
              authorId={peerId}
              palmReject={false}
              compact
              defaultZoom={1}
              fitContentSignal={liveFitSignal}
              onStrokeStart={(draft) => liveClientRef.current?.sendStrokeStart(draft)}
              onStrokeChunk={(id, pts: BoardPoint[]) => liveClientRef.current?.sendStrokeChunk(id, pts)}
              onVanishStart={(v) => liveClientRef.current?.sendVanishStart(v)}
              onVanishChunk={(id, pts: BoardPoint[]) => liveClientRef.current?.sendVanishChunk(id, pts)}
              onVanishEnd={(id) => liveClientRef.current?.sendVanishEnd(id)}
              onCommitElement={(el) => {
                liveUndoRef.current = [...liveUndoRef.current.slice(-40), el];
                setLiveUndoCount(liveUndoRef.current.length);
                setLiveBoard((prev) =>
                  prev
                    ? {
                        ...prev,
                        elements: prev.elements.some((e) => e.id === el.id)
                          ? prev.elements.map((e) => (e.id === el.id ? el : e))
                          : [...prev.elements, el],
                      }
                    : prev
                );
                if (el.kind === 'stroke') liveClientRef.current?.sendStrokeEnd(el);
                else liveClientRef.current?.sendUpsertElement(el);
              }}
              onDeleteElements={(ids) => {
                const set = new Set(ids);
                setLiveBoard((prev) =>
                  prev ? { ...prev, elements: prev.elements.filter((e) => !set.has(e.id)) } : prev
                );
                liveClientRef.current?.sendDeleteElements(ids);
              }}
              onCursor={(x, y, laser) => liveClientRef.current?.sendCursor(x, y, liveBoard.activePage, laser)}
            />

            {/* Smart Invite Overlay: directly shows friends list OR Add Friends / Show QR when empty */}
            {inviteOpen && !qrOpen && (
              <div
                className="absolute inset-0 z-20 flex items-center justify-center p-4 backdrop-blur-xs"
                style={{ backgroundColor: forceLight ? 'rgba(241,245,249,0.78)' : 'rgba(0,0,0,0.68)' }}
                onClick={() => setInviteOpen(false)}
              >
                <div
                  className="w-full max-w-xs space-y-3 rounded-2xl border p-4 shadow-2xl"
                  style={{ backgroundColor: surfaceBg, borderColor: borderCol, color: textCol }}
                  onClick={(e) => e.stopPropagation()}
                >
                  {session && invitableFriends.length > 0 ? (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold">Invite a friend</span>
                        <button
                          type="button"
                          onClick={() => setInviteOpen(false)}
                          aria-label="Close friend list"
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md"
                          style={{ color: mutedCol }}
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                      <div className="max-h-48 space-y-1.5 overflow-y-auto">
                        {invitableFriends.map((f) => (
                          <button
                            key={f.userId}
                            type="button"
                            onClick={async () => {
                              const ok = await sendWhiteboardInvite({
                                toUserId: f.userId,
                                fromUserId: session.userId,
                                fromName: getSavedPeerName(hunterName),
                                roomId: liveRoomId,
                                topic: questionSnapshot?.topic,
                                questionNo: questionSnapshot?.questionNo,
                              });
                              setInviteOpen(false);
                              emitToast(
                                ok ? `Invited ${f.name}!` : `Could not reach ${f.name}.`,
                                ok ? 'success' : 'warning'
                              );
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors hover:opacity-90"
                            style={{ borderColor: borderCol, backgroundColor: chipBg, color: textCol }}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: f.online ? '#10b981' : '#94a3b8' }}
                                aria-hidden="true"
                              />
                              <span className="truncate">{f.name}</span>
                            </span>
                            <span className="shrink-0 text-[10.5px] font-bold" style={{ color: activeBg }}>
                              Invite
                            </span>
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center justify-between border-t pt-2" style={{ borderColor: borderCol }}>
                        <button
                          type="button"
                          onClick={() => {
                            setInviteOpen(false);
                            setQrOpen(true);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold"
                          style={{ color: mutedCol }}
                        >
                          <QrCode className="h-3 w-3" aria-hidden="true" />
                          Use QR code instead
                        </button>
                        <button
                          type="button"
                          onClick={() => setInviteOpen(false)}
                          className="text-[11px] font-semibold"
                          style={{ color: mutedCol }}
                        >
                          Close
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold">
                            {session ? 'No friends added yet' : 'Invite to live board'}
                          </div>
                          <p className="mt-0.5 text-[11px]" style={{ color: mutedCol }}>
                            {session
                              ? 'Add friends from Roadmap Rivals for 1-tap invites, or show QR to pair another device.'
                              : 'Sign in to add friends for 1-tap invites, or show QR to pair your device.'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setInviteOpen(false)}
                          aria-label="Close"
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md"
                          style={{ color: mutedCol }}
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                      <div className="flex flex-col gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setInviteOpen(false);
                            if (session) {
                              onClose();
                              navigate('/quant-plan');
                            } else {
                              setAuthOpen(true);
                            }
                          }}
                          className="btn-cta inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold"
                        >
                          <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                          {session ? 'Add Friends' : 'Sign in to Add Friends'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setInviteOpen(false);
                            setQrOpen(true);
                          }}
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold"
                          style={{ borderColor: borderCol, backgroundColor: chipBg, color: textCol }}
                        >
                          <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                          Show QR Code
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            {qrOpen && (
              <div
                className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-2.5 bg-slate-950/75 p-4 text-white backdrop-blur-xs"
                onClick={() => setQrOpen(false)}
              >
                <div
                  className="flex flex-col items-center gap-2 rounded-2xl border bg-white p-4 text-slate-900 shadow-2xl"
                  style={{ borderColor: '#cbd5e1' }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <QrCodeImage value={liveUrl} size={148} />
                  <div className="font-mono text-lg font-extrabold tracking-[0.16em]">{liveRoomId}</div>
                  <div className="flex w-full gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => void copyLiveLink()}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-blue-700"
                    >
                      {copiedLink ? <Check className="h-3 w-3" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />}
                      {copiedLink ? 'Copied!' : 'Copy Link'}
                    </button>
                    <a
                      href={liveUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center rounded-lg border border-slate-300 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      title="Open full-screen whiteboard"
                      aria-label="Open full-screen whiteboard"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                    <button
                      type="button"
                      onClick={() => setQrOpen(false)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      Done
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        ) : (
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={'Example:\nD = S × T\n(150 + 350) / 40 = 12.5 m/s\n12.5 × 18/5 = 45 km/h'}
            aria-label="Typed rough work"
            autoFocus
            className="h-full w-full resize-none bg-transparent p-3.5 font-mono text-[13px] leading-relaxed outline-none"
            style={{ color: textCol }}
          />
        )}
      </div>
    </aside>
  );

  return typeof document !== 'undefined' ? createPortal(sheetNode, document.body) : sheetNode;
}
