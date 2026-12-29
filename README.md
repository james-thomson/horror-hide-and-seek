# Horror hide and seek

A first-person horror hide and seek for 1–4 players on a home network. The full plan is in [docs/brief.md](docs/brief.md).

**So far: every step in the brief, plus a way to win.** Up to four of you are in one dark, two-storey house, and so is the monster. You can crouch, hide in the dark, throw things and use a torch. Wear headphones: you can hear where it is.

## Play it

You need Node 22.12 or newer.

```sh
npm install
npm run play
```

It prints a **Network** address such as `http://192.168.1.20:5173/`. Open that in Chrome on each phone or laptop on the same Wi-Fi. Everyone who taps start is in the same house, up to four people.

The monster wakes upstairs about 12 seconds after a round starts. It wanders from room to room, looking and listening:

- **Hearing:** running carries across the house, walking about as far as the next room, and creeping hardly at all. It comes to where it thinks the noise was, then searches.
- **Sight:** it sees what's in front of it, but not through walls or furniture. Crouch behind a sofa, a bed or a counter and it has to come round to find you. A sprint is only just faster than it is, so get out of sight and then go quiet.
- **Darkness:** in the dark it can only see you from about 2 metres, or 4.5 once it's chasing you. The eye at the bottom of the screen closes when the dark hides you.
- **Throwing:** there are cups, tins, blocks and balls around the house. The monster goes to see what made the crash, unless it can already see someone. The harder it lands, the further it carries.

- **Torch:** it lights up a narrow patch, but while it's on the monster can see you as if you stood in the light. It flickers, then dies for a few seconds, and you never know when. Short bursts make it last.
- **Listening:** you can hear its breathing and footsteps, even through the ceiling, and your heart beats faster as it gets near. Your own footsteps are as loud to you as they are to it.

- **Memory:** it remembers where people hide from one round to the next, and looks in on its favourites. If it finds you in your spot, it knows that spot straight away. If it doesn't, it works out where you were once the round is over. The more a spot is used the more often it checks, and it slowly forgets places nobody goes. Restarting the game wipes its memory.

**To win**, be the last one alive, then survive 60 more seconds. All that time the monster gets faster, hears further and wastes less time, until you can't outrun it. On your own, survive 3 minutes, and the last of them is just as bad.

If it catches you, you're a ghost: you can still walk around, but nobody sees or hears you. A new round starts once somebody wins or everyone is caught. If you come in after someone's been caught, or during the last minute, you're a ghost until the next round.

If a phone drops off the Wi-Fi, its player stands still and keeps their place for 15 seconds while it reconnects.

| | Phone | Laptop |
| --- | --- | --- |
| Walk | Left thumb. Push further to go faster | WASD (Shift runs, X creeps) |
| Look | Right thumb | Mouse |
| Crouch | Crouch button, on and off | C, on and off |
| Grab, throw | The button that appears when something's in reach | E or click |
| Torch | Torch button | F |
| Leave | "Get me out" | Esc, then "Get me out" |

**Scares**, on the start screen, is set separately on each phone:

- **Gentle** has no jump scares. If you're caught, the screen just fades to black. Everything is quieter too, but the monster still looks and plays the same.
- **Scary** is how it's meant to be.
- **Terrifying** is louder, and you'll hear things that aren't there.

Add `?stats` to the address to see the frame rate, which room you're in, how well lit you are, and where the monster is and what it's doing.

## If the phone can't connect (WSL2)

1. In Windows, put this in `%UserProfile%\.wslconfig`, then run `wsl --shutdown` and reopen WSL. It needs Windows 11 22H2 or newer.

   ```ini
   [wsl2]
   networkingMode=mirrored
   ```

2. Let the port through, in PowerShell as administrator:

   ```powershell
   New-NetFirewallHyperVRule -Name HideAndSeek -DisplayName "Hide and seek" -Direction Inbound -VMCreatorId '{40E0AC32-46A5-438A-A0B2-2B479E8F2E90}' -Protocol TCP -LocalPorts 5173
   ```

3. Still stuck? Some PCs need the ordinary Windows firewall opened as well:

   ```powershell
   New-NetFirewallRule -DisplayName "Hide and seek" -Direction Inbound -Protocol TCP -LocalPort 5173 -Action Allow
   ```

On the PC running the game, use `http://localhost:5173/`. The Network address is for other devices.

Or run `npm run play` in Windows itself and say yes when the firewall asks.

## Working on it

```sh
npm run dev    # reloads as you edit
npm test       # checks the house, the movement rules, throwing, the torch, the monster, its memory, winning, the sounds and the multiplayer
```

- `src/shared` is the house plan, the furniture, how dark each spot is, what you can throw and how players move. It has no 3D code, because the phones and the server both use it.
- `src/server` runs the shared house. Phones send how they pushed, and the server decides where that takes them. It runs the monster too: `senses.ts` is what it can see and hear, `monster.ts` is how it behaves, `hidingSpots.ts` is what it remembers, and `paths.ts` finds its way round. `round.ts` decides who wins. `items.ts` and `flight.ts` look after thrown things, and `torch.ts` decides when torches die. The numbers to tweak are at the top of the first two.
- `src/client` is everything on the phone: drawing, controls, the start screen and the connection. It moves you straight away, then checks with the server. `sound/soundscape.ts` decides what you hear, and `scares.ts` holds the scare levels.

`npm run dev` starts two things: the page on port 5173 and the multiplayer server on 2567. Phones only need 5173, because the page passes multiplayer traffic along.

To change the house, edit `src/shared/house.ts` and `src/shared/furniture.ts`. Things to throw are in `src/shared/throwables.ts`. The tests tell you if a sofa blocks a doorway or a room can't be reached.

Models, textures and sounds are credited in [public/CREDITS.md](public/CREDITS.md).
