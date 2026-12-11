import { TrainingHistoryScreen } from '@/features/history/TrainingHistoryScreen';
import { ShellHistoryPage } from '@/features/history/ShellHistoryPage';

export default function HistoryRoute() {
  return <ShellHistoryPage page="history"><TrainingHistoryScreen /></ShellHistoryPage>;
}
