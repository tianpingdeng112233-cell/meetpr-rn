import { nativeApplicationVersion, nativeBuildVersion } from 'expo-application';
import { z } from 'zod';
import { authenticatedRequest, useSessionStore } from '../session';
import { prepareScreenshot } from '@/features/profile/prepare-screenshot';

export const feedbackCategories = ['catalog', 'usage', 'suggestion', 'complaint'] as const;
export const FeedbackRequest = z.object({
  category: z.enum(feedbackCategories),
  message: z.string().trim().min(1).max(500),
  screenshots: z.array(z.string().min(1)).max(3),
});
export const FeedbackResponse = z.object({ ok: z.literal(true) });

export async function submitFeedback(draft: z.input<typeof FeedbackRequest>) {
  const student = useSessionStore.getState().user?.id;
  if (!student) throw new Error('Feedback requires a signed-in student');
  const { category, message, screenshots } = FeedbackRequest.parse(draft);
  if (!nativeApplicationVersion || !nativeBuildVersion) throw new Error('Missing application version');
  // React Native also accepts file descriptors for multipart uploads.
  const body = new FormData() as FormData & {
    append(name: string, file: { uri: string; type: string; name: string }): void;
  };
  body.append('category', category);
  body.append('message', message);
  body.append('appVersion', nativeApplicationVersion);
  body.append('build', nativeBuildVersion);
  body.append('platform', 'android');
  const prepared: Awaited<ReturnType<typeof prepareScreenshot>>[] = [];
  try {
    for (const source of screenshots) {
      const image = await prepareScreenshot(source);
      prepared.push(image);
      body.append('screenshots', { uri: image.uri, type: 'image/jpeg', name: `screenshot-${prepared.length}.jpg` });
    }
    if (student !== useSessionStore.getState().user?.id) throw new Error('Feedback session changed');
    return await authenticatedRequest('/student/feedback', { method: 'POST', body, schema: FeedbackResponse });
  } finally {
    for (const image of prepared) {
      try { image.release(); } catch { /* Android may have already evicted the cache file. */ }
    }
  }
}
