# Horror hide and seek

A first-person horror hide and seek for 1–4 players on a home network. The full plan is in [docs/brief.md](docs/brief.md).

**So far: step 3.** Up to four of you are in one dark, two-storey house, and so is the monster. Crouching, throwing, sound and jump scares are still to come.

## Play it

You need Node 22.12 or newer.

```sh
npm install
npm run play
```

It prints a **Network** address such as `http://192.168.1.20:5173/`. Open that in Chrome on each phone or laptop on the same Wi-Fi. Everyone who taps start is in the same house, up to four people.

The monster wakes upstairs about 12 seconds after a round starts. It wanders from room to room, looking and listening:

- **Hearing:** running carries across the house, walking about as far as the next room, and creeping hardly at all. It comes to where it thinks the noise was, then searches.
- **Sight:** it sees what's in front of it, but not through walls or tall furniture. A sprint is only just faster than it is, so get out of sight and then go quiet.

If it catches you, you're a ghost: you can still walk around, but nobody sees or hears you. Once everyone is caught, a new round starts. There's no way to win yet.

If a phone drops off the Wi-Fi, its player stands still and keeps their place for 15 seconds while it reconnects.

| | Phone | Laptop |
| --- | --- | --- |
| Walk | Left thumb. Push further to go faster | WASD (Shift runs, C creeps) |
| Look | Right thumb | Mouse |
| Leave | "Get me out" | Esc, then "Get me out" |

Add `?stats` to the address to see the frame rate, which room you're in, and where the monster is and what it's doing.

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
npm test       # checks the house, the movement rules, the monster and the multiplayer
```

- `src/shared` is the house plan, the furniture and how players move. It has no 3D code, because the phones and the server both use it.
- `src/server` runs the shared house. Phones send how they pushed, and the server decides where that takes them. It runs the monster too: `senses.ts` is what it can see and hear, `monster.ts` is how it behaves, and `paths.ts` finds its way round. The numbers to tweak are at the top of the first two.
- `src/client` is everything on the phone: drawing, controls, the start screen and the connection. It moves you straight away, then checks with the server.

`npm run dev` starts two things: the page on port 5173 and the multiplayer server on 2567. Phones only need 5173, because the page passes multiplayer traffic along.

To change the house, edit `src/shared/house.ts` and `src/shared/furniture.ts`. The tests tell you if a sofa blocks a doorway or a room can't be reached.

Models and textures are credited in [public/CREDITS.md](public/CREDITS.md).
