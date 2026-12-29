# Horror hide and seek: build brief

29 Dec 2026 · @James Thomson

## The game

A first-person horror hide and seek for 1–4 players on a home network. Everyone hides from one computer-controlled monster in a dark house. It should be properly scary, with jump scares and high intensity.

This is a fresh start, not an update to Spooky Hide & Seek.

## How it plays

- **View:** first person. You only see what’s in front of you.
- **The monster:** searches the house and listens for movement.
- **Noise:** the faster you move, the louder you are, and the more likely it hears you.
- **Hiding:** crouch behind objects to break line of sight. In darkness you’re invisible unless the monster is close.
- **Throwing:** pick up objects and throw them to distract the monster, or to send it towards another player.
- **No disguises:** players don’t turn into objects.

## What makes it scary

- Long quiet stretches, so the jump scares hit hard.
- 3D sound through headphones: breathing, creaks, footsteps overhead.
- A narrow torch that sometimes dies. Switching it on makes you easier to spot.
- A monster you rarely see clearly.
- A heartbeat that speeds up as it gets near.
- It remembers favourite hiding spots, so nowhere stays safe.

There’s a big “get me out” button and a scare level setting, in case children play.

## Stack and devices

| Part | Choice |
| --- | --- |
| Language | TypeScript, built with Vite |
| 3D | Babylon.js |
| Multiplayer | Colyseus on Node, running on a laptop |
| Monster | Runs on the server, using Babylon’s navigation tools for pathfinding |
| Models | Free CC0 packs such as Kenney and Quaternius |

- Players join in the browser (Chrome) on Android or laptop. Design for Android phones first; iPhone isn’t supported.
- Phone controls: left thumb moves (push further to go faster), right thumb looks, buttons to crouch, grab and throw.
- Sound only starts after a tap, so the join screen needs a “tap to start”.
- Develop in WSL2 and run game sessions on the host. To test on a phone from WSL2, turn on mirrored networking (or forward the port) and allow it through the firewall.

## Build order and open choices

Build in this order, and play-test after each step:

1. Walk around one dark house on an Android phone over the home network.
2. Add up to 4 players.
3. Add the monster, with hearing and sight.
4. Add crouching, darkness and throwing.
5. Add sound, torch and jump scares.

Suggested answers to the open choices, to change if you like:

- **How to win:** be the last one alive, then survive 60 more seconds while the monster gets faster and more aggressive. Playing solo, survive 3 minutes.
- **Getting caught:** one jump scare, then you’re a ghost who watches until the round ends.
- **Voice noise:** leave the microphone out at first. It needs HTTPS, which is extra setup on a home network.
