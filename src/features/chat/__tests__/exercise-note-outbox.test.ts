import { expect, jest, test } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError } from '@/api/client';
import { chatRepository, type Conversation } from '@/api/domains/chat';
import { useSessionStore } from '@/api/session';
import { blockedExerciseDraft, enqueueExerciseNote, flushExerciseNotes, useExerciseNoteOutbox } from '../exercise-note-outbox';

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
