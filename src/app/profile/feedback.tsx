import { useRouter } from 'expo-router';
import { FeedbackForm } from '@/features/profile/FeedbackForm';

export default function FeedbackPage() {
  const router = useRouter();
  return <FeedbackForm onBack={() => router.back()} />;
}
