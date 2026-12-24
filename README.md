# Magic Garden Autopilot

A local website that stays connected to your Magic Garden account and plays it for you:
feeds pets, harvests, sells, replants, buys from shops, and hatches and grows eggs.

## Start it
1. Install [Node.js](https://nodejs.org) (version 20 or newer).
2. Unzip this folder.
3. Windows: double-click `start.bat`. Mac or Linux: run `./start.sh` in a terminal.
4. Open http://localhost:7777

## First run
1. **Account** tab: paste your `mc_jwt` cookie (the steps are on that page).
2. **Automation** tab: check the rules.
3. **Home** tab: read the list of what the autopilot *would* do.
4. Turn on **Autopilot** (top right).

## Read before turning it on
With the default rules the autopilot will:
- sell **every unlocked crop** in your bag, except Gold and Rainbow ones (it locks those);
- plant your seeds, **priciest first**, on every empty dirt tile (put rare ones under "Never plant");
- buy seeds and eggs until you have **10,000 coins** left;
- **not** sell pets. Over time hatched pets fill your bag; when it reaches 90 of 100, hatching pauses.

Lock anything you want to keep first.

Under **Automation**, each mutation can be **Must have** (a crop sells only with all of these) or **Never pick** (left on the plant and never sold), which wins.

## Keeping it running
It only works while this program runs and the computer is awake. Turn off sleep in your
system settings. If you open the game yourself, it waits 10 minutes before reconnecting.

## Safety
- Automating the game may get your account banned. Use it at your own risk.
- Your cookie is stored in `data/config.json`. It gives access to your account: do not share
  that file or the `data` folder.
- The page is only reachable from this computer.

## Not automated
Garden expansion, crystals, mutation potions, the wishing well, pet teams, event shops
and chat.

## Credits
The game protocol is ported from [MG AFK Android](https://github.com/Ariedam64/mg-afk-android)
by Ariedam64, and item data comes from
[Magic Garden API](https://github.com/Ariedam64/Magic-Garden-API). The Android repository had no
licence file for its code when this was written: ask the author before publishing this.

## Tests
`npm install && npm test` runs the autopilot against a stand-in game server.
