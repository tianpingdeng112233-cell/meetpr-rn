import { memo, useEffect, useState } from 'react';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { plateGradients, radius, useColors } from '@/design';
import { useReducedMotion } from '@/design/useReducedMotion';

// Both illustrations have a fixed, meaningful still frame. Only the visible one runs.
export function useDemoProgress(active: boolean, duration: number) {
  const reduced = useReducedMotion();
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    if (reduced || !active) return;
    let start: number | undefined;
    let frame: number;
    const tick = (now: number) => {
      start ??= now;
      setProgress(((now - start) % duration) / duration);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active, duration, reduced]);
  return reduced ? 0.66 : active ? progress : 0;
}

export function ease(p: number, from: number, to: number) {
  const x = Math.max(0, Math.min(1, (p - from) / (to - from)));
  return (1 - Math.cos(Math.PI * x)) / 2;
}

// The ten filmstrip frames and the recording demo use the same drawn scene.
export const SquatScene = memo(function SquatScene({ depth, waitingX = 0, thumbnail = false }: {
  depth: number; waitingX?: number; thumbnail?: boolean;
}) {
  const c = useColors();
  const hip = waitingX ? 246 : 226 + 54 * depth;
  const shoulder = hip - 84;
  const knee = (hip + 330) / 2 + 4 * depth;
  const bar = waitingX ? 160 : shoulder;
  const sides = [-1, 1];
  const skin = c.goldMuted;
  return (
    <Svg width="100%" height="100%" viewBox={thumbnail ? '0 0 393 450' : '-38 -92 469 537'} preserveAspectRatio="xMidYMid slice">
      <Rect x={-100} y={-200} width={600} height={650} fill={c.videoStageBorder} />
      <Rect x={-100} y={-200} width={600} height={270} fill={c.videoStageFill} />
      {[30, 128, 226, 324].map(x => <Rect key={x} x={x - 14} y={92} width={84} height={104} rx={radius.micro} fill={c.pickerMuted} opacity={0.38} />)}
      <Rect x={-100} y={318} width={600} height={300} fill={c.bezelEdge} />
      <Rect x={-100} y={318} width={600} height={3} fill={c.rpeTickLabel} />
      <Path d="M104 332V76H288V332" fill="none" stroke={c.surfaceFocus} strokeWidth={12} />
      <Rect x={14} y={bar - 8} width={365} height={7} rx={radius.micro} fill={c.pickerMuted} />
      {sides.map(k => <G key={k}>
        <Rect x={188 + k * 128} y={bar - 64} width={16} height={119} rx={radius.micro} fill={c.dangerFill} />
        <Rect x={189 + k * 146} y={bar - 64} width={14} height={119} rx={radius.micro} fill={plateGradients.plate20.colors[3]} />
        <Rect x={191 + k * 160} y={bar - 34} width={9} height={59} rx={radius.micro} fill={plateGradients.plate15.colors[3]} />
      </G>)}
      <G transform={`translate(${196 + waitingX} ${shoulder})`} strokeLinecap="round" strokeLinejoin="round">
        {sides.map(k => <G key={k}>
          <Path d={waitingX ? `M${k * 9} 84L${k * 14} 128L${k * 13} 172` :
            `M${k * 15} 84L${k * (30 + 34 * depth)} ${knee - shoulder}L${k * 36} ${330 - shoulder}`}
            fill="none" stroke={c.videoWorkbenchFill} strokeWidth={23} />
          {!waitingX && <Path d={`M${k * 34} ${334 - shoulder}l${k * 13} 2`} stroke={c.inkOnCTAFill} strokeWidth={13} />}
          <Path d={waitingX ? `M${k * 32} 10l${k * 6} 38l${-k * 3} 34` : `M${k * 36} 4l${k * 22} 30l${k * 4} -38`}
            stroke={skin} strokeWidth={12} fill="none" />
        </G>)}
        <Path d="M-33 0Q0 -10 33 0L21 90H-21Z" fill={c.goldGradientStart} stroke={c.goldGradientStart} strokeWidth={12} />
        {!waitingX && <Rect x={-25} y={60} width={50} height={16} rx={radius.micro} fill={c.holdTrack} />}
        <Circle cy={-31} r={18} fill={skin} />
        <Path d="M-18 -34a18 18 0 0 1 36 0q-18-9-36 0Z" fill={c.holdTrack} />
      </G>
    </Svg>
  );
});
