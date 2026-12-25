// Shadow Rage MP mod client side.

const KEY_F2 = 0x71;

let ui = null;
let uiOpen = false;
let inShop = false;

mp.events.add('guiReady', () => {
  ui = mp.browsers.new('package://ui/index.html');
});

mp.events.add('browserDomReady', (browser) => {
  if (browser !== ui) 
    return;

  ui.call('ui:money', mp.players.local.getVariable('money') || 0);
});

mp.events.addDataHandler('money', (entity, value) => {
  if (entity === mp.players.local && ui) 
    ui.call('ui:money', value);
});

mp.events.add('test:shopZone', (inside) => {
  inShop = inside;
  mp.game.graphics.notify(inside ? 'Shop: press ~y~F2~s~ to open' : 'You left the shop');
  if (!inside && uiOpen) 
    toggleUiAsync(false);
});

mp.keys.bind(KEY_F2, true, () => {
  if (mp.players.local.isTypingInTextChat) 
    return;

  toggleUiAsync(!uiOpen);
});

async function toggleUiAsync(open) {
  uiOpen = open;
  mp.gui.cursor.show(open, open);
  ui.call('ui:toggle', open, inShop);
  if (!open) return;

  const [inventory, shop] = await Promise.all([
    mp.events.callRemoteProc('test:getInventory'),
    mp.events.callRemoteProc('test:getShop'),
  ]);
  ui.call('ui:data', JSON.stringify({ inventory, shop }));
}

mp.events.add('ui:buy', (itemId) => mp.events.callRemote('test:buy', itemId));
mp.events.add('ui:close', () => toggleUiAsync(false));

mp.events.add('test:buyResult', async (ok, message) => {
  ui.call('ui:toast', ok, message);
  if (ok) {
    const inventory = await mp.events.callRemoteProc('test:getInventory');
    ui.call('ui:data', JSON.stringify({ inventory }));
  }
});

mp.events.add('render', () => {
  const lp = mp.players.local;
  mp.game.graphics.drawText(`Shadow Rage $${lp.getVariable('money') || 0}`, [0.5, 0.02], {
    font: 4,
    color: [255, 255, 255, 210],
    scale: [0.45, 0.45],
    outline: true,
  });

  if (inShop && !uiOpen) {
    mp.game.graphics.drawText('Press F2 to shop', [0.5, 0.85], {
      font: 4,
      color: [140, 255, 170, 255],
      scale: [0.4, 0.4],
      outline: true,
    });
  }
  
});

mp.events.add('playerEnterVehicle', (vehicle, seat) => {
  mp.gui.chat.push(`[client] entered ${vehicle.getNumberPlateText()} in seat ${seat}`);
});
