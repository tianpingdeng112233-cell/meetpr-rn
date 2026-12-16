import { studentAction, type StudentProps } from '@/analytics/student-action';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { AppState } from 'react-native';
import { create } from 'zustand';
import { chatRepository, type ExerciseRef } from '@/api/domains/chat';
import { useSessionStore } from '@/api/session';
import { createUUID } from '@/analytics/uuid';
import { isContentBlocked } from '@/api/client';
import { showToast } from '@/design/Toast';
import { getLocale, t } from '@/i18n';
import { SerialTaskQueue } from '@/features/training/serial-task-queue';

export type NoteVisit = { owner: string; visit_id: string; phase: StudentProps<'message'>['phase'] };
export function reportNote(reference: ExerciseRef, visit: NoteVisit | undefined, stage: StudentProps<'message'>['stage'], clientID?: string, messageID?: string) {
  if (!visit) return;
  studentAction('message', {
    kind:'note', stage, visit_id:visit.visit_id, phase:visit.phase, client_id:clientID, message_id:messageID,
    plan_day_id:reference.plan_day_id ?? undefined, plan_exercise_id:reference.plan_exercise_id ?? undefined,
    exercise_id:reference.exercise_id, offset_min:-new Date().getTimezoneOffset(),
  },visit.owner);
}

export type PendingExerciseNote = { analytics?:NoteVisit; studentId: string; coachId: string; clientID: string; body: string; exerciseRef: ExerciseRef; createdAt: string; failed?: boolean; blocked?: boolean };
export const useExerciseNoteOutbox = create<{ notes: PendingExerciseNote[] }>(() => ({ notes: [] }));
const storage = new SerialTaskQueue();
const key = (id: string) => `chat.exercise-notes.v1.${id}`;
export function exerciseNoteBody(reference: ExerciseRef, note: string, locale = getLocale()) {
  const [, month, day] = reference.day_date.split('-').map(Number);
  return `${locale.startsWith('zh') ? '[\u52a8\u4f5c\u7559\u8a00]' : '[Exercise note]'} ${reference.exercise_name} · ${month}/${day}\n${note}`;
}
function readNotes(studentId: string): Promise<PendingExerciseNote[]> {
  return AsyncStorage.getItem(key(studentId)).then(raw => JSON.parse(raw ?? '[]'));
}
function updateNotes(studentId: string, update?: (notes: PendingExerciseNote[]) => PendingExerciseNote[]) {
  return storage.enqueue(async () => {
    let notes = await readNotes(studentId);
    if (update) {
      notes = update(notes);
      await AsyncStorage.setItem(key(studentId), JSON.stringify(notes));
    }
    const pending = notes.filter(item => !item.blocked);
    if (useSessionStore.getState().user?.id === studentId) useExerciseNoteOutbox.setState({ notes: pending });
    return pending;
  });
}

function sameExercise(note: PendingExerciseNote, coachId: string, reference: ExerciseRef) {
  return note.coachId === coachId && note.exerciseRef.exercise_id === reference.exercise_id &&
    note.exerciseRef.day_date === reference.day_date && note.exerciseRef.plan_day_id === reference.plan_day_id &&
    note.exerciseRef.plan_exercise_id === reference.plan_exercise_id;
}
export async function blockedExerciseDraft(studentId: string, coachId: string, reference: ExerciseRef) {
  const notes = await storage.enqueue(() => readNotes(studentId));
  const note = notes.filter(item => item.blocked && sameExercise(item, coachId, reference)).at(-1);
  return note ? note.body.slice(note.body.indexOf('\n') + 1) : null;
}
const sessions = new Map<string, AbortController>();

export async function enqueueExerciseNote(studentId: string, coachId: string, exerciseRef: ExerciseRef, text: string, analytics?: NoteVisit) {
  const session = sessions.get(studentId);
  const note: PendingExerciseNote = { studentId, coachId, exerciseRef, body: exerciseNoteBody(exerciseRef, text), clientID: createUUID(), createdAt: new Date().toISOString() };
  if (!text.trim() || note.body.length > 4000) throw new Error('Invalid exercise note');
  if (analytics) {
    note.analytics = analytics;
    reportNote(exerciseRef, analytics, 'confirm', note.clientID);
  }
  await updateNotes(studentId, notes => [...notes.filter(item => !item.blocked || !sameExercise(item, coachId, exerciseRef)), note]);
  await deliver(note, session?.signal);
}

const flights = new Map<string, Promise<boolean>>();
function deliver(note: PendingExerciseNote, signal?: AbortSignal): Promise<boolean> {
  const existing = flights.get(note.clientID);
  if (existing) return existing;
  const { studentId } = note;
  const active = () => !signal?.aborted && useSessionStore.getState().user?.id === studentId;
  const flight = (async () => {
    if (!active()) return false;
    if (note.failed) reportNote(note.exerciseRef, note.analytics, 'retry', note.clientID);
    try {
      const { conversation } = await chatRepository.open(note.coachId);
      if (!active()) return false;
      const result = await chatRepository.sendExerciseNote(conversation.id, note);
      if (active()) reportNote(note.exerciseRef, note.analytics, 'accepted', note.clientID, result?.message?.id);
    } catch (error) {
      if (active()) reportNote(note.exerciseRef, note.analytics, 'failed', note.clientID);
      const blocked = isContentBlocked(error);
      await updateNotes(studentId, notes => notes.map(item => item.clientID === note.clientID ? { ...item, failed: !blocked, blocked } : item));
      if (blocked) {
        if (active()) showToast(t('chat.contentBlocked'), 'notice');
        throw error;
      }
      return false;
    }
    await updateNotes(studentId, notes => notes.filter(item => item.clientID !== note.clientID));
    return true;
  })().finally(() => flights.delete(note.clientID));
  flights.set(note.clientID, flight);
  return flight;
}

export async function flushExerciseNotes(studentId: string) {
  const signal = sessions.get(studentId)?.signal;
  const pending = await updateNotes(studentId);
  for (const note of pending) {
    if (signal?.aborted || note.studentId !== studentId || useSessionStore.getState().user?.id !== studentId) break;
    // Another flush may have settled this entry while an earlier one was sending.
    if (!useExerciseNoteOutbox.getState().notes.some(item => item.clientID === note.clientID)) continue;
    try { if (!await deliver(note, signal)) break; }
    catch (error) { if (!isContentBlocked(error)) throw error; }
  }
}
export function startExerciseNoteOutbox(studentId: string) {
  const session = new AbortController();
  sessions.set(studentId, session);
  const retry = () => { if (!session.signal.aborted) void flushExerciseNotes(studentId).catch(() => {}); };
  retry();
  const network = NetInfo.addEventListener(state => { if (state.isConnected && state.isInternetReachable !== false) retry(); });
  const app = AppState.addEventListener('change', state => { if (state === 'active') retry(); });
  const timer = setInterval(retry, 30_000);
  return () => {
    session.abort();
    if (sessions.get(studentId) === session) sessions.delete(studentId);
    network(); app.remove(); clearInterval(timer);
  };
}
