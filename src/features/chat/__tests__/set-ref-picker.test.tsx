import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { plansRepository } from '@/api/domains/plans';
import { videosRepository } from '@/api/domains/videos';
import { setsRepository } from '@/api/domains/sets';
import { exercisesRepository } from '@/api/domains/exercises';
import { day, plan } from '@/domain/plan/test-fixtures';
import { gymDayText } from '@/features/training/policy';
import { useVideoUploadStore } from '@/features/training/video-upload/store';
import { EMPTY_VIDEO_UPLOAD } from '@/features/training/video-upload/model';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Modal, Switch, Text } from 'react-native';
import { setLocaleOverride, t } from '@/i18n';
import { SetRefSharePicker, loadTodaySetRefCandidates, shareCoverage } from '../SetRefSharePicker';
import { chatRepository } from '@/api/domains/chat';
import { videoUploadManager } from '@/features/training/video-upload/manager';
import { sendStagedSetRef, useSetRefStagingStore } from '../set-ref-staging';
import type { SetRefCandidate } from '../set-ref';
jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@/features/training/video-upload/manager',()=>({videoUploadManager:{needsReselection:()=>false,retry:jest.fn()}}));
jest.mock('@/analytics/uuid', () => ({ createUUID: () => '20000000-0000-4000-8000-000000000000' }));
const id = '10000000-0000-4000-8000-000000000000';
const candidate: SetRefCandidate = { id, source: { source: 'logged', exerciseName: 'Squat', setNumber: 1, weightKg: '100.00', reps: 5, rpe: '8.0', dayDate: '2026-09-05', setLogId: id } };
let renderer: ReactTestRenderer;
const onClose = jest.fn(); const onStaged = jest.fn();
const copy = () => renderer.root.findAllByType(Text).map(node => node.props.children);
const press = async (key: 'chat.sendToCoach' | 'chat.retryVideoUpload') => {
  await act(async () => { await renderer.root.find(node => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === t(key)).props.onPress(); });
};
async function mount(loadCandidates: () => Promise<SetRefCandidate[]>) {
  await act(async () => { renderer = create(<SetRefSharePicker conversationId={id} loadCandidates={loadCandidates} onClose={onClose} onStaged={onStaged} />); });
}
beforeEach(() => { jest.spyOn(videosRepository,'list').mockResolvedValue({ videos: [] }); setLocaleOverride('en'); useSetRefStagingStore.setState({ intents: {} }); jest.clearAllMocks(); });
afterEach(() => { act(() => renderer?.unmount()); setLocaleOverride(null); jest.restoreAllMocks(); });
test('empty picker and Android back', async () => {
  await mount(async () => []);
  expect(copy()).toContain(t('chat.noShareableSets'));
  expect(copy()).toContain(t('chat.noShareableSetsDescription'));
  act(() => renderer.root.findByType(Modal).props.onRequestClose());
  expect(onClose).toHaveBeenCalled();
});
test('load failure uses the localized unavailable state', async () => {
  await mount(async () => { throw new Error('offline'); });
  expect(copy()).toContain(t('chat.trainingLoadFailed'));
});
test('selection and send stage a normalized snapshot with a fixed client id', async () => {
  await mount(async () => [candidate]);
  await act(async () => renderer.root.findAll(node => node.props.accessibilityRole === 'radio' && node.props.onPress)[0].props.onPress());
  expect(copy()).toContain(t('chat.yourQuestion'));
  await act(async () => renderer.root.findAll(node => node.props.accessibilityRole === 'radio' && node.props.onPress)[0].props.onPress()); await press('chat.sendToCoach');
  expect(useSetRefStagingStore.getState().intents[id]).toMatchObject({ conversationId: id, clientId: '20000000-0000-4000-8000-000000000000', setRef: { weightKg: '100', rpe: '8' }, body: '[训练分享] Squat 第1组 100kg×5 @RPE8 (2026-09-05)', video: null });
  expect(onStaged).toHaveBeenCalled(); expect(onClose).toHaveBeenCalled();
});
test('video is mandatory and waits for explicit send', async () => {
  await mount(async () => [{ ...candidate, video: { state: 'ready', videoId: id } }]);
  await act(async () => renderer.root.findAll(node => node.props.accessibilityRole === 'radio' && node.props.onPress)[0].props.onPress());
  expect(copy()).toContain('Share training set');
  expect(renderer.root.findAllByType(Switch)).toHaveLength(0);
  expect(onStaged).not.toHaveBeenCalled();
  await press('chat.sendToCoach');
  expect(useSetRefStagingStore.getState().intents[id].video).toEqual({ state: 'ready', videoId: id });
});

