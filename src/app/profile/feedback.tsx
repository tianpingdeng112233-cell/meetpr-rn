import { useLocalSearchParams, useRouter } from 'expo-router';
import { FeedbackForm } from '@/features/profile/FeedbackForm';
import { t } from '@/i18n';

export default function FeedbackRoute() {
  const router = useRouter();
  const { missing, from } = useLocalSearchParams<{ missing?: string; from?: string }>();
  const topic = missing ? 'catalog' : from === 'picker' ? null : 'usage';
  return <FeedbackForm topic={topic} initialMessage={missing && t('feedback.missing', [missing])} onBack={() => router.back()} />;
}
