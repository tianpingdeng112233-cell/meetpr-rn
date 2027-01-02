import { FailureRepsDemo } from './FailureRepsDemo';
import { VideoDemo } from './VideoDemo';
import { DaySkipDemo } from './DaySkipDemo';
import { memo } from 'react';
import { DateDemo } from './DateDemo';
import { HistoryDemo } from './HistoryDemo';
import { PickerDemo } from './PickerDemo';

export const demos = { dates: memo(DateDemo), history: memo(HistoryDemo), picker: memo(PickerDemo), failureReps: memo(FailureRepsDemo), video: memo(VideoDemo), daySkip: memo(DaySkipDemo) };
