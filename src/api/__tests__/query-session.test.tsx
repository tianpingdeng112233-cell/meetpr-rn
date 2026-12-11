import { expect, test } from '@jest/globals';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { bindKeys } from '../domains/bind';
import { QueryProvider } from '../query';
import { useSessionStore } from '../session';

test('the next student cannot read a suspended student’s cached binding or late cache writes', async () => {
  let client!: QueryClient;
  let observed: string | undefined;
  function Reader() {
    client = useQueryClient();
    observed = useQuery<string>({ queryKey: bindKeys.mine, enabled: false, gcTime: Infinity }).data;
    return null;
  }
  const student = { id: 'A', phone: null, role: 'coached_student' as const, created_at: '' };
  useSessionStore.setState({ user: student, status: 'authenticated' });
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<QueryProvider><Reader /></QueryProvider>); });
  const first = client;
  try {
    first.setQueryData(bindKeys.mine, 'coach A');
    await act(async () => useSessionStore.setState({ user: null, status: 'anonymous' }));
    await act(async () => useSessionStore.setState({ user: { ...student, id: 'B' }, status: 'authenticated' }));
    first.setQueryData(bindKeys.mine, 'late A response');
    expect(client.getQueryData(bindKeys.mine)).toBeUndefined();
    await act(async () => {
      client.setQueryData(bindKeys.mine, 'coach B');
      await new Promise(resolve => setTimeout(resolve, 10));
    });
    expect(observed).toBe('coach B');
  } finally {
    act(() => view.unmount());
    first.clear();
    useSessionStore.setState({ user: null, status: 'anonymous' });
  }
});
