// The rooms' screenshot helpers (docs/design.md "The tent"): the chrome hidden (`bare`: every button, hint and toast,
// the scene alone; a tap anywhere brings it back, and it never outlives the visit: RoomShell) and カメラめせん
// (`faceCam`: every character's head turned to the camera, rooms/lookAt.ts; kept on this phone, DEVICE.faceCam).
import { DEVICE, devicePref } from '#lib/sync/storage.ts';

const faceCam = devicePref(DEVICE.faceCam, (v) => v === '1', false, (on) => (on ? '1' : '0'));

export const shot = $state<{ bare: boolean; faceCam: boolean }>({ bare: false, faceCam: faceCam.read() });

export function setFaceCam(on: boolean): void {
  shot.faceCam = on;
  faceCam.write(on);
}
