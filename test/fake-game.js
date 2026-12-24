// A stand-in game server, just strict enough to catch protocol mistakes: it checks the login,
// the command numbering and the heartbeat, and applies commands the way the game would.
import http from 'node:http';
import { WebSocketServer } from 'ws';

export const catalog = {
  ready: true, error: null, load: async () => {}, refresh: async () => {},
  data: {
    plants: {
      Carrot: { name: 'Carrot', price: 10, sell: 20 },
      Strawberry: { name: 'Strawberry', price: 50, sell: 14 },
    },
    pets: { Worm: { name: 'Worm', rarity: 'Common', maxHunger: 500, diet: ['Carrot'] } },
    items: {}, decors: {},
    eggs: { CommonEgg: { name: 'Common Egg', price: 1000 } },
  },
};

export async function fakeGame({ cookie = 'mc_jwt=good' } = {}) {
  const seen = { commands: [], pongs: [], rejected: [], sockets: 0 };
  let ids = 0;
  const data = {
    coinsCount: 20000, magicDustCount: 0,
    inventory: { items: [{ itemType: 'Seed', species: 'Carrot', quantity: 3 }], storages: [], favoritedItemIds: [] },
    garden: {
      tileObjects: {
        0: { objectType: 'plant', species: 'Carrot', slots: [{ slotId: 0, species: 'Carrot', endTime: 1, mutations: [] }] },
        1: { objectType: 'plant', species: 'Carrot', slots: [{ slotId: 0, species: 'Carrot', endTime: 1, mutations: ['Gold'] }] },
        3: { objectType: 'plant', species: 'Carrot', slots: [{ slotId: 0, species: 'Carrot', endTime: 1, mutations: [] }] },
        2: { objectType: 'egg', eggId: 'CommonEgg', plantedAt: 1, maturedAt: 2 },
      },
    },
    petSlots: [{ id: 'pet1', petSpecies: 'Worm', name: 'Wiggly', hunger: 50, xp: 0, targetScale: 1, mutations: [] }],
    petTeams: [], shopPurchases: {}, activityLogs: [],
  };
  const shops = { seed: { restockId: 'r1', deadlineMs: Date.now() + 300000, inventory: [{ itemType: 'Seed', species: 'Strawberry', initialStock: 2 }] } };

  function apply(cmd) {
    const inv = data.inventory;
    const tiles = data.garden.tileObjects;
    const items = inv.items;
    const locked = (i) => inv.favoritedItemIds.includes(i.id);
    const takeOne = (match) => {
      const i = items.findIndex(match);
      if (i < 0) return false;
      if ((items[i].quantity ?? 1) > 1) items[i].quantity--;
      else items.splice(i, 1);
      return true;
    };
    const addStack = (itemType, field, id) => {
      const stack = items.find((i) => i.itemType === itemType && i[field] === id);
      if (stack) stack.quantity++;
      else items.push({ itemType, [field]: id, quantity: 1 });
    };
    switch (cmd.type) {
      case 'HarvestCrop': {
        const slot = tiles[cmd.slot]?.slots?.[0];
        if (!slot || !cmd.cropItemId) return false;
        items.push({ itemType: 'Produce', id: cmd.cropItemId, species: slot.species, size: 60, mutations: slot.mutations });
        delete tiles[cmd.slot];
        return true;
      }
      case 'ToggleLockItem': {
        const at = inv.favoritedItemIds.indexOf(cmd.itemId);
        if (at < 0) inv.favoritedItemIds.push(cmd.itemId);
        else inv.favoritedItemIds.splice(at, 1);
        return true;
      }
      case 'SellAllCrops': {
        const sold = items.filter((i) => i.itemType === 'Produce' && !locked(i));
        data.coinsCount += sold.length * 20;
        inv.items = items.filter((i) => !sold.includes(i));
        return true;
      }
      case 'FeedPet':
        data.petSlots[0].hunger = 500;
        return takeOne((i) => i.id === cmd.cropItemId);
      case 'HatchEgg':
        if (tiles[cmd.slot]?.objectType !== 'egg') return false;
        delete tiles[cmd.slot];
        items.push({ itemType: 'Pet', id: `hatched${ids++}`, petSpecies: 'Worm', name: null, hunger: 500, mutations: [] });
        return true;
      case 'GrowEgg':
        if (tiles[cmd.slot] || !takeOne((i) => i.itemType === 'Egg' && i.eggId === cmd.eggId)) return false;
        tiles[cmd.slot] = { objectType: 'egg', eggId: cmd.eggId, plantedAt: Date.now(), maturedAt: Date.now() + 500 };
        return true;
      case 'PlantSeed':
        if (tiles[cmd.slot] || !takeOne((i) => i.itemType === 'Seed' && i.species === cmd.species)) return false;
        tiles[cmd.slot] = { objectType: 'plant', species: cmd.species, slots: [{ slotId: 0, species: cmd.species, endTime: Date.now() + 3_600_000, mutations: [] }] };
        return true;
      case 'PurchaseShopItem': {
        if (cmd.viewMode !== 'list') return false;
        const id = cmd.item.species;
        const bought = (data.shopPurchases[cmd.shop] ??= { restockId: 'r1', purchases: {} }).purchases;
        if ((bought[id] ?? 0) >= 2) return false;
        bought[id] = (bought[id] ?? 0) + 1;
        data.coinsCount -= 50;
        addStack('Seed', 'species', id);
        return true;
      }
      default: return false;
    }
  }

  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/r/')) return res.end('<script src="/version/77/assets/main.js"></script>');
    res.end('{"version":"76"}');
  });
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    if (req.headers.cookie !== cookie || !req.url.startsWith('/version/77/api/rooms/')) return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => {
      seen.sockets++;
      seen.ws = ws;
      let sequence = 41;
      const send = (m) => ws.send(JSON.stringify(m));
      // Whole-slot replacement, which is how the real server reports changes.
      const slot = () => ({ userId: 'u1', playerId: null, data: structuredClone(data) });
      ws.on('message', (raw) => {
        const text = raw.toString();
        if (text.startsWith('pong')) return seen.pongs.push(text);
        const msg = JSON.parse(text);
        if (msg.type === 'SocketOpened') {
          send({
            type: 'Welcome', selfPlayerId: 'u1', executedCommandSequence: sequence,
            fullState: {
              data: { roomId: 'ROOM', players: [{ id: 'u1', name: 'Tester', isConnected: true, discordUserId: '1' }] },
              child: { data: { weather: null, shops, userSlots: [slot()] } },
            },
          });
          return ws.send('ping:1');
        }
        if (msg.type !== 'QuinoaCommand') return;
        const inOrder = msg.commandSequence === sequence + 1;
        if (inOrder) sequence++;
        const ok = inOrder && apply(msg.command);
        seen.commands.push(msg.command);
        if (!ok) seen.rejected.push({ ...msg.command, inOrder });
        send({ type: 'QuinoaCommandResult', requestId: msg.requestId, ok, code: ok ? '' : 'rejected' });
        if (ok) send({ type: 'RoomFrame', state: { patches: [{ op: 'replace', path: '/child/data/userSlots/0', value: slot() }] } });
      });
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    data, seen,
    host: `127.0.0.1:${server.address().port}`,
    close: () => { wss.clients.forEach((c) => c.terminate()); server.close(); },
  };
}
