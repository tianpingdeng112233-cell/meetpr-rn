import { plansRepository } from '@/api/domains/plans';
import storage from '@/demo/storage';
import { latestUpdate } from './catalog';
import { seenVersion } from './selection';

// One promise per login, including failures. Focus changes and tab remounts share it.
export class UpdateCheck {
  private readonly key: string;
  private check?: Promise<number | undefined>;
  constructor(
    owner: string,
    private active: () => boolean,
    private hasHistory: () => Promise<boolean>,
  ) {
    this.key = 'training.update-notes.v1.' + owner;
  }

  prepare() {
    return (this.check ??= this.read().catch(() => undefined));
  }

  private async read() {
    const raw = (await storage.getItem(this.key)) ?? '0';
    const parsed = Number(raw);
    const local = /^\d+$/.test(raw) && Number.isSafeInteger(parsed) ? parsed : 0;
    if (!this.active()) return;
    const { seen } = await plansRepository.seenIntros();
    if (!this.active()) return;
    const remote = seenVersion(0, seen);
    // A local lead is the durable retry queue, even against an older server.
    if (local > remote) await this.send(local);
    if (remote > local) await storage.setItem(this.key, String(remote));
    const version = Math.max(local, remote);
    if (version >= latestUpdate || !this.active()) return;
    const returning = await this.hasHistory();
    if (!this.active()) return;
    if (returning) return version;
    if (returning === false) await this.finish(latestUpdate);
  }

  private async send(version: number) {
    if (this.active()) await plansRepository.acknowledgeUpdate(version).catch(() => {});
  }

  async finish(version: number) {
    await storage.setItem(this.key, String(version)).catch(() => {});
    await this.send(version);
  }
}
