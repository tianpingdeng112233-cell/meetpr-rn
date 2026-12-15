import { operationId, studentAction, studentScope, type StudentProps } from '@/analytics/student-action';

type Action = StudentProps<'feedback'>;

/** One opening of one item. Reading state and automatic player cues never enter this path. */
export class FeedbackVisit {
  private readonly owner = studentScope();
  private readonly sent = new Set<string>();
  private timer?: ReturnType<typeof setTimeout>;
  constructor(readonly entry: Action['entry'], private feedback_id: string,
    private attachment_id?: string, readonly id = operationId()) {}

  event(kind: Action['kind'], stage: Action['stage'], marker_id?: string, duration_ms?: number) {
    if (!this.owner || !this.id || this.owner !== studentScope()) return;
    const key = [kind,stage,marker_id].join('.');
    if (this.sent.has(key)) return;
    this.sent.add(key);
    studentAction('feedback', {
      entry:this.entry, feedback_id:this.feedback_id, attachment_id:this.attachment_id,
      open_id:this.id, kind, stage, marker_id, duration_ms, offset_min:-new Date().getTimezoneOffset(),
    },this.owner);
  }

  textVisible(visible:boolean) {
    if (!visible || !this.owner || this.owner !== studentScope()) {
      clearTimeout(this.timer);
      this.timer = undefined;
    } else if (!this.timer) {
      this.event('text','shown');
      this.timer = setTimeout(() => this.event('text','visible_2s'),2001);
    }
  }
}
