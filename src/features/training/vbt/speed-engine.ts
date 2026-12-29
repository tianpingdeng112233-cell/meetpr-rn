import type { SpeedEngine } from './engine';
import { sampleEngine } from './sample-engine';

// The one place that picks an implementation. Replace the fixture here.
const scene = process.env.EXPO_PUBLIC_VBT_SAMPLE;
export const speedEngine: SpeedEngine = sampleEngine(
  scene === 'partial' || scene === 'compressed' || scene === 'failure' ? scene : 'normal',
);
