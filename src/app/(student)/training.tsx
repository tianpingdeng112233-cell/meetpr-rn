import { useUnboundShell } from '@/navigation/unbound-shell';
import { ShellPreview } from '@/navigation/ShellPreview';
import { TodayWorkoutView } from '@/features/training/TodayWorkoutView';

export default function StudentTrainingScreen() {
  return useUnboundShell() ? <ShellPreview page="training" /> : <TodayWorkoutView />;
}
