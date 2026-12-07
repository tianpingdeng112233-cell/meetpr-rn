import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { hasVideoDeliveryFailure } from './delivery-failures';
import { t } from '@/i18n';
import { useColors } from '@/design';
import { selectVideoUpload, useVideoUploadStore } from './store';

export function SetVideoUploadIndicator({
  size = 15,
  stableSetId,
  studentId,
}: {
  size?: number;
  stableSetId: string;
  studentId: string;
}) {
  const colors = useColors();
  const record = useVideoUploadStore(selectVideoUpload(studentId, stableSetId));
  const failed = hasVideoDeliveryFailure(record);
  return <MaterialCommunityIcons accessibilityLabel={failed ? t('student.videoDelivery.notUploaded') : undefined}
    color={failed ? colors.videoFailure : record.status === 'uploaded' && record.setLogId && record.attachmentId ? colors.success : colors.textMuted}
    name={failed ? 'alert' : record.status === 'none' ? 'video-outline' : 'video'} size={size} />;
}
export const VideoStatusIcon = SetVideoUploadIndicator;