test('confirmation resolves an upload that completed while selecting and ignores a double confirm', async () => {
  const recordKey = 'student:set';
  const video = { state: 'uploading' as const, attachmentId: null, recordKey, createdAt: 10 };
  await mount(async () => [{ ...candidate, video }]);
  await act(async () => renderer.root.findAll(node => node.props.accessibilityRole === 'radio' && node.props.onPress)[0].props.onPress());
  useVideoUploadStore.setState({ records: { [recordKey]: { ...EMPTY_VIDEO_UPLOAD, status: 'uploaded', createdAt: 10, attachmentId: id } } });
  const confirm = renderer.root.find(node => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === t('chat.sendToCoach')).props.onPress;
  await act(async () => { confirm(); confirm(); });
  expect(useSetRefStagingStore.getState().intents[id]?.video).toEqual({ state: 'ready', videoId: id });
  expect(onStaged).toHaveBeenCalledTimes(1);
});

test('today source keeps logs even when their exercise has no remaining prescriptions', async () => {
  const exercise = { id, exercise_id: id, plan_day_id: id, sort_order: 0, is_main_lift: true, notes: null, sets: [] };
  const current = plan([day(id, { exercises: [exercise] })]);
  jest.spyOn(plansRepository, 'handoff').mockResolvedValue({ current_plan_id: current.id, plans: [{ ...current, completed_training_days: 0, total_training_days: 1, handoff_status: 'current' }] });
  jest.spyOn(plansRepository, 'detail').mockResolvedValue(current);
  jest.spyOn(setsRepository, 'range').mockResolvedValue({ logs: [{ id, student_id: id, exercise_id: id, plan_exercise_id: id, set_index: 2, weight_kg: '100.00', reps: 5, rpe: null, logged_at: new Date().toISOString(), logged_date: gymDayText(new Date()), completed: true, failed: false, assumed: false, adhoc: false }] });
  jest.spyOn(exercisesRepository, 'list').mockResolvedValue({ exercises: [] });
  const today = gymDayText(new Date());
  const next = new Date(today + 'T12:00:00Z');
  next.setUTCDate(next.getUTCDate() + 1);
  await loadTodaySetRefCandidates(id);
  expect(setsRepository.range).toHaveBeenCalledWith(id, { from: today, to: next.toISOString().slice(0, 10), scope: 'all' });
  expect(await loadTodaySetRefCandidates(id)).toEqual([expect.objectContaining({ id, source: expect.objectContaining({ source: 'logged', setNumber: 3, setTotal: null }) })]);
});

test.each(['卧推', '臥推'])('Traditional sharing displays 臥推 but stages canonical 卧推 from %s', async name => {
  setLocaleOverride('zh-Hant');
  const planned = { id, exercise_id: id, plan_day_id: id, sort_order: 0, is_main_lift: true, notes: null, sets: [] };
  const current = plan([day(id, { exercises: [planned] })]);
  jest.spyOn(plansRepository, 'handoff').mockResolvedValue({ current_plan_id: current.id, plans: [{ ...current, completed_training_days: 0, total_training_days: 1, handoff_status: 'current' }] });
  jest.spyOn(plansRepository, 'detail').mockResolvedValue(current);
  jest.spyOn(setsRepository, 'range').mockResolvedValue({ logs: [{ id, student_id: id, exercise_id: id, plan_exercise_id: id, set_index: 0, weight_kg: '100.00', reps: 5, rpe: null, logged_at: new Date().toISOString(), logged_date: gymDayText(new Date()), completed: true, failed: false, assumed: false, adhoc: false }] });
  jest.spyOn(exercisesRepository, 'list').mockResolvedValue({ exercises: [{ id, name, name_en: 'Bench Press', exercise_type: 'main_lift', main_lift_family: 'bench', is_competition_lift: true, competition_stance: null, muscle_groups: null, equipment: null, movement_pattern: null, created_by_coach_id: null, created_at: '' }] });
  await mount(() => loadTodaySetRefCandidates(id));
  expect(copy()).toContain('臥推');
  await act(async () => renderer.root.findAll(node => node.props.accessibilityRole === 'radio' && node.props.onPress)[0].props.onPress());
  await press('chat.sendToCoach');
  expect(useSetRefStagingStore.getState().intents[id]).toMatchObject({ setRef: { exerciseName: '卧推' }, body: expect.stringContaining('卧推') });
});

