export const MEET_EVENTS = ['three_lift', 'bench', 'deadlift'] as const;
export type MeetEvent = typeof MEET_EVENTS[number];

export function singleLift(event?: MeetEvent) {
  return event === 'bench' || event === 'deadlift' ? event : null;
}
