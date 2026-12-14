// Expo inlines the selected channel when bundling the application.
export const DISTRIBUTION_CHANNEL = process.env.EXPO_PUBLIC_ANDROID_CHANNEL === 'store' ? 'store' : 'direct';
