import type { SpeedEngine, SpeedResult } from './engine';
import sample from './sample.json';

type Scenario = 'normal' | 'partial' | 'compressed' | 'failure';
const tick = () => new Promise<void>(resolve => setTimeout(resolve, 80));

// Fixture only. Fit the recorded cycles into the selected clip, repeating for longer sets.
export function sampleEngine(scenario: Scenario = 'normal', step = tick): SpeedEngine {
  return {
    async suggest() {
      return { time: 3, x: 136.9 / 360, y: 208.6 / 640, radius: 55.22 / 360 };
    },
    async analyse(input, signal, progress) {
      for (let i = 1; i <= 25; i++) {
        if (signal.aborted) throw new Error('Cancelled');
        await step();
        progress(i / 25);
      }
      if (scenario === 'failure') throw new Error('Sample failure');
      const count = Math.max(1, input.expectedReps || sample.reps.length);
      const result: SpeedResult = {
        engineVersion: 'sample-1', metricVersion: 'mcv-1', reps: [], frames: [],
        reason: scenario === 'compressed' ? 'compressed' : null,
      };
      const duration = input.endSeconds - input.startSeconds;
      const last = count - 1;
      const cycle = 21.5;
      const scale = duration / (Math.floor(last / sample.reps.length) * cycle + sample.reps[last % sample.reps.length].tEnd - 2);
      for (let i = 0; i < count; ++i) {
        const rep = sample.reps[i % sample.reps.length];
        const at = (time: number) => (time - 3 + Math.floor(i / sample.reps.length) * cycle) * scale;
        result.reps.push({
          start: at(rep.tStart), bottom: at(rep.tBot), top: at(rep.tTop), end: at(rep.tEnd),
          travelCm: rep.rom, meanSpeed: rep.mcv,
          reason: scenario === 'partial' && i >= count - 2 ? 'outOfFrame' : null,
        });
        for (const [time, x, y, velocity] of rep.points) {
          result.frames.push({ time: at(time), x: x / 360, y: y / 640, valid: true, velocity });
        }
      }
      return result;
    },
  };
}
