import { useStudentFeedback } from '@/navigation/student-feedback';
import { PendingSetsSignOut } from '@/features/training/set-sync/PendingSetsSignOut';
import { CoachQueuesPaused, SelfContext, useSelfRoute } from '@/features/self-train/context';
import { UnbindCoachRow } from './UnbindCoachRow';
import { useContext, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ToastAndroid } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { BUILD_TRACK } from '@/config/build-track';
import { shareGlobalCsv } from '../../../modules/global-sharing';
import { systemDocuments } from './system-documents';
import { useQueryClient } from '@tanstack/react-query';
import { PhoneDialog, SecurityDialog, useSecuritySubmission } from './PhoneDialog';
import { usePhoneConfig } from '@/features/auth/PhoneConfig';
import { phoneError } from '@/features/auth/PhoneFields';
import { GlobalAuthField } from '@/features/auth/GlobalAuthField';
import { AuthNotice } from '@/features/auth/AuthForm';
import { isValidExistingPassword, isValidPassword, utf8Length } from '@/features/auth/validation';
import { maskedPhone } from '@/features/profile/model';
import { accountRepository, setFirstPassword } from '@/api/domains/account';
import { setsRepository } from '@/api/domains/sets';
import { exercisesRepository } from '@/api/domains/exercises';
import { ApiError } from '@/api/client';
import { useSessionStore } from '@/api/session';
import { AppButton, TextField } from '@/design';
import { t } from '@/i18n';
import { MyProfileDivider, MyProfileGroupCard, ProfileModal, ProfileText } from '@/features/profile/components';
import { ProfilePageRow } from '@/features/profile/ProfilePage';
import { csvFileName, trainingLogCSV } from './csv';
type Action = 'phone' | 'password' | 'export' | 'delete';
export function AccountSecuritySection({ studentId }: { studentId: string }) {
  const paused=useContext(CoachQueuesPaused);
  // Coach queues keep running behind self-training, so a live queue does not mean the coach side is on screen.
  const self = useSelfRoute() === 'self';
  const coached = useSessionStore(state => state.user?.role === 'coached_student');
  const { enabled, settled } = usePhoneConfig();
  const account = useSessionStore(s => s.account);
  const canLink = enabled && settled && account?.id === studentId;
  const first = canLink && account.hasPassword === false;
  const [action, setAction] = useState<Action | null>(null);
  return <>
    <MyProfileGroupCard>
      {canLink && <>
        <ProfilePageRow singleLine title={t('phone.number')} value={account.phone ? maskedPhone(account.phone) : t('phone.link')}
          chip={!account.phone} onPress={() => setAction('phone')} />
        <MyProfileDivider inset />
      </>}
      <ProfilePageRow singleLine title={t(first ? 'phone.setPassword' : 'student.accountSecuritySheets.copy001')} onPress={() => setAction('password')} /><MyProfileDivider inset /><ProfilePageRow singleLine title={t('student.accountSecuritySheets.copy002')} onPress={() => setAction('export')} /><MyProfileDivider inset />{coached && !paused && !self ? <UnbindCoachRow studentId={studentId} /> : null}<ProfilePageRow singleLine danger title={t('student.accountSecuritySheets.copy003')} onPress={() => setAction('delete')} /></MyProfileGroupCard>
    {action === 'phone' && canLink && <PhoneDialog current={account.phone} hasPassword={account.hasPassword} close={() => setAction(null)} />}
    {action === 'password' ? <ChangePasswordSheet first={first} onClose={() => setAction(null)} /> : null}
    {action === 'export' ? <ExportDataSheet studentId={studentId} onClose={() => setAction(null)} /> : null}
    {action === 'delete' ? <DeleteAccountScreen onClose={() => setAction(null)} /> : null}
  </>;
}
function ChangePasswordSheet({ onClose, first }: { onClose: () => void; first: boolean }) {
  const feedback = useStudentFeedback();
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const { busy, run, recover } = useSecuritySubmission(onClose);
  const [error, setError] = useState('');
  const validation = utf8Length(oldPassword) > 72 || utf8Length(newPassword) > 72 ? t('appShell.auth.invalidPassword') : newPassword && newPassword.length < 8 ? t('student.accountSecurityViewModels.copy003') : confirm && newPassword !== confirm ? t('student.accountSecurityViewModels.copy004') : '';
  const valid = first ? isValidPassword(newPassword) && newPassword === confirm : isValidExistingPassword(oldPassword) && newPassword.length >= 8 && utf8Length(newPassword) <= 72 && newPassword === confirm;
  const submit = () => {
    if (!valid) return;
    setError('');
    return run(
      () => first ? setFirstPassword(newPassword) : accountRepository.changePassword({ old_password: oldPassword, new_password: newPassword }),
      () => {
        if (first) feedback.toast(t('phone.saved'), 'receipt');
        else feedback.android(t('student.accountSecuritySheets.copy004'), ToastAndroid.LONG);
        onClose();
      },
      failure => {
        if (first) return recover(failure, error => setError(phoneError(error)));
        setError(t(failure instanceof ApiError && failure.code === 'PASSWORD_MISMATCH' ? 'student.accountSecurityViewModels.copy005' : 'student.accountSecurityViewModels.copy006'));
      },
    );
  };
  if (first) return <SecurityDialog title={t('phone.setPassword')} cancel={t('phone.cancel')} close={onClose}
    valid={valid} busy={busy} action={t('phone.save')} submit={submit}>
    <GlobalAuthField label={t('auth.newPassword')} placeholder={t('phone.minimum')} secureTextEntry autoComplete="new-password"
      editable={!busy} value={newPassword} onChangeText={setNewPassword} />
    <GlobalAuthField label={t('auth.confirmPassword')} placeholder={t('auth.confirmPlaceholder')} secureTextEntry autoComplete="new-password"
      editable={!busy} value={confirm} onChangeText={setConfirm} />
    <AuthNotice message={validation || error} />
  </SecurityDialog>;
  return <ProfileModal sheet title={t('student.accountSecuritySheets.copy001')} onClose={onClose} busy={busy}>
    <TextField label={t('student.accountSecuritySheets.copy014')} secureTextEntry autoCapitalize="none" autoCorrect={false} value={oldPassword} onChangeText={setOldPassword} editable={!busy} />
    <TextField label={t('student.accountSecuritySheets.copy015')} secureTextEntry autoCapitalize="none" autoCorrect={false} value={newPassword} onChangeText={setNewPassword} editable={!busy} />
    <TextField label={t('student.accountSecuritySheets.copy016')} secureTextEntry autoCapitalize="none" autoCorrect={false} value={confirm} onChangeText={setConfirm} editable={!busy} />
    {validation || error ? <ProfileText error>{validation || error}</ProfileText> : null}
    <AppButton label={t(busy ? 'student.accountSecuritySheets.copy018' : 'student.accountSecuritySheets.copy019')} disabled={!valid || busy} onPress={() => void submit()} />
  </ProfileModal>;
}
function DeleteAccountScreen({ onClose }: { onClose: () => void }) {
  const [checking, setChecking] = useState(false);
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState(false);
  const client = useQueryClient();
  const required = t('student.accountSecurityViewModels.copy001');
  const submit = async () => {
    if (word !== required || submitting.current) return;
    submitting.current = true; setBusy(true); setError(false);
    try { await accountRepository.deleteAccount(); client.clear(); await useSessionStore.getState().logout(); }
    catch { setError(true); }
    finally { submitting.current = false; setBusy(false); }
  };
  return <ProfileModal title={t('student.accountSecuritySheets.copy003')} onClose={onClose} busy={busy || checking}>
    <ProfileText>{t('student.accountSecuritySheets.copy005')}</ProfileText>
    {(['student.accountSecuritySheets.copy006', 'student.accountSecuritySheets.copy007', 'student.accountSecuritySheets.copy008', 'student.accountSecuritySheets.copy009'] as const).map((key) => <ProfileText key={key}>• {t(key)}</ProfileText>)}
    <TextField label={t('student.accountSecuritySheets.copy010', [required])} value={word} onChangeText={setWord} autoCapitalize="none" autoCorrect={false} editable={!busy && !checking} />
    {error ? <ProfileText error>{t('student.accountSecurityViewModels.copy002')}</ProfileText> : null}
    <PendingSetsSignOut onDelete={submit} onChecking={setChecking} Trigger={({ request }) =>
      <AppButton variant="danger" label={t(busy ? 'student.accountSecuritySheets.copy011' : 'student.accountSecuritySheets.copy012')} disabled={word !== required || busy || checking} onPress={request} />
    } />
  </ProfileModal>;
}
export function ExportDataSheet({ studentId, onClose }: { studentId: string; onClose: () => void }) {
  const feedback = useStudentFeedback();
  const self = useContext(SelfContext);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [sharing, setSharing] = useState(false);
  const file = useRef<File | null>(null);
  useEffect(() => {
    let active = true;
    const prepareSelf = async () => {
      if (!self) return;
      await self.ready;
      if (attempt) await self.retryRead();
      if (self.unreadable) throw Error('Incomplete self training data');
      // A damaged file was set aside at startup. Refill from the server, then export what exists.
      const { available, damaged } = self.snapshot();
      if (available || damaged) await self.pull();
    };
    void Promise.all([setsRepository.range(studentId, { from: '1970-01-01', to: '9999-12-31', scope: 'all' }), exercisesRepository.list(), prepareSelf()]).then(([{ logs }, { exercises }]) => {
      if (!active || useSessionStore.getState().user?.id !== studentId) return;
      const output = new File(Paths.cache, csvFileName());
      output.create({ overwrite: true });
      const data = self?.snapshot();
      const names = new Map([...Object.values(data?.catalog ?? {}), ...exercises].map(exercise => [exercise.id, exercise]));
      output.write(trainingLogCSV(logs, names, data ? [...Object.values(data.workouts), ...(data.active ? [data.active] : [])] : []));
      file.current = output; setState('ready');
    }).catch(() => { if (active) setState('failed'); });
    return () => { active = false; if (file.current?.exists) file.current.delete(); file.current = null; };
  }, [studentId, attempt, self]);
  const share = async () => {
    if (!file.current || sharing) return;
    setSharing(true);
    try {
      if (BUILD_TRACK === 'china') {
        const saved = await systemDocuments().saveCsv(file.current.uri);
        if (saved) feedback.android(t('compliance.csvSaved'), ToastAndroid.SHORT);
      } else await shareGlobalCsv(file.current.uri, t('student.exportDataSheet.copy007'));
    }
    catch { setState('failed'); }
    finally { setSharing(false); }
  };
  return <ProfileModal sheet title={t('student.exportDataSheet.copy007')} onClose={onClose} busy={sharing}>
    {state === 'loading' ? <><ActivityIndicator /><ProfileText>{t('student.exportDataSheet.copy002')}</ProfileText></> : state === 'failed' ? <><ProfileText error>{t('student.exportDataSheet.copy001')}</ProfileText><AppButton label={t('student.exportDataSheet.copy003')} onPress={() => { setState('loading'); setAttempt((n) => n + 1); }} /></> : <><ProfileText>{t('student.exportDataSheet.copy004')}</ProfileText><ProfileText>{t('student.exportDataSheet.copy005')}</ProfileText><AppButton label={t(BUILD_TRACK === 'china' ? 'compliance.saveCsv' : 'student.exportDataSheet.copy006')} disabled={sharing} onPress={() => void share()} /></>}
  </ProfileModal>;
}
