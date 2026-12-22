import { registerStudentTelemetry } from '@/analytics/student-action';
import { expect, jest, test } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError } from '@/api/client';
import { chatRepository, type Conversation } from '@/api/domains/chat';
import { useSessionStore } from '@/api/session';
import { enqueueWeekDateMessage, blockedExerciseDraft, enqueueExerciseNote, flushExerciseNotes, useExerciseNoteOutbox } from '../exercise-note-outbox';

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-community/netinfo', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-community/netinfo/jest/netinfo-mock'));

test('a blocked exercise note remains an editable draft and is skipped by later retries', async () => {
  const studentId = 'student';
  const reference = { v: 1 as const, exercise_name: 'Squat', day_date: '2026-11-30', plan_day_id: null, plan_exercise_id: null, exercise_id: 'squat' };
  useSessionStore.setState({ user: { id: studentId, role: 'coached_student', phone: null, created_at: '' } });
  jest.spyOn(chatRepository, 'open').mockResolvedValue({ conversation: { id: 'conversation' } as Conversation });
  const send = jest.spyOn(chatRepository, 'sendExerciseNote').mockRejectedValue(new ApiError('backend', 'CONTENT_BLOCKED', { code: 'CONTENT_BLOCKED', status: 422 }));
  try {
    await expect(enqueueExerciseNote(studentId, 'coach', reference, 'draft')).rejects.toMatchObject({ code: 'CONTENT_BLOCKED' });
    await flushExerciseNotes(studentId);
    expect(useExerciseNoteOutbox.getState().notes).toEqual([]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(await blockedExerciseDraft(studentId, 'coach', reference)).toBe('draft');
  } finally {
    jest.restoreAllMocks(); useSessionStore.setState({ user: null }); await AsyncStorage.clear();
  }
});

test('note confirms once, retries after transport failure and reports a server receipt without user content', async () => {
  const events: Record<string,unknown>[] = [];
  registerStudentTelemetry({ scope: () => 'session', emit: props => events.push(props) });
  const studentId = 'student';
  const reference = { v: 1 as const, exercise_name: 'Private', day_date: '2026-11-30', plan_day_id: null, plan_exercise_id: null, exercise_id: 'squat' };
  useSessionStore.setState({ user: { id: studentId, role: 'coached_student', phone: null, created_at: '' } });
  jest.spyOn(chatRepository, 'open').mockResolvedValue({ conversation: { id: 'conversation' } as Conversation });
  const id = '4b872a32-b5b0-4a87-a437-71779b175464';
  jest.spyOn(chatRepository, 'sendExerciseNote').mockRejectedValueOnce(new Error('offline')).mockResolvedValue({message:{id}} as Awaited<ReturnType<typeof chatRepository.sendExerciseNote>>);
  try {
    await enqueueExerciseNote(studentId, 'coach', reference, 'Secret question', {owner:'session', visit_id:id, phase:'during'});
    await flushExerciseNotes(studentId);
    expect(events.map(event => event.stage)).toEqual(['confirm','failed','retry','accepted']);
    expect(events.at(-1)).toMatchObject({kind:'note',phase:'during',message_id:id,client_id:events[0].client_id});
    expect(JSON.stringify(events)).not.toMatch(/Private|Secret|squat/);
  } finally {
    jest.restoreAllMocks(); useSessionStore.setState({ user: null }); await AsyncStorage.clear();
  }
});

test('date notices use ordinary text and keep the same client id through outbox retries', async () => {
  useSessionStore.setState({ user: { id: 'student', role: 'coached_student', phone: null, created_at: '' } });
  jest.spyOn(chatRepository, 'open').mockResolvedValue({ conversation: { id: 'conversation', other_party: { display_name: 'Sam' } } as Conversation });
  const send = jest.spyOn(chatRepository, 'send').mockRejectedValueOnce(new ApiError('network', 'offline'))
    .mockResolvedValue({ message: { id: 'sent' } } as Awaited<ReturnType<typeof chatRepository.send>>);
  try {
    await enqueueWeekDateMessage('student', 'coach', 'fixed-id', 'W4 changed');
    await flushExerciseNotes('student');
    await flushExerciseNotes('student');
    expect(send.mock.calls).toEqual(Array(2).fill(['conversation', 'W4 changed', 'fixed-id']));
    expect(useExerciseNoteOutbox.getState().notes).toEqual([]);
  } finally {
    jest.restoreAllMocks(); useSessionStore.setState({ user: null }); await AsyncStorage.clear();
  }
});
