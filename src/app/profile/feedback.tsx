import { useLocalSearchParams, useRouter } from 'expo-router';
import { FeedbackForm } from '@/features/profile/FeedbackForm';
import { t } from '@/i18n';

export default function FeedbackRoute() {
  const router = useRouter();
  const { missing, from } = useLocalSearchParams<{ missing?: string; from?: string }>();
  const initialMessage = missing ? t('feedback.missing', [missing]) : from === 'picker' ? '' : undefined;
  return <FeedbackForm catalog initialMessage={initialMessage} onBack={() => router.back()} />;
}
