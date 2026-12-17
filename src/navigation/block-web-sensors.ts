// Run separately in each frame so its own EventTarget and constructors are covered.
export const BLOCK_WEB_SENSORS = `
(function () {
  var events = ['devicemotion', 'deviceorientation', 'deviceorientationabsolute'];
  function filter(target) {
    var register = target.addEventListener;
    Object.defineProperty(target, 'addEventListener', {
      configurable: false,
      writable: false,
      value: function (type) {
        if (events.indexOf(String(type)) === -1) return register.apply(this, arguments);
      }
    });
  }
  if (window.EventTarget) filter(window.EventTarget.prototype);
  if (Object.prototype.hasOwnProperty.call(window, 'addEventListener')) filter(window);

  function lock(name, value) {
    Object.defineProperty(window, name, { value: value, writable: false, configurable: false });
  }
  events.forEach(function (type) { lock('on' + type, null); });
  [
    'DeviceMotionEvent', 'DeviceOrientationEvent', 'Accelerometer', 'LinearAccelerationSensor',
    'Gyroscope', 'Magnetometer', 'AbsoluteOrientationSensor', 'RelativeOrientationSensor',
    'AmbientLightSensor', 'GravitySensor'
  ].forEach(function (name) { lock(name, undefined); });
})();
true;
`;
