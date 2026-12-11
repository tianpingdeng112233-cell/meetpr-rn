import AsyncStorage from '@react-native-async-storage/async-storage';
import { localDateText } from '@/domain/plan/workout-date-policy';

const firstRunKey = 'meetResults.firstRun';
let initializing: Promise<string> | undefined;
export function firstMeetRun(today = localDateText(new Date())) {
  initializing ??= (async () => {
    const stored = await AsyncStorage.getItem(firstRunKey);
    if (stored) return stored;
    await AsyncStorage.setItem(firstRunKey, today);
    return today;
  })().finally(() => { initializing = undefined; });
  return initializing;
}

export const dismissalKey = (student: string, date: string) => 'meetResults.dismissed.' + student + '.' + date;
