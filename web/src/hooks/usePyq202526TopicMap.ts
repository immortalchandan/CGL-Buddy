import { useEffect, useState } from 'react';
import {
  getCachedPyq202526TopicMap,
  loadPyq202526Bank,
  subscribePyq202526Ready,
} from '@/lib/banks';

/**
 * Loads `pyq_2025_26.json` once and returns its canonical `questionId -> topic` map.
 * Used by Dashboard, Roadmap, and Rivals so stale/removed `PYQ2526-*` IDs in `solvedById`
 * never inflate chapter progress or prematurely unlock the next chapter.
 */
export function usePyq202526TopicMap(): Map<string, string> | null {
  const [topicMap, setTopicMap] = useState<Map<string, string> | null>(() =>
    getCachedPyq202526TopicMap()
  );

  useEffect(() => {
    const sync = () => {
      const m = getCachedPyq202526TopicMap();
      if (m) setTopicMap(m);
    };
    sync();
    const unsub = subscribePyq202526Ready(sync);
    if (!getCachedPyq202526TopicMap()) {
      void loadPyq202526Bank().catch(() => undefined);
    }
    return unsub;
  }, []);

  return topicMap;
}
