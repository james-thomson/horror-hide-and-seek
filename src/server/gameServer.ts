import { createServer } from 'node:http';
import { matchMaker, Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import express from 'express';
import { ROOM_NAME } from '../shared/protocol';
import { HouseRoom } from './houseRoom';

export interface GameServerOptions {
  readonly port: number;
  readonly host: string;
  /** Folder holding the built page, if this server should hand it out. */
  readonly page?: string;
}

/** Starts the multiplayer server and opens the house. */
export async function startGameServer({ port, host, page }: GameServerOptions): Promise<Server> {
  const http = createServer();
  // Colyseus waits for ever if the port is taken, so watch for that ourselves.
  const failed = new Promise<never>((_, reject) => http.once('error', reject));
  const server = new Server({
    greet: false,
    transport: new WebSocketTransport({ server: http }),
    express: (app) => { if (page) app.use(express.static(page)); },
  });
  server.define(ROOM_NAME, HouseRoom);
  // Everyone shares one house, so phones can't open another.
  matchMaker.controller.exposedMethods = ['join', 'reconnect'];
  await Promise.race([server.listen(port, host), failed]);
  await matchMaker.createRoom(ROOM_NAME, {});
  return server;
}
