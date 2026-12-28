import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  Eraser,
  ExternalLink,
  Hand,
  Highlighter,
  Maximize2,
  Minimize2,
  PenTool,
  QrCode,
  Send,
  Smartphone,
  Sparkles,
  Star,
  Trash2,
  Type,
  Undo2,
  Users,
  X,
} from 'lucide-react';
import { QrCodeImage } from '@/components/BoardQrModal';
import { emitToast } from '@/components/ToastHost';
import { WhiteboardCanvas } from '@/components/WhiteboardCanvas';
import { sendWhiteboardInvite, useOnlineFriendsStore } from '@/lib/friendInvites';
import {
  HIGHLIGHTER_PALETTE,
  WhiteboardRoomClient,
  buildBoardUrl,
  createInitialBoardState,
  detectDeviceKind,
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
  const { hunterName } = useAppStore();
  const session = useAppStore((s) => s.session);
  const favoriteFriendsRaw = useAppStore((s) => s.favoriteFriends);
  const favoriteFriends = favoriteFriendsRaw ?? EMPTY_FRIENDS;
  const onlineById = useOnlineFriendsStore((s) => s.onlineById);
  const knownPulsesById = useOnlineFriendsStore((s) => s.knownPulsesById);
  const invitableFriends = useMemo(() => {
    const map = new Map<string, { userId: string; name: string; online: boolean; fav: boolean }>();
    const myId = session?.userId ?? '';
    for (const f of favoriteFriends) {
      if (!f?.userId || f.userId === myId) continue;
      map.set(f.userId, { userId: f.userId, name: f.name, online: Boolean(onlineById[f.userId]), fav: true });
    }
    for (const p of Object.values(onlineById ?? {})) {
      if (!p?.userId || p.userId === myId) continue;
      const prev = map.get(p.userId);
      map.set(p.userId, { userId: p.userId, name: p.name || prev?.name || 'Friend', online: true, fav: Boolean(prev?.fav) });
    }
    for (const p of Object.values(knownPulsesById ?? {})) {
      if (!p?.userId || p.userId === myId || map.has(p.userId)) continue;
      map.set(p.userId, { userId: p.userId, name: p.name || 'Friend', online: false, fav: false });
    }
    return Array.from(map.values()).sort((a, b) => Number(b.online) - Number(a.online) || Number(b.fav) - Number(a.fav) || a.name.localeCompare(b.name));
  }, [favoriteFriends, onlineById, knownPulsesById, session?.userId]);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [mode, setMode] = useState<SheetMode>('draw');
  const [paper, setPaper] = useState<PaperStyle>('grid');
  const [expanded, setExpanded] = useState(false);
  const [peek, setPeek] = useState(false);
  const [eraser, setEraser] = useState(false);
  const [inkIdx, setInkIdx] = useState(0);
  const [penWidth, setPenWidth] = useState<number>(2);
  const [notes, setNotes] = useState('');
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
  const handledExternalInviteSeqRef = useRef<number>(0);
  const liveClientRef = useRef<WhiteboardRoomClient | null>(null);
  const peerId = useMemo(() => getOrCreatePeerId(), []);
  const peerColor = useMemo(() => pickPeerColor(peerId), [peerId]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const prevOpenRef = useRef<boolean>(false);
  const strokeRef = useRef<{ drawing: boolean; lastX: number; lastY: number; midX: number; midY: number; erasing: boolean }>({
    drawing: false,
    lastX: 0,
    lastY: 0,
    midX: 0,
    midY: 0,
    erasing: false,
  });
  const historyRef = useRef<ImageData[]>([]);
  const savedDataUrlRef = useRef<string | null>(null);
  const drawVersionRef = useRef(0);

  const isLightTheme =
    forceLight ||
    (typeof document !== 'undefined' &&
      (document.documentElement.getAttribute('data-theme') === 'light' ||
        document.documentElement.getAttribute('data-theme') === 'sepia'));

  const inks = isLightTheme ? LIGHT_INKS : DARK_INKS;
  const activeInk = inks[inkIdx % inks.length];

  // Resize local scratch canvas to crisp devicePixelRatio while preserving existing drawing
  const syncCanvasSize = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    const prevUrl =
      canvas.width > 0 && canvas.height > 0 ? canvas.toDataURL('image/png') : savedDataUrlRef.current;

    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const nextW = Math.round(rect.width * dpr);
    const nextH = Math.round(rect.height * dpr);
    if (canvas.width === nextW && canvas.height === nextH) return;

    canvas.width = nextW;
    canvas.height = nextH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const restoreSrc = savedDataUrlRef.current || prevUrl;
    if (restoreSrc) {
      const ver = drawVersionRef.current;
      const img = new Image();
      img.onload = () => {
        if (drawVersionRef.current !== ver) return;
        ctx.drawImage(img, 0, 0, rect.width, rect.height);
      };
      img.src = restoreSrc;
    }
  }, []);

  // Default straight to Pen whenever Rough Sheet opens (never leaves user stuck on Eraser or Type!)
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setEraser(false);
      setLiveTool('pen');
      if (!externalInvite) {
        const hasRemotePeer = livePeers.some((p) => p.peerId !== peerId);
        setMode(hasRemotePeer ? 'live' : 'draw');
      }
    }
    prevOpenRef.current = open;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Keep canvas resolution synced dynamically via ResizeObserver + iOS visualViewport resize
  useEffect(() => {
    if (!open || mode !== 'draw') return;
    const id = window.setTimeout(syncCanvasSize, 20);
    const id2 = window.setTimeout(syncCanvasSize, 260);
    const wrap = surfaceRef.current;
    const ro = wrap && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => syncCanvasSize()) : null;
    if (wrap && ro) ro.observe(wrap);
    window.addEventListener('resize', syncCanvasSize);
    window.visualViewport?.addEventListener('resize', syncCanvasSize);
    return () => {
      window.clearTimeout(id);
      window.clearTimeout(id2);
      ro?.disconnect();
      window.removeEventListener('resize', syncCanvasSize);
      window.visualViewport?.removeEventListener('resize', syncCanvasSize);
    };
  }, [open, mode, expanded, syncCanvasSize]);

  // Connect live room when activated (kept alive while sheet stays mounted so switching tabs/closing keeps pairing!)
  useEffect(() => {
    if (!liveRoomId) return;
    const init = createInitialBoardState(liveRoomId);
    init.theme = isLightTheme ? 'paper' : 'dark';
    init.hostPeerId = peerId;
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
        onPeers: setLivePeers,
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
        onVanishStart: (v) => setRemoteVanish((p) => ({ ...p, [v.id]: v })),
        onVanishChunk: (id, pts) =>
          setRemoteVanish((p) => {
            const c = p[id];
            return c ? { ...p, [id]: { ...c, pts: [...c.pts, ...pts] } } : p;
          }),
        onVanishEnd: (id) =>
          setRemoteVanish((p) => {
            const c = p[id];
            if (!c) return p;
            window.setTimeout(() => {
              setRemoteVanish((cur) => {
                if (!(id in cur)) return cur;
                const n = { ...cur };
                delete n[id];
                return n;
              });
            }, c.ttlMs + 120);
            return { ...p, [id]: { ...c, endedAt: Date.now() } };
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
    };
    // Intentionally connect once per roomId
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveRoomId]);

  const startLivePairing = () => {
    snapshotCanvas();
    setMode('live');
    if (!liveRoomId) {
      setLiveRoomId(generateRoomCode());
      setQrOpen(true);
    } else if (!livePeers.some((p) => p.peerId !== peerId)) {
      setQrOpen(true);
    }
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
    snapshotCanvas();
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

  // Persist canvas snapshot when closing or switching Draw <-> Type
  const snapshotCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (canvas && canvas.width > 0 && canvas.height > 0) {
      try {
        savedDataUrlRef.current = canvas.toDataURL('image/png');
      } catch {
        // ignore taint
      }
    }
  }, []);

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
        snapshotCanvas();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, qrOpen, onClose, snapshotCanvas]);

  const pushUndo = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || canvas.width === 0 || canvas.height === 0) return;
    try {
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      historyRef.current = [...historyRef.current.slice(-14), imgData];
      setUndoCount(historyRef.current.length);
    } catch {
      // ignore
    }
  };

  const handleUndo = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || historyRef.current.length === 0) return;
    const last = historyRef.current.pop();
    setUndoCount(historyRef.current.length);
    if (last) {
      ctx.putImageData(last, 0, 0);
      snapshotCanvas();
    }
  };

  const handleClear = () => {
    if (mode === 'type') {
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
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    pushUndo();
    drawVersionRef.current += 1;
    savedDataUrlRef.current = null;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  };

  const getLocalPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    syncCanvasSize();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic or cancelled pointer capture errors
    }
    const { x, y } = getLocalPos(e);
    const isErase = eraser || (e.pointerType === 'pen' && (e.button === 5 || (e.buttons & 32) !== 0));
    pushUndo();
    strokeRef.current = { drawing: true, lastX: x, lastY: y, midX: x, midY: y, erasing: isErase };
    const ctx = e.currentTarget.getContext('2d');
    if (!ctx) return;
    const pressureScale = e.pointerType === 'pen' && e.pressure > 0 ? 0.65 + e.pressure * 0.9 : 1;
    ctx.globalCompositeOperation = isErase ? 'destination-out' : 'source-over';
    ctx.fillStyle = activeInk;
    ctx.beginPath();
    ctx.arc(x, y, ((isErase ? penWidth * 4 : penWidth) * pressureScale) / 2, 0, Math.PI * 2);
    ctx.fill();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!strokeRef.current.drawing) return;
    e.preventDefault();
    const ctx = e.currentTarget.getContext('2d');
    if (!ctx) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const rawCoalesced = typeof e.nativeEvent.getCoalescedEvents === 'function' ? e.nativeEvent.getCoalescedEvents() : [];
    const samples = rawCoalesced.length > 0 ? rawCoalesced : [e.nativeEvent];
    const isErase = strokeRef.current.erasing;
    ctx.globalCompositeOperation = isErase ? 'destination-out' : 'source-over';
    ctx.strokeStyle = activeInk;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const ev of samples) {
      const x = ev.clientX - rect.left;
      const y = ev.clientY - rect.top;
      const mx = (strokeRef.current.lastX + x) / 2;
      const my = (strokeRef.current.lastY + y) / 2;
      const pressureScale = e.pointerType === 'pen' && ev.pressure > 0 ? 0.65 + ev.pressure * 0.9 : 1;
      ctx.lineWidth = (isErase ? penWidth * 4 : penWidth) * pressureScale;
      ctx.beginPath();
      ctx.moveTo(strokeRef.current.midX, strokeRef.current.midY);
      ctx.quadraticCurveTo(strokeRef.current.lastX, strokeRef.current.lastY, mx, my);
      ctx.stroke();
      strokeRef.current.lastX = x;
      strokeRef.current.lastY = y;
      strokeRef.current.midX = mx;
      strokeRef.current.midY = my;
    }
  };

  const handlePointerUp = () => {
    if (!strokeRef.current.drawing) return;
    strokeRef.current.drawing = false;
    snapshotCanvas();
  };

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
  const dotCol = isLightTheme ? 'rgba(15,23,42,0.14)' : 'rgba(248,250,252,0.14)';
  const gridCol = isLightTheme ? 'rgba(15,23,42,0.08)' : 'rgba(248,250,252,0.08)';

  const paperBgImage =
    paper === 'grid'
      ? `linear-gradient(to right, ${gridCol} 1px, transparent 1px), linear-gradient(to bottom, ${gridCol} 1px, transparent 1px)`
      : paper === 'dots'
        ? `radial-gradient(${dotCol} 1.25px, transparent 1.25px)`
        : 'none';

  const paperBgSize = paper === 'grid' ? '22px 22px' : paper === 'dots' ? '18px 18px' : undefined;
  const liveUrl = liveRoomId ? buildBoardUrl(liveRoomId) : '';
  const liveDotColor = liveStatus === 'live' ? '#10b981' : liveStatus === 'connecting' ? '#f59e0b' : '#fb7185';
  const curLivePage = liveBoard ? liveBoard.pages[liveBoard.activePage] ?? liveBoard.pages[0] : null;

  const sheetNode = (
    <aside
      role="dialog"
      aria-label="Rough Sheet scratchpad"
      onKeyDown={(e) => e.stopPropagation()}
      onTransitionEnd={syncCanvasSize}
      className={`fixed z-[70] flex flex-col overflow-hidden overscroll-none border shadow-2xl transition-[width,height] duration-200 ${
        expanded
          ? 'inset-3 rounded-2xl pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-[env(safe-area-inset-top)] sm:inset-6'
          : 'inset-x-0 bottom-0 h-[48dvh] rounded-t-2xl pb-[env(safe-area-inset-bottom)] md:inset-y-0 md:left-auto md:right-0 md:h-[100dvh] md:w-[35vw] md:rounded-none md:border-y-0 md:border-r-0 md:border-l md:pb-0'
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
        <div className="flex shrink-0 justify-center pt-1 pb-0.5 md:hidden" aria-hidden="true">
          <span className="h-1 w-9 rounded-full opacity-35" style={{ backgroundColor: mutedCol }} />
        </div>
      )}
      {/* Compact Single-Row Header Bar (prevents wrapping on iPhone 16 Pro Max portrait) */}
      <div
        className="flex shrink-0 flex-nowrap items-center justify-between gap-1.5 overflow-x-auto border-b px-2.5 py-1.5 no-scrollbar sm:px-3 sm:py-2"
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
                snapshotCanvas();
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
              title="Pair phone stylus or share board link with a friend"
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: mode === 'live' ? activeBg : 'transparent',
                color: mode === 'live' ? '#fff' : mutedCol,
              }}
            >
              <Smartphone className="h-3 w-3" aria-hidden="true" />
              Phone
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
            className="rounded-md border px-2 py-1 text-[10.5px] font-semibold"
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
              snapshotCanvas();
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
            onClick={() => {
              snapshotCanvas();
              onClose();
            }}
            aria-label="Close rough sheet"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border"
            style={{ borderColor: borderCol, backgroundColor: chipBg, color: mutedCol }}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Tool Strip (single scrollable row on mobile so canvas keeps max writing height!) */}
      <div
        className="flex shrink-0 flex-nowrap items-center justify-between gap-1.5 overflow-x-auto border-b px-2.5 py-1.5 no-scrollbar sm:flex-wrap sm:px-3"
        style={{ borderColor: borderCol, backgroundColor: chipBg }}
      >
        {mode === 'draw' ? (
          <>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                aria-label="Pen"
                aria-pressed={!eraser}
                onClick={() => setEraser(false)}
                className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border px-2 text-[10.5px] font-bold"
                style={{
                  borderColor: !eraser ? activeBg : borderCol,
                  backgroundColor: !eraser ? activeBg : 'transparent',
                  color: !eraser ? '#fff' : mutedCol,
                }}
              >
                <PenTool className="h-3 w-3" aria-hidden="true" />
                Pen
              </button>
              {inks.map((c, idx) => {
                const selected = !eraser && inkIdx === idx;
                return (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Ink color ${idx + 1}`}
                    onClick={() => {
                      setEraser(false);
                      setInkIdx(idx);
                    }}
                    className="h-5 w-5 rounded-full border-2 transition-transform"
                    style={{
                      backgroundColor: c,
                      borderColor: selected ? activeBg : borderCol,
                      transform: selected ? 'scale(1.15)' : undefined,
                    }}
                  />
                );
              })}
              <span className="mx-0.5 h-4 w-[1px]" style={{ backgroundColor: borderCol }} aria-hidden="true" />
              {PEN_WIDTHS.map((w) => {
                const on = !eraser && penWidth === w;
                return (
                  <button
                    key={w}
                    type="button"
                    aria-label={`Pen size ${w}`}
                    onClick={() => {
                      setEraser(false);
                      setPenWidth(w);
                    }}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md border"
                    style={{
                      borderColor: on ? activeBg : 'transparent',
                      backgroundColor: on ? (forceLight ? '#dbeafe' : 'var(--accent-bg)') : 'transparent',
                    }}
                  >
                    <span className="rounded-full" style={{ width: w + 3, height: w + 3, backgroundColor: activeInk }} />
                  </button>
                );
              })}
              <button
                type="button"
                aria-label="Eraser"
                aria-pressed={eraser}
                onClick={() => setEraser((v) => !v)}
                className="inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10.5px] font-semibold"
                style={{
                  borderColor: eraser ? activeBg : borderCol,
                  backgroundColor: eraser ? activeBg : 'transparent',
                  color: eraser ? '#fff' : mutedCol,
                }}
              >
                <Eraser className="h-3 w-3" aria-hidden="true" />
                Erase
              </button>
            </div>

            <div className="flex items-center gap-1">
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
                disabled={undoCount === 0}
                onClick={handleUndo}
                aria-label="Undo stroke"
                className="inline-flex h-6 w-6 items-center justify-center rounded-md border disabled:opacity-35"
                style={{ borderColor: borderCol, color: textCol }}
              >
                <Undo2 className="h-3 w-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleClear}
                aria-label="Clear sheet"
                className="inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10.5px] font-semibold"
                style={{ borderColor: borderCol, color: forceLight ? '#dc2626' : 'var(--danger)' }}
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                Clear
              </button>
            </div>
          </>
        ) : mode === 'live' ? (
          <div className="flex w-full flex-col gap-1.5 text-[11px]">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5">
                <span
                  className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-bold"
                  style={{ borderColor: borderCol, color: textCol }}
                >
                  <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: liveDotColor }} aria-hidden="true" />
                  {liveRoomId}
                </span>
                <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold" style={{ color: mutedCol }}>
                  <Users className="h-3 w-3" aria-hidden="true" />
                  {Math.max(1, livePeers.length)}
                </span>
                {questionSnapshot &&
                  Object.values(livePeerAnswers[questionSnapshot.id || questionSnapshot.prompt.slice(0, 64)] ?? {})
                    .filter((a) => a.peerId !== peerId)
                    .map((pa) => {
                      const ok = pa.ok === true;
                      const bad = pa.ok === false;
                      return (
                        <span
                          key={pa.peerId}
                          className="inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-bold"
                          style={{
                            borderColor: ok ? '#10b981' : bad ? '#ef4444' : pa.color,
                            backgroundColor: ok ? 'rgba(16,185,129,0.14)' : bad ? 'rgba(239,68,68,0.14)' : chipBg,
                            color: ok ? '#059669' : bad ? '#dc2626' : textCol,
                          }}
                        >
                          {pa.name}: {String.fromCharCode(65 + pa.choice)}
                          {ok ? ' ✓' : bad ? ' ✗' : ''}
                        </span>
                      );
                    })}
                <button
                  type="button"
                  onClick={() => setQrOpen((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold"
                  style={{
                    borderColor: qrOpen ? activeBg : borderCol,
                    backgroundColor: qrOpen ? activeBg : 'transparent',
                    color: qrOpen ? '#fff' : textCol,
                  }}
                >
                  <QrCode className="h-3 w-3" aria-hidden="true" />
                  QR
                </button>
                {questionSnapshot && (
                  <button
                    type="button"
                    onClick={pushCurrentQuestion}
                    className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold"
                    style={{ borderColor: borderCol, color: activeBg }}
                    title="Send this question to phone & friend board"
                  >
                    <Send className="h-3 w-3" aria-hidden="true" />
                    Send Q
                  </button>
                )}
                {session && invitableFriends.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setInviteOpen((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold"
                    style={{
                      borderColor: inviteOpen ? '#f59e0b' : borderCol,
                      backgroundColor: inviteOpen ? 'rgba(245,158,11,0.16)' : 'transparent',
                      color: inviteOpen ? '#d97706' : textCol,
                    }}
                    title="Directly invite a friend without sharing code"
                  >
                    <Star className="h-3 w-3" fill="#f59e0b" style={{ color: '#f59e0b' }} aria-hidden="true" />
                    Invite
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void copyLiveLink()}
                  className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold"
                  style={{ borderColor: borderCol, color: textCol }}
                >
                  {copiedLink ? <Check className="h-3 w-3" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />}
                  {copiedLink ? 'Copied' : 'Link'}
                </button>
                <a
                  href={liveUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md border"
                  style={{ borderColor: borderCol, color: textCol }}
                  title="Open full-screen whiteboard"
                  aria-label="Open full-screen whiteboard"
                >
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
                <button
                  type="button"
                  onClick={handleClear}
                  aria-label="Clear live board page"
                  className="inline-flex h-6 items-center gap-1 rounded-md border px-1.5 text-[10.5px] font-semibold"
                  style={{ borderColor: borderCol, color: forceLight ? '#dc2626' : 'var(--danger)' }}
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Handy Live Quick Tools: Pen · Mark · Erase · Explain (neon vanishing red) · Pan + Fit + Undo */}
            {inviteOpen && session && invitableFriends.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 border-t pt-1.5" style={{ borderColor: borderCol }}>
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
                        emitToast(ok ? `Invited ${f.name}!` : `Could not reach ${f.name}.`, ok ? 'success' : 'warning');
                      }}
                      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold hover:opacity-85"
                      style={{ borderColor: borderCol, backgroundColor: surfaceBg, color: textCol }}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: f.online ? '#10b981' : '#94a3b8' }}
                        aria-hidden="true"
                      />
                      {f.fav && <Star className="h-2.5 w-2.5" fill="#f59e0b" style={{ color: '#f59e0b' }} aria-hidden="true" />}
                      {f.name}
                    </button>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-1.5 border-t pt-1.5" style={{ borderColor: borderCol }}>
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'pen', label: 'Pen', icon: PenTool, accent: activeBg },
                    { id: 'highlighter', label: 'Mark', icon: Highlighter, accent: HIGHLIGHTER_PALETTE[liveHlIdx % HIGHLIGHTER_PALETTE.length] },
                    { id: 'eraser', label: 'Erase', icon: Eraser, accent: activeBg },
                    { id: 'laser', label: 'Explain', icon: Sparkles, accent: '#ff1900' },
                    { id: 'pan', label: 'Pan', icon: Hand, accent: activeBg },
                  ] as const
                ).map((t) => {
                  const on = liveTool === t.id;
                  const tinted = t.id === 'laser' || t.id === 'highlighter';
                  return (
                    <button
                      key={t.id}
                      type="button"
                      title={t.label}
                      aria-label={t.label}
                      aria-pressed={on}
                      onClick={() => setLiveTool(t.id)}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md border"
                      style={{
                        backgroundColor: on ? t.accent : 'transparent',
                        borderColor: on ? t.accent : borderCol,
                        color: on ? (t.accent === '#ffd60a' ? '#0f172a' : '#fff') : tinted ? t.accent : mutedCol,
                      }}
                    >
                      <t.icon className="h-3 w-3" aria-hidden="true" />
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
                      className="h-4 w-4 rounded-full border"
                      style={{
                        backgroundColor: c,
                        borderColor: on ? activeBg : borderCol,
                        transform: on ? 'scale(1.18)' : undefined,
                      }}
                    />
                  );
                })}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setLiveFitSignal((n) => n + 1)}
                  title="Fit phone strokes into view"
                  className="rounded-md border px-1.5 py-0.5 text-[10px] font-bold"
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
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md border disabled:opacity-35"
                  style={{ borderColor: borderCol, color: textCol }}
                >
                  <Undo2 className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex w-full items-center justify-between text-[11px]" style={{ color: mutedCol }}>
            <span>Quick rough work — ratios, algebra, multiplication</span>
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold"
              style={{ borderColor: borderCol, color: forceLight ? '#dc2626' : 'var(--danger)' }}
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
              Clear
            </button>
          </div>
        )}
      </div>

      {/* Surface Area */}
      <div
        ref={surfaceRef}
        className="relative min-h-0 flex-1 overflow-hidden"
        style={{
          backgroundImage: mode === 'draw' ? paperBgImage : 'none',
          backgroundSize: mode === 'draw' ? paperBgSize : undefined,
        }}
      >
        {mode === 'draw' ? (
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onPointerLeave={handlePointerUp}
            className="absolute inset-0 block h-full w-full cursor-crosshair touch-none select-none"
            style={{ touchAction: 'none' }}
            aria-label="Drawing canvas for rough work"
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
                  <QrCodeImage value={liveUrl} size={156} />
                  <div className="font-mono text-lg font-extrabold tracking-[0.16em]">{liveRoomId}</div>
                  <p className="max-w-[230px] text-center text-[11px] leading-snug text-slate-600">
                    Scan on phone to write with stylus, or share link with a friend. Strokes mirror here live.
                  </p>
                  <div className="flex w-full gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void copyLiveLink()}
                      className="flex-1 rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-blue-700"
                    >
                      {copiedLink ? 'Copied Link!' : 'Copy Link'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setQrOpen(false)}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      Hide QR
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
