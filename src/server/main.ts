import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { MAX_PLAYERS } from '../shared/protocol';
import { startGameServer } from './gameServer';
import { HouseRoom } from './houseRoom';

/*
 * Runs the game. Normally this serves the built page and the multiplayer on one
 * port, so one firewall rule covers both. With --dev, Vite serves the page and
 * passes multiplayer traffic through to here.
 */

const isDev = process.argv.includes('--dev');
const port = isDev ? 2567 : 5173;
const page = fileURLToPath(new URL('../../dist', import.meta.url));

if (!isDev && !existsSync(page)) {
  console.error('The game hasn\'t been built yet. Use "npm run play".');
  process.exit(1);
}

HouseRoom.allowTeleport = isDev;

try {
  await startGameServer(isDev ? { port, host: '127.0.0.1' } : { port, host: '0.0.0.0', page });
} catch (error) {
  const isBusy = (error as NodeJS.ErrnoException).code === 'EADDRINUSE';
  console.error(isBusy ? `Port ${port} is busy. Is the game already running?` : error);
  process.exit(1);
}

if (isDev) {
  console.log('Multiplayer is ready');
} else {
  console.log(`\n  This PC:  http://localhost:${port}/`);
  for (const address of Object.values(networkInterfaces()).flat()) {
    if (address?.family === 'IPv4' && !address.internal) console.log(`  Network:  http://${address.address}:${port}/`);
  }
  console.log(`\n  Up to ${MAX_PLAYERS} people can join. Ctrl+C stops the game.\n`);
}
