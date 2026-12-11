import { useEffect, useRef, useState } from 'react';
import { feedbackCategories, submitFeedback } from '@/api/domains/student-feedback';

export function useFeedback(onSent: () => void) {
  const [category, setCategory] = useState<typeof feedbackCategories[number]>('usage');
  const [message, setMessage] = useState('');
  const [screenshots, setScreenshots] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const locked = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function submit() {
    if (!message.trim() || locked.current) return;
    locked.current = true;
    setPending(true);
    setFailed(false);
    try {
      await submitFeedback({ category, message, screenshots });
      if (mounted.current) onSent();
    } catch {
      if (mounted.current) setFailed(true);
    } finally {
      locked.current = false;
      if (mounted.current) setPending(false);
    }
  }
  return { category, setCategory, message, setMessage, screenshots, setScreenshots, failed, pending, submit };
}
