import * as THREE from 'three';

export const ORBIT_MIN_DISTANCE = 0.05;
export const ORBIT_MAX_DISTANCE = 80;

const WHEEL_DOLLY_MIN_STEP = 0.06;
const WHEEL_DOLLY_MAX_STEP = 0.85;
const WHEEL_DOLLY_TARGET_RATIO = 0.16;

export const normalizeWheelDelta = (event: WheelEvent) => {
  if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) return event.deltaY * 16;
  if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) return event.deltaY * 120;
  return event.deltaY;
};

export const getWheelDollyStep = (deltaY: number, distanceToTarget: number) => {
  const wheelPower = Math.min(Math.abs(deltaY), 240) / 120;
  const baseStep = THREE.MathUtils.clamp(
    distanceToTarget * WHEEL_DOLLY_TARGET_RATIO,
    WHEEL_DOLLY_MIN_STEP,
    WHEEL_DOLLY_MAX_STEP,
  );
  return baseStep * wheelPower;
};
