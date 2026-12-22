import { Vector3, joaat, toHash, type ColshapeShape, type Vec3Like } from '@shadow-rage/shared';
import {
  Blip,
  Checkpoint,
  Colshape,
  Dummy,
  Entity,
  Player,
  GameObject,
  Label,
  Marker,
  Ped,
  Vehicle
} from './entities';
import { log } from './log';
import type { World } from './world';

import { unsafeToVec } from '@shadow-rage/shared';

type Opts = Record<string, any>;

export function createServerMp(world: World, config: Record<string, unknown>): Record<string, unknown> {
  const dim = (o: Opts | undefined) => 
    Number(o?.dimension ?? 0) >>> 0;

  world.vehicles.new = (model: number | string, position: Vec3Like, o: Opts = {}) => {
    const v = new Vehicle(world, world.vehicles.allocId(), toHash(model), position, dim(o));

    v._heading = Number(o.heading ?? 0) || 0;
    if (o.numberPlate !== undefined) 
      v.props.numberPlate = String(o.numberPlate);
    if (o.locked !== undefined) 
      v.props.locked = !!o.locked;
    if (o.engine !== undefined) 
      v.props.engine = !!o.engine;
    if (o.alpha !== undefined) 
      v._alpha = Number(o.alpha);
    if (Array.isArray(o.color)) {
      
      // dEhs: rage color: [[r,g,b],[r,g,b]]
      v.props.colorRGB = o.color;
    }

    return world.addEntity(world.vehicles, v);
  };

  world.objects.new = (model: number | string, position: Vec3Like, o: Opts = {}) => {
    const obj = new GameObject(world, world.objects.allocId(), toHash(model), position, dim(o));

    const rot = o.rotation ? unsafeToVec(o.rotation) : new Vector3();
    obj.props.rotation = rot.toArray();
    obj._heading = rot.z;
    if (o.alpha !== undefined) 
      obj._alpha = Number(o.alpha);

    return world.addEntity(world.objects, obj);
  };

  world.peds.new = (model: number | string, position: Vec3Like, o: Opts = {}) => {
    const ped = new Ped(world, world.peds.allocId(), toHash(model), position, dim(o));

    ped._heading = Number(o.heading ?? 0) || 0;
    ped.props.frozen = !!o.frozen;
    ped.props.invincible = !!o.invincible;
    return world.addEntity(world.peds, ped);
  };

  world.markers.new = (type: number, position: Vec3Like, scale: number, o: Opts = {}) => {
    const m = new Marker(world, world.markers.allocId(), 0, position, dim(o));

    m.props.markerType = Number(type) || 0;
    m.props.scale = Number(scale) || 1;
    m.props.color = Array.isArray(o.color) ? o.color : [255, 255, 255, 255];
    m.props.visible = o.visible !== undefined ? !!o.visible : true;
    m.props.direction = o.direction ? unsafeToVec(o.direction).toArray() : [0, 0, 0];
    m.props.rotation = o.rotation ? unsafeToVec(o.rotation).toArray() : [0, 0, 0];
    
    return world.addEntity(world.markers, m);
  };

  world.blips.new = (sprite: number, position: Vec3Like, o: Opts = {}) => {
    const b = new Blip(world, world.blips.allocId(), 0, position, dim(o));

    b.props.sprite = Number(sprite) || 1;
    b.props.name = o.name !== undefined ? String(o.name) : '';
    b.props.color = Number(o.color ?? 0);
    b.props.scale = Number(o.scale ?? 1);
    b.props.shortRange = !!o.shortRange;
    b.props.drawDistance = Number(o.drawDistance ?? 0);
    b.props.rotation = Number(o.rotation ?? 0);
    
    if (o.alpha !== undefined) 
      b._alpha = Number(o.alpha);

    return world.addEntity(world.blips, b);
  };

  world.labels.new = (text: string, position: Vec3Like, o: Opts = {}) => {
    const l = new Label(world, world.labels.allocId(), 0, position, dim(o));

    l.props.text = String(text);
    l.props.color = Array.isArray(o.color) ? o.color : [255, 255, 255, 255];
    l.props.font = Number(o.font ?? 0);
    l.props.drawDistance = Number(o.drawDistance ?? 20);
    l.props.los = !!o.los;

    return world.addEntity(world.labels, l);
  };

  world.checkpoints.new = (type: number, position: Vec3Like, radius: number, o: Opts = {}) => {
    const c = new Checkpoint(world, world.checkpoints.allocId(), 0, position, dim(o));

    c.props.checkpointType = Number(type) || 0;
    c.props.radius = Number(radius) || 1;
    c.props.color = Array.isArray(o.color) ? o.color : [255, 255, 0, 160];
    c.props.direction = o.direction ? unsafeToVec(o.direction).toArray() : [0, 0, 0];
    c.props.visible = o.visible !== undefined ? !!o.visible : true;

    return world.addEntity(world.checkpoints, c);
  };

  world.dummies.new = (dummyType: number, dimension: number, sharedVariables: Opts = {}) => {
    const d = new Dummy(world, world.dummies.allocId(), 0, { x: 0, y: 0, z: 0 }, Number(dimension ?? 0) >>> 0);

    d.props.dummyType = Number(dummyType) || 0;
    for (const [k, v] of Object.entries(sharedVariables ?? {})) {
      d.vars.set(k, v);
    }

    return world.addEntity(world.dummies, d);
  };

  const newColshape = (shape: ColshapeShape, dimension: unknown) =>
    world.addEntity(
      world.colshapes,
      new Colshape(world, world.colshapes.allocId(), shape, Number(dimension ?? 0) >>> 0),
    );

  const colshapes = Object.assign(world.colshapes, {
    newSphere: (x: number, y: number, z: number, range: number, dimension?: number) =>
      newColshape({ kind: 'sphere', center: [x, y, z], radius: range }, dimension),

    newCircle: (x: number, y: number, range: number, dimension?: number) =>
      newColshape({ kind: 'circle', center: [x, y], radius: range }, dimension),

    newTube: (x: number, y: number, z: number, range: number, height: number, dimension?: number) =>
      newColshape({ kind: 'tube', center: [x, y, z], radius: range, height }, dimension),

    newRectangle: (x: number, y: number, width: number, height: number, dimension?: number) =>
      newColshape({ kind: 'rectangle', center: [x, y], width, height }, dimension),

    newCuboid: (
      x: number,
      y: number,
      z: number,
      width: number,
      depth: number,
      height: number,
      dimension?: number,
    ) => newColshape({ kind: 'cuboid', center: [x, y, z], width, depth, height }, dimension),
  });

  const time = {
    get hour() {
      return world.state.hour;
    },

    set hour(v: number) {
      world.state.hour = Number(v) % 24;
      world.broadcastWorld();
    },

    get minute() {
      return world.state.minute;
    },

    set minute(v: number) {
      world.state.minute = Number(v) % 60;
      world.broadcastWorld();
    },

    get second() {
      return world.state.second;
    },

    set second(v: number) {
      world.state.second = Number(v) % 60;
      world.broadcastWorld();
    },

    set(h: number, m: number, s: number) {
      world.state.hour = Number(h) % 24;
      world.state.minute = Number(m) % 60;
      world.state.second = Number(s) % 60;
      world.broadcastWorld();
    },
  };

  const worldApi = {
    time,
    get weather() {
      return world.state.weather;
    },

    set weather(v: string) {
      world.state.weather = String(v);
      world.broadcastWorld();
    },

    setWeatherTransition(weather: string, _duration?: number) {
      world.state.weather = String(weather);
      world.broadcastWorld();
    },

    trafficLights: { 
      locked: false, 
      state: 0 
    },

    // Dehs: [TODO] add support for custom ipl converted and emulated.
    requestIpl(name: string) {
      log.info(`mp.world.requestIpl("${name}") - IPLs are not rendered in Shadow Rage`);
    },

    removeIpl(name: string) {
      log.info(`mp.world.removeIpl("${name}") - IPLs are not rendered in Shadow Rage`);
    },
  };

  return {
    Vector3,
    Entity,
    Player,
    Vehicle,
    Object: GameObject,
    Ped,
    Marker,
    Blip,
    TextLabel: Label,
    Checkpoint,
    Colshape,
    Dummy,
    Pickup: class Pickup {},
    joaat: (s: string | string[]) => (Array.isArray(s) ? s.map((x) => joaat(x)) : joaat(s)),
    events: world.events,
    _events: world.events.raw,
    players: world.players,
    vehicles: world.vehicles,
    objects: world.objects,
    peds: world.peds,
    markers: world.markers,
    blips: world.blips,
    labels: world.labels,
    checkpoints: world.checkpoints,
    dummies: world.dummies,
    pickups: Object.assign([], {
      length: 0,
      exists: () => false,
      at: () => null,
      forEach: () => {},
      toArray: () => [],
      new: () => {
        log.warn('mp.pickups.new() is not emulated (pickups are deprecated in RAGE 1.1+)');
        return null;
      },
    }),
    network: {
      get tickCount() {
        return Math.floor(performance.now());
      },
    },
    get streamDist() {
      return Number(config['stream-distance'] ?? 300);
    },
    colshapes,
    world: worldApi,
    config,
  };
}
