import { E1RMScreen } from '@/features/history/E1RMScreen';
import { ShellHistoryPage } from '@/features/history/ShellHistoryPage';

export default function HistoryRoute() {
  return <ShellHistoryPage page="e1rm"><E1RMScreen /></ShellHistoryPage>;
}
