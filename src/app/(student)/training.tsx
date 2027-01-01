import { useIsFocused } from 'expo-router';
import { PhoneDialog } from '@/features/account/PhoneDialog';
import { useTrainingPhonePrompt } from '@/features/update-notes/use-update-notes';
import { useUnboundShell } from '@/navigation/unbound-shell';
import { ShellPreview } from '@/navigation/ShellPreview';
import { TodayWorkoutView } from '@/features/training/TodayWorkoutView';

export default function StudentTrainingScreen() {
  return useUnboundShell() ? <Preview /> : <TodayWorkoutView />;
}

function Preview() {
  const focused = useIsFocused();
  const shell = useUnboundShell();
  const phone = useTrainingPhonePrompt(focused && !shell?.detailsOpen);
  return <><ShellPreview page="training" />{phone && <PhoneDialog close={phone.close} />}</>;
}
