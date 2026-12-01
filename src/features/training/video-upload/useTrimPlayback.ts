import { useCallback, useEffect, useRef, useState } from 'react';
import { type VideoRef } from 'react-native-video';
import { VIDEO_MAX_DURATION_SECONDS } from './model';
import { createTrimSelection, isTrimSelectionValid, moveTrimEnd, moveTrimStart } from './trim-selection';

/** The same seek gate, handle rules and playback bounds serve both trim presentations. */
export function useTrimPlayback(loop: boolean) {
  const player = useRef<VideoRef>(null);
  const [selection, setSelection] = useState(() => createTrimSelection(0, VIDEO_MAX_DURATION_SECONDS));
  const [loaded, setLoaded] = useState(false);
  const [playing, setPlaying] = useState(loop);
  const positionRef = useRef(0);
  const [position, setPosition] = useState(0);
  const updatePosition = (seconds: number) => { positionRef.current = seconds; setPosition(seconds); };
  const pendingSeek = useRef<number | null>(null);
  const dragSeekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queuedSeek = useRef<{ seconds: number; fromHandle: boolean } | null>(null);
  const inFlight = useRef<number | null>(null);
  const lastDragSeekAt = useRef(-Infinity);
  const dragging = useRef(false);
  const clearDragSeek = useCallback(() => {
    if (dragSeekTimer.current !== null) clearTimeout(dragSeekTimer.current);
    dragSeekTimer.current = null;
    queuedSeek.current = null;
    inFlight.current = null;
    lastDragSeekAt.current = -Infinity;
    dragging.current = false;
  }, []);
  useEffect(() => clearDragSeek, [clearDragSeek]);
  const ready = loaded && isTrimSelectionValid(selection);
  const initialize = useCallback((duration: number) => {
    clearDragSeek();
    setSelection(createTrimSelection(duration, VIDEO_MAX_DURATION_SECONDS));
    positionRef.current = 0;
    setPosition(0);
    pendingSeek.current = null;
  }, [clearDragSeek]);
  const reset = useCallback(() => {
    initialize(0);
    setLoaded(false);
    setPlaying(loop);
  }, [initialize, loop]);
  const flushDragSeek = useCallback(function flush() {
    if (dragSeekTimer.current !== null) clearTimeout(dragSeekTimer.current);
    dragSeekTimer.current = null;
    const target = queuedSeek.current;
    if (target === null) return;
    // Android may omit onSeek for a buffered, paused seek. Keep dragging responsive.
    const interval = target.fromHandle && inFlight.current !== null ? 350 : 100;
    const delay = interval - (performance.now() - lastDragSeekAt.current);
    if (delay > 0) {
      dragSeekTimer.current = setTimeout(flush, delay);
      return;
    }
    queuedSeek.current = null;
    inFlight.current = target.fromHandle ? target.seconds : null;
    lastDragSeekAt.current = performance.now();
    player.current?.seek(target.seconds, 0.1);
  }, []);
  const seek = (seconds: number, exact = true, fromHandle = false) => {
    const sameMillisecond = Math.round(positionRef.current * 1000) === Math.round(seconds * 1000);
    if (!exact && !playing && sameMillisecond) {
      updatePosition(seconds);
      return;
    }
    // The duration is an exclusive boundary; the displayed frame is just inside it.
    const previewSeconds = seconds === selection.sourceDurationSeconds ? Math.max(0, seconds - 0.001) : seconds;
    pendingSeek.current = seconds;
    updatePosition(seconds);
    if (exact) {
      clearDragSeek();
      player.current?.seek(previewSeconds, 0);
      return;
    }
    dragging.current = true;
    queuedSeek.current = { seconds: previewSeconds, fromHandle };
    if (dragSeekTimer.current === null) flushDragSeek();
  };
  const rewind = () => { setPlaying(loop); seek(selection.startSeconds); };
  const move = (edge: 'start' | 'end', seconds: number, exact = true) => {
    setPlaying(false);
    const next = edge === 'start' ? moveTrimStart(selection, seconds) : moveTrimEnd(selection, seconds);
    setSelection(next);
    seek(edge === 'start' ? next.startSeconds : next.endSeconds, exact, true);
  };
  const scrub = (seconds: number, exact = true) => {
    setPlaying(false);
    seek(Math.max(0, Math.min(selection.sourceDurationSeconds, seconds)), exact);
  };
  const toggle = () => {
    if (playing) { setPlaying(false); return; }
    if (isTrimSelectionValid(selection) && (!Number.isFinite(positionRef.current) || positionRef.current < selection.startSeconds || positionRef.current >= selection.endSeconds)) seek(selection.startSeconds);
    setPlaying(true);
  };
  const onSeek = ({ seekTime }: { seekTime: number }) => {
    if (inFlight.current !== null && Math.abs(seekTime - inFlight.current) < 0.002) {
      inFlight.current = null;
      flushDragSeek();
    }
    // Superseded handle seeks must not unlock a newer seek.
    if (!dragging.current && pendingSeek.current !== null && Math.abs(seekTime - pendingSeek.current) < 0.002) {
      updatePosition(pendingSeek.current);
      pendingSeek.current = null;
    }
  };
  const onProgress = ({ currentTime }: { currentTime: number }) => {
    if (!playing || dragging.current || pendingSeek.current !== null || !Number.isFinite(currentTime)) return;
    updatePosition(currentTime);
    if (playing && isTrimSelectionValid(selection) && currentTime >= selection.endSeconds - 0.03) rewind();
  };
  const onEnd = () => { if (playing && pendingSeek.current === null && isTrimSelectionValid(selection)) rewind(); };
  return { player, position, scrub, selection, ready, playing, setPlaying, initialize, reset, move, toggle,
    onLoad: () => setLoaded(true), onSeek, onProgress, onEnd };
}
