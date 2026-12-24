import storage from '@/demo/storage';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

export function useFinishReminder(studentId: string) {
  const client = useQueryClient();
  const key = `meetpr.finish-reminder.v1.${studentId}`;
  const queryKey = [key];
  const preference = useQuery({
    queryKey, enabled: Boolean(studentId),
    queryFn: async () => (await storage.getItem(key)) !== 'false',
  });
  const save = useMutation({
    mutationKey: queryKey,
    mutationFn: (enabled: boolean) => storage.setItem(key, String(enabled)),
    onSuccess: async (_, enabled) => {
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, enabled);
    },
  });
  return { enabled: preference.data ?? true, loading: preference.isPending, save };
}
