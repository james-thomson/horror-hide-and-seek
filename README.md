# Horror hide and seek

A first-person horror hide and seek for 1–4 players on a home network. The full plan is in [docs/brief.md](docs/brief.md).

**So far: step 1.** You can walk around one dark, two-storey house on your own. No monster yet.

## Play it

You need Node 22.12 or newer.

```sh
npm install
npm run play
```

It prints a **Network** address such as `http://192.168.1.20:5173/`. Open that in Chrome on a phone on the same Wi-Fi.

| | Phone | Laptop |
| --- | --- | --- |
| Walk | Left thumb. Push further to go faster | WASD (Shift runs, C creeps) |
| Look | Right thumb | Mouse |
| Leave | "Get me out" | Esc, then "Get me out" |

Add `?stats` to the address to see the frame rate and which room you're in.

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
npm test       # checks the house and the movement rules
```

- `src/shared` is the house plan, the furniture and how players move. It has no 3D code, so the server can use the same files for the monster.
- `src/client` is everything on the phone: drawing, controls and the start screen.

To change the house, edit `src/shared/house.ts` and `src/shared/furniture.ts`. The tests tell you if a sofa blocks a doorway or a room can't be reached.

Models and textures are credited in [public/CREDITS.md](public/CREDITS.md).
