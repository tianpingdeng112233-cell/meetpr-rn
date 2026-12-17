import { expect, jest, test } from '@jest/globals';
import { BLOCK_WEB_SENSORS } from '../block-web-sensors';

test.each(['own', 'inherited'])('blocks sensors and preserves clicks with %s addEventListener', mode => {
  const events = ['devicemotion', 'deviceorientation', 'deviceorientationabsolute'];
  const constructors = [
    'DeviceMotionEvent', 'DeviceOrientationEvent', 'Accelerometer', 'LinearAccelerationSensor',
    'Gyroscope', 'Magnetometer', 'AbsoluteOrientationSensor', 'RelativeOrientationSensor',
    'AmbientLightSensor', 'GravitySensor',
  ];
  const register = jest.fn();
  class Target {
    addEventListener(...args: unknown[]) { return register.apply(this, args); }
  }
  const page = Object.assign(new Target(), {
    ...Object.fromEntries(constructors.map(name => [name, class {}])),
    EventTarget: Target,
  });
  if (mode === 'own') page.addEventListener = register;
  new Function('window', BLOCK_WEB_SENSORS)(page);
  const listener = jest.fn();
  for (const event of events) page.addEventListener(event, listener);
  expect(register).not.toHaveBeenCalled();
  for (const event of events) {
    expect(Reflect.set(page, 'on' + event, listener)).toBe(false);
    expect(Reflect.get(page, 'on' + event)).toBeNull();
  }
  for (const name of constructors) expect(Reflect.get(page, name)).toBeUndefined();
  page.addEventListener('click', listener, true);
  expect(register).toHaveBeenCalledWith('click', listener, true);
  expect(register.mock.contexts[0]).toBe(page);
});
