import { FailureRepsDemo } from './FailureRepsDemo';
import { DaySkipDemo } from './DaySkipDemo';
import { memo } from 'react';
import { DateDemo } from './DateDemo';
import { HistoryDemo } from './HistoryDemo';
import { PickerDemo } from './PickerDemo';

export const demos = { dates: memo(DateDemo), history: memo(HistoryDemo), picker: memo(PickerDemo), failureReps: memo(FailureRepsDemo), daySkip: memo(DaySkipDemo) };
