import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { font, useColors } from '@/design';
import { RPE_TABLE_COLUMNS } from '@/domain/e1rm/rpe-table';
import { t } from '@/i18n';

const CELL_WIDTH = 56;
const ROW_HEIGHT = 34;

export function RPEGrid({ table, reps, column }: { table: string[][]; reps?: number; column?: number }) {
  const colors = useColors();
  const scroll = useRef<ScrollView>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (width && column != null) {
      scroll.current?.scrollTo({ x: Math.max(0, (column + 0.5) * CELL_WIDTH - width / 2), animated: false });
    }
  }, [column, width]);
  const cell = { width: CELL_WIDTH, ...font.mono(12), textAlign: 'center', textAlignVertical: 'center' } as const;
  return <View style={{ flexDirection: 'row' }}>
    <View testID="rpe-table-reps" style={{ width: 44 }}>
      {[t('rpeTable.reps'), ...table.map((_, i) => String(i + 1))].map((value, i) =>
        <View key={i} style={{ height: ROW_HEIGHT, justifyContent: 'center', backgroundColor: i === reps ? colors.goldSoft : i % 2 ? colors.bgStack : colors.bgBase }}>
          <Text style={{ ...font.mono(12, 'semibold'), color: colors.textMuted }}>{value}</Text>
        </View>)}
    </View>
    <ScrollView ref={scroll} horizontal showsHorizontalScrollIndicator={false} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
      <View>
        <View style={{ flexDirection: 'row', height: ROW_HEIGHT }}>{RPE_TABLE_COLUMNS.map((rpe, j) =>
          <Text key={rpe} style={[cell, { ...font.mono(12, 'semibold'), color: colors.textMuted, backgroundColor: j === column ? colors.goldSoft : undefined }]}>@{rpe}</Text>)}</View>
        {table.map((row, i) => <View key={i} style={{ flexDirection: 'row', height: ROW_HEIGHT, backgroundColor: i % 2 ? colors.bgBase : colors.bgStack }}>
          {row.map((value, j) => {
            const hit = i + 1 === reps && j === column;
            const band = i + 1 === reps || j === column;
            return <Text key={j} style={[cell, { color: hit ? colors.inkOnGold : colors.textSecondary, backgroundColor: hit ? colors.gold500 : band ? colors.goldSoft : undefined }]}>{value}</Text>;
          })}
        </View>)}
      </View>
    </ScrollView>
  </View>;
}