test('a failed video cannot degrade to set-only, and a retry keeps the selection', async () => {
  const recordKey = 'student:set';
  const failed = { ...EMPTY_VIDEO_UPLOAD, status: 'failed' as const, createdAt: 1, setLogId: id };
  useVideoUploadStore.setState({ records: { [recordKey]: failed } });
  await mount(async () => [{ ...candidate, video: { state: 'failed', recordKey, createdAt: 1 } }]);
  await act(async () => renderer.root.findAll(node => node.props.accessibilityRole === 'radio' && node.props.onPress)[0].props.onPress());
  expect(copy()).toContain(t('chat.videoFailed'));
  expect(copy()).toContain(t('chat.retryVideoUpload'));
  expect(copy()).not.toContain(t('chat.sendToCoach'));
  expect(onStaged).not.toHaveBeenCalled();
  jest.mocked(videoUploadManager.retry).mockImplementationOnce(async () => { useVideoUploadStore.setState({ records: { [recordKey]: { ...failed, status:'uploaded', attachmentId:id } } }); });
  await press('chat.retryVideoUpload');
  expect(videoUploadManager.retry).toHaveBeenCalledWith({studentId:'student',stableSetId:'set'});
  expect(onStaged).not.toHaveBeenCalled();
  await press('chat.sendToCoach');
  expect(useSetRefStagingStore.getState().intents[id].video).toEqual({ state:'ready', videoId:id });
});

test('recorded-set coverage compares ids, independently of planned slots', () => {
  expect(shareCoverage([id], [candidate])).toEqual({total:1,visible:1,coverage:'all'});
  expect(shareCoverage([id,'missing'], [candidate])).toEqual({total:2,visible:1,coverage:'partial'});
  expect(shareCoverage(['missing'], [candidate])).toEqual({total:1,visible:0,coverage:'none'});
  expect(shareCoverage([], [candidate])).toEqual({total:0,visible:0,coverage:'no_records'});
});

