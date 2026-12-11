import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type PropsWithChildren, useEffect, useState } from 'react';
import { useSessionStore } from './session';

export function ApiQueryProvider({ children }: PropsWithChildren) {
  const accountId = useSessionStore(state => state.user?.id);
  return <AccountQueryProvider key={accountId ?? 'anonymous'}>{children}</AccountQueryProvider>;
}

function AccountQueryProvider({ children }: PropsWithChildren) {
  const [client] = useState(() => new QueryClient());
  useEffect(() => () => client.clear(), [client]);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

export const QueryProvider = ApiQueryProvider;
