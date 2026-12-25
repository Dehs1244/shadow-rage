import { Vector3 } from '@shadow-rage/shared';
import { ClientVehicle } from '../mp/entities';
import type { Runtime } from '../mp/runtime';

const K = { W: 87, A: 65, S: 83, D: 68, SHIFT: 16, SPACE: 32, C: 67 };
const DEG = Math.PI / 180;
const SYNC_INTERVAL = 0.1;

// Dehs: [TODO] to math.ts file.
function frameVelocity(from: Vector3, to: Vector3, dt: number): [number, number, number] {
  if (dt <= 0) 
    return [0, 0, 0];
  const v: [number, number, number] = 
    [(to.x - from.x) / dt, (to.y - from.y) / dt, (to.z - from.z) / dt];
  return Math.hypot(v[0], v[1], v[2]) > 150 ? [0, 0, 0] : v.map((n) => Math.round(n * 1000) / 1000) as [number, number, number];
}

export class Controller {
  yaw = 0;
  pitch = 0.3;
  dist = 5.5;
  private vehSpeed = 0;
  private syncTimer = 0;
  private locked = false;
  
  private manualZUntil = 0;

  constructor(
    private rt: Runtime,
    private canvas: HTMLCanvasElement,
  ) {
    
    canvas.addEventListener('click', () => {
      if (!this.rt.cursorVisible && !this.locked) {
        const r: any = canvas.requestPointerLock();
        r?.catch?.(() => {});
      }
    });

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
    });

    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.yaw -= e.movementX * 0.0025;
      this.pitch = Math.max(-0.2, Math.min(1.3, this.pitch + e.movementY * 0.0025));
    });

    canvas.addEventListener(
      'wheel',
      (e) => {
        this.dist = Math.max(1.5, Math.min(40, this.dist * (e.deltaY > 0 ? 1.1 : 0.9)));
        e.preventDefault();
      },
      { passive: false },
    );
  }

  releasePointer(): void {
    if (this.locked) document.exitPointerLock();
  }

  private nearbyGroundZ(x: number, y: number, radius = 25): number | null {
    const lp = this.rt.local;

    let best: number | null = null;
    let bestD = radius * radius;

    const consider = (pos: { x: number; y: number; z: number }, offset: number) => {
      const d = (pos.x - x) ** 2 + (pos.y - y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = pos.z + offset;
      }
    };

    for (const p of this.rt.peds.streamed) {
      consider(p._pos, 0);
    }
    
    for (const p of this.rt.players.streamed) {
      if (p !== lp && !p.vehicle) consider(p._pos, 0);
    }

    for (const v of this.rt.vehicles.streamed) { 
      consider(v._pos, 0.5);
    }

    return best;
  }

  resetMotion(): void {
    this.vehSpeed = 0;
  }

  update(dt: number): void {
    const lp = this.rt.local;
    if (!lp) 
      return;

    const input = this.rt.input;
    const can = this.rt.movementAllowed();
    
    const key = (k: number) => 
      (can && input.isDown(k) ? 1 : 0);

    const veh = lp.vehicle;
    const seat = lp.clientSeat;

    const lpBefore = lp._pos.clone();
    const vehBefore = veh ? veh._pos.clone() : null;

    if (veh && seat === -1) {
      const throttle = key(K.W) - key(K.S);
      const steer = key(K.A) - key(K.D);

      this.vehSpeed += throttle * (throttle > 0 ? 14 : 18) * dt;
      this.vehSpeed *= 1 - (throttle === 0 ? 1.2 : 0.25) * dt;

      if (key(K.SPACE)) 
        this.vehSpeed *= 1 - 4 * dt;
      this.vehSpeed = Math.max(-12, Math.min(50, this.vehSpeed));
      if (Math.abs(this.vehSpeed) < 0.05 && throttle === 0) 
        this.vehSpeed = 0;
      
      const grip = Math.min(1, Math.abs(this.vehSpeed) / 6) * Math.sign(this.vehSpeed);
      veh._heading = normHeading(veh._heading + steer * grip * 80 * dt);
      
      const h = veh._heading * DEG;
      const vx = veh._pos.x - Math.sin(h) * this.vehSpeed * dt;
      const vy = veh._pos.y + Math.cos(h) * this.vehSpeed * dt;
      
      let vz = veh._pos.z;

      if (this.rt.scene.currentMap) {
        const target = this.rt.scene.groundZ(vx, vy, vz) + 0.5;
        if (Math.abs(vz - target) < 15) vz += (target - vz) * Math.min(1, dt * 8);
      }

      veh._pos = new Vector3(vx, vy, vz);
      veh.props.speed = Math.abs(this.vehSpeed);
      lp._pos = veh._pos.add(new Vector3(0, 0, 0.4));
      lp._heading = veh._heading;
      lp.props.speed = veh.props.speed;
    } else if (veh) {
      lp._pos = veh._pos.add(new Vector3(0, 0, 0.4));
      lp._heading = veh._heading;
      lp.props.speed = veh.props.speed ?? 0;
    } else if (!lp.props.frozen) {

      const fwd = key(K.W) - key(K.S);
      const right = key(K.D) - key(K.A);
      const up = key(K.SPACE) - key(K.C);

      let mx = -Math.sin(this.yaw) * fwd + Math.cos(this.yaw) * right;
      let my = Math.cos(this.yaw) * fwd + Math.sin(this.yaw) * right;

      const len = Math.hypot(mx, my);
      const speed = key(K.SHIFT) ? 9 : 4.5;

      if (len > 0) {
        mx /= len;
        my /= len;
        lp._heading = normHeading(Math.atan2(-mx, my) / DEG);
      }

      let z = lp._pos.z + up * 5 * dt;
      const nx = lp._pos.x + mx * speed * dt;
      const ny = lp._pos.y + my * speed * dt;

      if (up !== 0) { 
        this.manualZUntil = performance.now() + 2000;
      }
      else if (performance.now() > this.manualZUntil) {
        const { currentMap, terrain } = this.rt.scene;
        const street = currentMap !== terrain ? currentMap?.ground(nx, ny, z) : undefined;
        
        const nearby = this.nearbyGroundZ(nx, ny, 12);
        const base = terrain ? terrain.surfaceAt(nx, ny) + 1 : null;
        let ground: number | null = null;

        if (street !== undefined && Math.abs(z - street - 1) < 15) 
          ground = street + 1;
        else if (nearby !== null && (len > 0 || base !== null)) 
          ground = nearby;
        else if (base !== null && Math.abs(z - base) < 15) 
          ground = base;
        else if (len > 0) ground = this.nearbyGroundZ(nx, ny, 25);
        if (ground !== null) z += (ground - z) * Math.min(1, dt * 8);
      }

      lp._pos = new Vector3(nx, ny, z);
      lp.props.speed = len > 0 ? speed : 0;
    }

    lp.props.velocity = frameVelocity(lpBefore, lp._pos, dt);
    if (veh && vehBefore && seat === -1) veh.props.velocity = frameVelocity(vehBefore, veh._pos, dt);

    const target = this.rt.scene.viewPosition(lp) ?? lp._pos;
    const tz = target.z + 0.6;
    const d = this.dist + (veh ? 3 : 0);
    const cam = this.rt.scene.camera;

    cam.position.set(
      target.x + Math.sin(this.yaw) * d * Math.cos(this.pitch),
      target.y - Math.cos(this.yaw) * d * Math.cos(this.pitch),
      tz + d * Math.sin(this.pitch),
    );
    cam.lookAt(target.x, target.y, tz);
    cam.updateMatrixWorld();

    this.syncTimer += dt;
    if (this.syncTimer >= SYNC_INTERVAL) {
      this.syncTimer = 0;
      this.rt.net.send({
        t: 'sync',
        pos: lp._pos.toArray(),
        heading: lp._heading,
        vel: lp.props.velocity as [number, number, number],
        ...(veh && seat === -1
          ? { vehPos: veh._pos.toArray(), vehHeading: veh._heading, vehVel: veh.props.velocity as [number, number, number] }
          : {}),
      });
    }
  }

  toggleVehicle(): void {
    const lp = this.rt.local;
    if (!lp || lp.props.dead) 
      return;
    
    if (lp.vehicle) {
      this.rt.net.send({ t: 'exitVehicle' });
      return;
    }
    
    let best: { v: ClientVehicle; d: number } | null = null;

    for (const v of this.rt.vehicles.streamed) {
      if (v.isLocalOnly || !(v instanceof ClientVehicle)) 
        continue;

      const d = v.dist(lp._pos);
      if (d < 7 && (!best || d < best.d)) 
        best = { v, d };
    }
    
    if (!best) 
      return;

    const veh = best.v;
    if (veh.locked) {
      this.rt.notifications.push('~r~Vehicle is locked');
      return;
    }

    const occ = veh.occupants();
    const seat = [-1, 0, 1, 2].find((s) => !occ.has(s));
    if (seat === undefined) 
      return;
    
    this.vehSpeed = 0;
    this.rt.net.send({ t: 'enterVehicle', id: veh.remoteId, seat });
  }
}

function normHeading(h: number): number {
  return ((h % 360) + 360) % 360;
}
