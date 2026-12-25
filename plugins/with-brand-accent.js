const { AndroidConfig, withAndroidColors, withAndroidColorsNight, withAndroidStyles } = require('expo/config-plugins');

// Same values as goldText in src/design/tokens.ts.
const accent = { light: '#9A4A06', dark: '#F5A623' };

const setColor = (colors, value) => AndroidConfig.Colors.assignColorValue(colors, { name: 'brandAccent', value });

/** System dialogs and text cursors use the theme accent, which is teal unless the app sets one. */
const setAccent = styles => AndroidConfig.Styles.assignStylesValue(styles, {
  add: true, parent: AndroidConfig.Styles.getAppThemeGroup(), name: 'colorAccent', value: '@color/brandAccent',
});

module.exports = config => {
  config = withAndroidColors(config, mod => ({ ...mod, modResults: setColor(mod.modResults, accent.light) }));
  config = withAndroidColorsNight(config, mod => ({ ...mod, modResults: setColor(mod.modResults, accent.dark) }));
  return withAndroidStyles(config, mod => ({ ...mod, modResults: setAccent(mod.modResults) }));
};
module.exports.accent = accent;
module.exports.setAccent = setAccent;
