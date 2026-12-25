// Shadow Rage MP mod server side.

const SPAWN = new mp.Vector3(-425.5, 1123.4, 325.85);
const SHOP_POS = new mp.Vector3(SPAWN.x + 12, SPAWN.y, SPAWN.z);

const ITEMS = {
  water: { name: 'Water', price: 5 },
  burger: { name: 'Burger', price: 12 },
  medkit: { name: 'Medkit', price: 80 },
  phone: { name: 'Phone', price: 250 },
};

/** @type {Map<number, string[]>} */
const inventories = new Map();

const shopZone = mp.colshapes.newSphere(SHOP_POS.x, SHOP_POS.y, SHOP_POS.z, 3);
mp.markers.new(1, new mp.Vector3(SHOP_POS.x, SHOP_POS.y, SHOP_POS.z - 1), 3, {
  color: [80, 200, 120, 120],
});

mp.blips.new(52, SHOP_POS, { name: '6/7 Hello Shop', color: 2, shortRange: true });

mp.labels.new('6/7 Shop, press F2', new mp.Vector3(SHOP_POS.x, SHOP_POS.y, SHOP_POS.z + 0.8), {
  drawDistance: 25,
  color: [140, 255, 170, 255],
});

mp.vehicles.new(mp.joaat('sultan'), new mp.Vector3(SPAWN.x - 6, SPAWN.y + 4, SPAWN.z - 0.4), {
  heading: 90,
  numberPlate: 'LAB 001',
  color: [[40, 120, 220], [20, 20, 20]],
});

mp.events.add('playerJoin', (player) => {
  console.log(`[test] ${player.name} joined`);
  player.setVariable('money', 500);
  inventories.set(player.id, []);
});

mp.events.add('playerReady', (player) => {
  console.log(`[test] Hello world ${player.name}`);
  player.spawn(SPAWN);
  player.outputChatBox(`!{#4FC3F7}Hello world!, ${player.name}!`);
  player.outputChatBox('Commands: /veh [model], /dim [n], /money [n], /pos, /hp [n], /kill');
  player.notify('Walk into the ~g~green circle~s~ and press ~y~F2~s~');
});

mp.events.add('playerQuit', (player, exitType) => {
  console.log(`[test] ${player.name} left (${exitType})`);
  inventories.delete(player.id);
});

mp.events.add('playerChat', (player, text) => {
  mp.players.broadcast(`${player.name}: ${text}`);
});

mp.events.add('playerDeath', (player) => {
  player.outputChatBox('!{#FF6B6B}Wasted. Respawning in 3 seconds');
  setTimeout(() => {
    if (mp.players.exists(player)) player.spawn(SPAWN);
  }, 3000);
});

mp.events.add('playerEnterVehicle', (player, vehicle, seat) => {
  player.notify(`Entered ~b~${vehicle.numberPlate}~s~ (seat ${seat})`);
});

mp.events.add('playerEnterColshape', (player, shape) => {
  if (shape === shopZone) 
    player.call('test:shopZone', [true]);
});

mp.events.add('playerExitColshape', (player, shape) => {
  if (shape === shopZone) 
    player.call('test:shopZone', [false]);
});

mp.events.add('test:buy', (player, itemId) => {
  const item = ITEMS[itemId];
  if (!item) 
    return player.call('test:buyResult', [false, `Unknown item "${itemId}"`]);

  if (!shopZone.isPointWithin(player.position)) {
    return player.call('test:buyResult', [false, 'You are not in the shop']);
  }

  const money = player.getVariable('money') ?? 0;
  if (money < item.price) 
    return player.call('test:buyResult', [false, 'Not enough money']);

  player.setVariable('money', money - item.price);
  inventories.get(player.id)?.push(itemId);

  player.call('test:buyResult', [true, `Bought ${item.name} for $${item.price}`]);
});

mp.events.addProc('test:getInventory', (player) => {
  const ids = inventories.get(player.id) ?? [];
  return ids.map((id) => ({ id, name: ITEMS[id].name }));
});

mp.events.addProc('test:getShop', () => Object.entries(ITEMS).map(([id, i]) => ({ id, ...i })));

mp.events.addCommand('veh', (player, _full, model = 'adder') => {
  const pos = player.position;
  const veh = mp.vehicles.new(mp.joaat(model), new mp.Vector3(pos.x + 3, pos.y, pos.z - 0.4), {
    heading: player.heading,
    numberPlate: player.name.slice(0, 8).toUpperCase(),
    dimension: player.dimension,
  });

  player.outputChatBox(`Spawned ${model} (#${veh.id})`);
});

mp.events.addCommand('dim', (player, _full, dim = '0') => {
  player.dimension = parseInt(dim, 10) || 0;
  player.outputChatBox(`You are now in dimension ${player.dimension}`);
});

mp.events.addCommand('money', (player, _full, amount = '1000') => {
  player.setVariable('money', parseInt(amount, 10) || 0);
});

mp.events.addCommand('pos', (player) => {
  const p = player.position;
  player.outputChatBox(`${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)} (heading ${player.heading.toFixed(1)})`);
});

mp.events.addCommand('hp', (player, _full, hp = '100') => {
  player.health = parseInt(hp, 10);
});

mp.events.addCommand('kill', (player) => {
  player.health = 0;
});

mp.events.addCommand('time', (player, _full, hour = '12') => {
  mp.world.time.hour = parseInt(hour, 10) || 0;
  player.outputChatBox(`Time set to ${mp.world.time.hour}:00`);
});
