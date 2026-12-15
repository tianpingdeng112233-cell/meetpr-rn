import { afterEach, jest, expect, test } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { configure, flushNow, resetAnalyticsForTests, track } from '../client';
import { persistPrivacyNoticeConfirmation } from '../storage';
import { AnalyticsEvent, type AnalyticsBatchEnvelope } from '../types';
import { studentAction, studentScope } from '../student-action';

const id = 'aaaaaaaa-0000-4000-8000-000000000001';
afterEach(() => resetAnalyticsForTests());

test('Android produces a wire-compatible mixed batch without free text or local identifiers', async () => {
  await persistPrivacyNoticeConfirmation();
  const batches: AnalyticsBatchEnvelope[] = [];
  await configure({ appVersion:'1.0', build:'126', fetch:async (_url, request) => {
    if (request?.body) batches.push(JSON.parse(String(request.body)));
    return { status:request?.body ? 204:200, json:async () => ({enabled:true,sample_rate:1}) } as Response;
  } });
  await track(AnalyticsEvent.BindCoachAction, { stage:'submitted' });
  await track(AnalyticsEvent.OnboardingStep, { step_index:1, step_name:'basics' });
  await track(AnalyticsEvent.OnboardingComplete, { n_steps_filled:4, used_draft_resume:false });
  await track(AnalyticsEvent.FlowCancel, { flow:'onboarding', from_screen:'onboarding_wizard' });
  await track(AnalyticsEvent.WorkoutLogStart, { source:'training' });
  await track(AnalyticsEvent.SetLogged, { exercise_id:id, set_index:0, has_video:true, outcome:'completed' });
  await track(AnalyticsEvent.WorkoutLogSave, { n_sets:1, duration_ms:157 });
  await track(AnalyticsEvent.ProgressViewed, { tab:'intensity' });
  studentAction('message',{kind:'share',stage:'coverage',coverage:'partial',total:2,visible:1,visit_id:id, set_id:'local:private', ...{body:'private'}});
  studentAction('timer',{stage:'start',kind:'main',preset_sec:180,start_sec:210,operation_id:id});
  studentAction('camera',{stage:'ready',duration_ms:104});
  studentAction('trim',{source:'album',stage:'confirm',count:2,edge:'start',is_reverted:true,removed:'none'});
  studentAction('album',{stage:'saved'});
  studentAction('delivery',{stage:'confirm',send_id:id,set_log_id:id});
  studentAction('feedback',{stage:'opened',kind:'text',open_id:id,entry:'replay',feedback_id:id});
  studentAction('field_edit',{field:'weight',source:'coach',direction:'up',count:1,is_reverted:false});
  studentAction('completion',{method:'single',affected:1,operation_id:id});
  studentAction('set_result',{method:'single',outcome:'completed',operation_id:id,set_log_id:id});
  studentAction('fill',{field:'weight',direction:'up',affected:1});
  await flushNow();
  expect(batches[0].events).toHaveLength(19);
  expect(batches[0].events[8]).toMatchObject({name:'student_action',schema_version:2,props:{action:'message',coverage:'partial'}});
  expect(JSON.stringify(batches)).not.toContain('private');
  if (process.env.MEETPR_WRITE_SYNTHETIC_BATCH) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('node:fs').writeFileSync('/tmp/mpr126-android.json', JSON.stringify(batches[0]));
  }
  await AsyncStorage.clear();
});
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-community/netinfo', () => jest.requireActual('@react-native-community/netinfo/jest/netinfo-mock'));

test('the camera sender preserves observed start time when the successful result arrives later',async()=>{
  await persistPrivacyNoticeConfirmation();
  const batches:AnalyticsBatchEnvelope[]=[];
  await configure({fetch:async(_url,request)=>{
    if(request?.body) batches.push(JSON.parse(String(request.body)));
    return {status:request?.body?204:200,json:async()=>({enabled:true,sample_rate:1})} as Response;
  }});
  const started=Date.now()-5500;
  studentAction('camera',{stage:'start',lens:'front'},studentScope(),started);
  await flushNow();
  expect(batches[0].events[0].ts_client).toBe(new Date(started).toISOString());
  await AsyncStorage.clear();
});


test('async observations that started before consent cannot reuse a later session',async()=>{
  const owner = studentScope();
  expect(owner).toBeUndefined();
  await persistPrivacyNoticeConfirmation();
  const batches:AnalyticsBatchEnvelope[]=[];
  await configure({fetch:async(_url,request)=>{
    if(request?.body) batches.push(JSON.parse(String(request.body)));
    return {status:request?.body?204:200,json:async()=>({enabled:true,sample_rate:1})} as Response;
  }});
  studentAction('camera',{stage:'failed'},owner);
  studentAction('camera',{stage:'open'});
  await flushNow();
  expect(batches.flatMap(batch=>batch.events.map(event=>event.props.stage))).toEqual(['open']);
  await AsyncStorage.clear();
});
