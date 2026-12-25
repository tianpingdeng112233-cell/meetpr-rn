import { expect, test } from '@jest/globals';
import { palette } from '../../src/design/tokens';
import { accent, setAccent } from '../with-brand-accent';

test('system dialogs and cursors use the brand accent', () => {
  expect(accent).toEqual(palette.goldText);
  const theme = { $: { name: 'AppTheme', parent: 'Theme.AppCompat.DayNight.NoActionBar' }, item: [{ $: { name: 'colorPrimary' }, _: '@color/colorPrimary' }] };
  const splash = { $: { name: 'Theme.App.SplashScreen', parent: 'Theme.SplashScreen' }, item: [] };
  const styles = setAccent({ resources: { style: [theme, splash] } }).resources.style;
  expect(styles[0].item).toEqual([
    { $: { name: 'colorPrimary' }, _: '@color/colorPrimary' }, { $: { name: 'colorAccent' }, _: '@color/brandAccent' },
  ]);
  expect(styles[1].item).toEqual([]);
});
