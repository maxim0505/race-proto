import * as pc from "playcanvas";

export interface CarInputState {
  throttle: number;
  steer: number;
}

export function readCarInput(keyboard: pc.Keyboard | null): CarInputState {
  let throttle = 0;
  let steer = 0;

  if (keyboard) {
    if (keyboard.isPressed(pc.KEY_W) || keyboard.isPressed(pc.KEY_UP)) throttle += 1;
    if (keyboard.isPressed(pc.KEY_S) || keyboard.isPressed(pc.KEY_DOWN)) throttle -= 1;
    if (keyboard.isPressed(pc.KEY_A) || keyboard.isPressed(pc.KEY_LEFT)) steer += 1;
    if (keyboard.isPressed(pc.KEY_D) || keyboard.isPressed(pc.KEY_RIGHT)) steer -= 1;
  }

  const pad = readGamepadInput();
  if (throttle === 0) throttle = pad.throttle;
  if (steer === 0) steer = pad.steer;

  return { throttle, steer };
}


function readGamepadInput(deadzone = 0.2): CarInputState {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const pad = pads.find((p): p is Gamepad => p !== null && p.connected);
  if (!pad) return { throttle: 0, steer: 0 };

  let steer = 0;
  const axisX = pad.axes[0] ?? 0;
  if (Math.abs(axisX) > deadzone) {
    steer = axisX < 0 ? 1 : -1;
  } else if (pad.buttons[14]?.pressed) {
    steer = 1;
  } else if (pad.buttons[15]?.pressed) {
    steer = -1;
  }

  const rt = pad.buttons[7]?.value ?? 0;
  const lt = pad.buttons[6]?.value ?? 0;
  const gasPressed = rt > 0.25 || Boolean(pad.buttons[0]?.pressed);
  const brakePressed = lt > 0.25 || Boolean(pad.buttons[1]?.pressed);

  let throttle = 0;
  if (gasPressed && !brakePressed) throttle = 1;
  else if (brakePressed && !gasPressed) throttle = -1;

  return { throttle, steer };
}