test('a log with authoritative linked video avoids the capped gallery and unknown old galleries block only that candidate',async()=>{
  const exercise = {id,exercise_id:id,plan_day_id:id,sort_order:0,is_main_lift:true,notes:null,sets:[]};
  const current = plan([day(id,{exercises:[exercise]})]);
  jest.spyOn(plansRepository,'handoff').mockResolvedValue({current_plan_id:current.id,plans:[{ ...current,completed_training_days:0,total_training_days:1,handoff_status:'current'}]});
  jest.spyOn(plansRepository,'detail').mockResolvedValue(current);
  jest.spyOn(exercisesRepository,'list').mockResolvedValue({exercises:[]});
  const row = {id,student_id:id,exercise_id:id,plan_exercise_id:id,set_index:0,weight_kg:'50',reps:5,rpe:null,logged_at:new Date().toISOString(),logged_date:gymDayText(new Date()),completed:true,failed:false,assumed:false,adhoc:false};
  const range = jest.spyOn(setsRepository,'range').mockResolvedValue({logs:[{...row,ready_video_id:id}]});
  expect((await loadTodaySetRefCandidates(id))[0].video).toEqual({state:'ready',videoId:id});
  expect(videosRepository.list).not.toHaveBeenCalled();
  range.mockResolvedValue({logs:[{...row,ready_video_id:null}]});
  const local = {...EMPTY_VIDEO_UPLOAD,setLogId:id,attachmentId:id,createdAt:44};
  useVideoUploadStore.setState({records:{[id+':slot']:{...local,status:'uploaded'}}});
  expect((await loadTodaySetRefCandidates(id))[0]).toMatchObject({videoUnknown:true});
  range.mockResolvedValue({logs:[{...row,ready_video_id:'20000000-0000-4000-8000-000000000000'}]});
  expect((await loadTodaySetRefCandidates(id))[0]).toMatchObject({videoUnknown:true});
  useVideoUploadStore.setState({records:{[id+':slot']:{...local,status:'failed'}}});
  expect((await loadTodaySetRefCandidates(id))[0].video?.state).toBe('failed');
  useVideoUploadStore.setState({records:{}});
  range.mockResolvedValue({logs:[row]});
  jest.mocked(videosRepository.list).mockResolvedValue({videos:Array(100).fill({id,set_log_id:null})});
  const rows = await loadTodaySetRefCandidates(id);
  await mount(async()=>rows);
  await act(async()=>renderer.root.findAll(node=>node.props.accessibilityRole === 'radio' && node.props.onPress)[0].props.onPress());
  expect(copy()).toContain(t('chat.checkVideoAgain'));
  expect(copy()).not.toContain(t('chat.sendToCoach'));
});
test('a video that acquired a set log during selection posts the authoritative logged snapshot and original question',async()=>{
  const key='student:'+id;
  const record={...EMPTY_VIDEO_UPLOAD,status:'uploaded' as const,createdAt:42,setLogId:id,attachmentId:id,
    logRequest:{plan_exercise_id:id,weight_kg:'102.50',reps:4,set_index:0,completed:true,failed:false,logged_date:'2026-09-05'}};
  useVideoUploadStore.setState({records:{[key]:record}});
  const send = jest.spyOn(chatRepository,'sendSetRef').mockResolvedValue({message:{id}} as Awaited<ReturnType<typeof chatRepository.sendSetRef>>);
  const setRef={v:1 as const,exerciseName:'Squat',source:'planned' as const,setNumber:1,weightKg:'100',reps:5,dayDate:'2026-09-05',planSetId:id};
  await sendStagedSetRef({conversationId:id,clientId:id,body:'[训练计划] Squat 第1组 计划 100kg×5 (2026-09-05)\nQ',setRef,video:{state:'uploading',attachmentId:null,recordKey:key,createdAt:42}});
  expect(send).toHaveBeenCalledWith(id,expect.objectContaining({videoId:id,body:'[训练分享] Squat 第1组 102.5kg×4 (2026-09-05)\nQ',
    setRef:expect.objectContaining({source:'logged',setLogId:id,weightKg:'102.5',reps:4})}));
});

test('a video arriving after selection requires a fresh explicit confirmation', async () => {
  let loads = 0;
  const video = { state:'ready' as const, videoId:id };
  await mount(async () => ++loads === 1 ? [candidate] : [{...candidate, video}]);
  await act(async () => renderer.root.findAll(n=>n.props.accessibilityRole==='radio' && n.props.onPress)[0].props.onPress());
  await press('chat.sendToCoach');
  expect(onStaged).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  expect(useSetRefStagingStore.getState().intents[id]).toBeUndefined();
  expect(copy()).toContain(t('chat.videoReady'));
  await press('chat.sendToCoach');
  expect(useSetRefStagingStore.getState().intents[id]?.video).toEqual(video);
  expect(onStaged).toHaveBeenCalledTimes(1);
});

test('closing during the final no-video check prevents a late send', async () => {
  let resolve!: (rows:SetRefCandidate[])=>void;
  const pending = new Promise<SetRefCandidate[]>(done=>{resolve=done;});
  let loads = 0;
  await mount(async () => ++loads === 1 ? [candidate] : pending);
  act(()=>renderer.root.findAll(n=>n.props.accessibilityRole==='radio' && n.props.onPress)[0].props.onPress());
  const send = renderer.root.find(n=>typeof n.props.onPress==='function' && n.props.accessibilityLabel===t('chat.sendToCoach')).props.onPress;
  await act(async () => {
    const operation = send();
    renderer.root.findByType(Modal).props.onRequestClose();
    resolve([candidate]);
    await operation;
  });
  expect(onStaged).not.toHaveBeenCalled();
  expect(useSetRefStagingStore.getState().intents[id]).toBeUndefined();
});
