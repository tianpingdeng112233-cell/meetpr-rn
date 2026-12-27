import { useState, type ReactNode } from 'react';
import { PanResponder, Pressable, View } from 'react-native';
import { useColors } from '@/design';
import { layout, Label } from './common';

export function Swipe({
  children,
  dayId,
  label,
  remove,
  move,
  dragging,
  toggle,
}: {
  dayId?: string;
  toggle?: () => void;
  children: ReactNode;
  label: string;
  remove: () => void;
  move?: (offset: number) => void;
  dragging?: (value: boolean) => void;
}) {
  const c = useColors();
  const [open, set] = useState(false);
  const [offset, shift] = useState(0);
  const [gesture] = useState(() => {
    let held = false;
    let moving = false;
    let finishDrag: ((offset: number) => void) | undefined;
    let endDrag: (() => void) | undefined;
    const stop = () => {
      moving = false;
      held = false;
      endDrag?.();
      endDrag = undefined;
      shift(0);
    };
    return {
      begin(onMove: (offset: number) => void, onEnd: () => void) {
        held = true;
        finishDrag = onMove;
        endDrag = onEnd;
      },
      release() {
        if (held && !moving) stop();
      },
      pan: PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, g) =>
          held || (Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy)),
        onPanResponderGrant: () => {
          moving = true;
        },
        onPanResponderMove: (_, g) => {
          if (held) shift(g.dy);
          else set(g.dx < 0);
        },
        onPanResponderRelease: (_, g) => {
          if (held) finishDrag?.(Math.round(g.dy / 90));
          stop();
        },
        onPanResponderTerminate: stop,
      }),
    };
  });
  return (
    <View
      {...gesture.pan.panHandlers}
      style={{ zIndex: offset ? 4 : 0, transform: [{ translateY: offset }] }}
    >
      {open && (
        <Pressable
          onPress={() => {
            set(false);
            remove();
          }}
          style={[
            layout.middle,
            {
              position: 'absolute',
              right: 0,
              top: dayId ? 0 : 5,
              bottom: dayId ? 0 : undefined,
              width: dayId ? 76 : 70,
              minHeight: 40,
              borderRadius: dayId ? 0 : 20,
              backgroundColor: c.dangerFill,
            },
          ]}
        >
          <Label bold color={c.inkOnCTAFill}>
            {label}
          </Label>
        </Pressable>
      )}
      <View style={{ transform: [{ translateX: open ? -76 : 0 }], backgroundColor: c.surfaceCard }}>
        {move ? (
          <Pressable
            accessibilityRole="button"
            onPress={toggle}
            onLongPress={() => {
              gesture.begin(move, () => dragging?.(false));
              dragging?.(true);
            }}
            onTouchEnd={gesture.release}
          >
            {children}
          </Pressable>
        ) : (
          children
        )}
      </View>
    </View>
  );
}
