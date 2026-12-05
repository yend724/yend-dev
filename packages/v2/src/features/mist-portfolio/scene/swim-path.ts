import * as THREE from "three";

// A continuous, closed route through the water. Arc-length sampling keeps
// turns smooth without stopping at a section or snapping to another pose.
class WaterRoute extends THREE.Curve<THREE.Vector3> {
  constructor() {
    super();
  }
  getPoint(t: number, target = new THREE.Vector3()) {
    const angle = t * Math.PI * 2 + 0.9;
    return target.set(
      3.6 * Math.sin(angle) + 0.06 * Math.sin(angle * 2),
      0.25 + 0.24 * Math.sin(angle - 0.4),
      -2.4 * Math.cos(angle)
    );
  }
}
const route = new WaterRoute();
route.arcLengthDivisions = 800;
route.updateArcLengths();

export const createSwimPath = () => {
  const forward = new THREE.Vector3(),
    next = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0),
    origin = new THREE.Vector3();
  const basis = new THREE.Matrix4(),
    bank = new THREE.Quaternion();
  const axis = new THREE.Vector3(0, 0, 1);
  return (
    time: number,
    position: THREE.Vector3,
    rotation: THREE.Quaternion,
    metric = new THREE.Vector3(1, 1, 1)
  ) => {
    const progress = (((time / 72) % 1) + 1) % 1;
    route.getPointAt(progress, position).multiply(metric);
    route.getTangentAt(progress, forward).multiply(metric).normalize();
    route
      .getTangentAt((progress + 0.012) % 1, next)
      .multiply(metric)
      .normalize();
    // The model's nose points along +Z. Bank into a turn without rolling
    // over, then allow the articulated tail to lag behind the new heading.
    basis.lookAt(forward, origin, up);
    rotation.setFromRotationMatrix(basis);
    const turn = forward.z * next.x - forward.x * next.z;
    bank.setFromAxisAngle(
      axis,
      THREE.MathUtils.clamp(-turn * 0.85, -0.12, 0.12)
    );
    rotation.multiply(bank);
  };
};
