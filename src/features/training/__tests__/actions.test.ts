import { expect, jest, test } from '@jest/globals';
import { registerStudentTelemetry, recordReview } from '@/analytics/student-action';
import { type AnalyticsProperties } from '@/analytics/types';
import { day, set } from '@/domain/plan/test-fixtures';
import { buildAllDaySheet } from '../all-day-sheet';
import { rowContext, TrainingActions } from '../training-actions';
import { addStudentExercises } from '../drafts';
import { beginDelivery } from '../video-upload/telemetry';
import { RestTimerSession } from '../rest-timer-session';

const exercise = { id: 'exercise', plan_day_id:'day', exercise_id:'squat', sort_order:0, is_main_lift:true, notes:null,
  sets:[set({ id:'one', target_value:'100' }),set({id:'two',set_number:2,target_value:'110'})] };
const [first,second] = buildAllDaySheet(day('day',{exercises:[exercise]}),[],[]).exercises[0].rows;
function capture() {
  const events: AnalyticsProperties[] = [];
  registerStudentTelemetry({scope:()=> 'owner',emit:p=>events.push(p)});
  return events;
}
test('edits settle once, preserve the first source and detect an actual return without values', () => {
  const events = capture();
  const actions = new TrainingActions();
  const changed = {...first,weightText:'112.5'};
  actions.edit(first,changed,'weight');
  actions.edit(changed,changed,'weight');
  actions.edit(changed,first,'weight');
  expect(events).toMatchObject([
    {action:'field_edit',source:'coach',count:1,direction:'up',is_reverted:false},
    {action:'field_edit',source:'coach',count:2,direction:'same',is_reverted:true},
  ]);
  expect(JSON.stringify(events)).not.toContain('112.5');
});
test('partial hold and later single correction retain original method and actual counts', () => {
  const events = capture();
  const actions = new TrainingActions();
  actions.complete('single',[first]);
  actions.hold([{...first,status:'complete'},second]);
  actions.complete('single',[{...second,status:'complete'}]);
  expect(events.filter(e=>e.action==='completion').map(e=>[e.method,e.affected])).toEqual([['single',1],['partial_all',1],['single',1]]);
  expect(events.at(-1)).toMatchObject({action:'set_result',method:'partial_all',is_corrected:true,outcome:'failed'});
});
test('a timer records effective deltas, foreground expiry and workout interruption, without its body', () => {
  const events = capture();
  let ms = 0;
  const timer = new RestTimerSession({show:()=>{},hide:()=>{},consumeState:()=>({skipped:false,endAtEpochMs:null})},()=>ms);
  timer.start(120,'private',{kind:'main',preset_sec:180},'set-1');
  timer.adjust(15); timer.adjust(-15);
  ms=120000; timer.tick(); timer.tick(); timer.close();
  timer.start(60,'private',{kind:'accessory',preset_sec:60},'set-2'); timer.completeToday();
  expect(events.map(e=>e.stage)).toEqual(['start','add','subtract','elapsed','start','workout_end']);
  expect(events[0]).toMatchObject({kind:'main',preset_sec:180,start_sec:120});
  expect(JSON.stringify(events)).not.toContain('private');
});
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));

test('extra set copies and percentage calculations have explicit origins, blanks and histories stay distinct', () => {
  const events = capture();
  const actions = new TrainingActions();
  const extra = {...first,kind:'extra' as const,stableSetId:'extra:day:3'};
  actions.copied(extra);
  const pct = {...first,stableSetId:'pct',planSet:set({load_mode:'pct',target_pct:'75'})};
  const unknown = {...first,stableSetId:'free',planSet:set({load_mode:'free_weight'})};
  for (const row of [extra,pct,unknown,{...first,stableSetId:'blank',weightText:''},{...second,weightPrefilledFromHistory:true}]) {
    actions.edit(row,{...row,weightText:'125'},'weight');
  }
  expect(events.map(e=>e.source)).toEqual(['copied','calculated','unknown','student','inherited']);
});
test('a fill preserves the original field for later manual edits and counts affected groups only once', () => {
  const events = capture();
  const actions = new TrainingActions();
  actions.fill(first,[second],'weight','down');
  actions.edit({...second,weightText:first.weightText},second,'weight');
  expect(events).toMatchObject([{action:'field_edit',set_index:1,source:'coach',direction:'down'}, {action:'fill',affected:1},{action:'field_edit',source:'coach',direction:'same',is_reverted:true}]);
  expect(events[0].operation_id).toBe(events[1].operation_id);
});

test.each(['exercise','single','hold'] as const)('%s ignores a delayed result after a login switch or newly granted consent',method=>{
  const events:AnalyticsProperties[]=[];
  let scope:string|undefined;
  registerStudentTelemetry({scope:()=>scope,emit:event=>events.push(event)});
  const actions = new TrainingActions();
  const inactive = actions.prepareResult(method);
  scope='owner:A';
  inactive([first]);
  const pending=actions.prepareResult(method);
  scope='owner:B';
  pending([first]);
  expect(events).toEqual([]);
  actions.prepareResult(method)([first]);
  expect(events.map(e=>e.action)).toEqual(['completion','set_result']);
});


test('an unsaved student exercise retains the day, exercise and row in the video confirmation without a synthetic ID', () => {
  const events = capture();
  const plan_day_id = '10000000-0000-4000-8000-000000000001';
  const exercise_id = '10000000-0000-4000-8000-000000000002';
  const row = addStudentExercises(day(plan_day_id, { exercises: [] }), [exercise_id], [])![0];
  const delivery = beginDelivery(rowContext(row), 'album');
  expect(events).toMatchObject([{action:'delivery',stage:'confirm',send_id:delivery?.id,plan_day_id,exercise_id,set_index:0}]);
  expect(events[0]).not.toHaveProperty('plan_exercise_id');
  expect(events[0]).not.toHaveProperty('set_id');
  expect(events[0]).not.toHaveProperty('set_log_id');
});

test('134 review exposures are consent gated and unique per account, day and entry, opens repeat', () => {
  let owner: string | undefined;
  const events: AnalyticsProperties[] = [];
  registerStudentTelemetry({ scope: () => owner, emit: event => events.push(event) });
  const day = '40000000-0000-4000-8000-000000000000';
  recordReview(day, 'dock', 'shown');
  recordReview(day, 'dock', 'open');
  expect(events).toHaveLength(0);
  owner = 'student';
  for (const entry of ['reward', 'dock'] as const) {
    recordReview(day, entry, 'shown');
    recordReview(day, entry, 'shown');
    recordReview(day, entry, 'open');
    recordReview(day, entry, 'open');
  }
  expect(events).toEqual(['reward','dock'].flatMap(entry => ['shown','open','open'].map(stage =>
    ({ action: 'review', stage, entry, plan_day_id: day }))));
  recordReview('40000000-0000-4000-8000-000000000001', 'dock', 'shown');
  owner = 'another';
  recordReview(day, 'dock', 'shown');
  expect(events).toHaveLength(8);
});
