import type { ServerResponse } from "node:http";
import type { Device, GatewayEvent } from "@cocoon/shared";
import type { Services } from "../ports.js";
import { BASE_HEADERS } from "./security.js";
import { createGuard, eventFor, requestOf, type Guard } from "./scope.js";

const PING_TIME = 15_000;
/** What a client may leave unread before it is dropped; it comes back and reads the state again. */
const BUFFER_LIMIT = 4 * 1024 * 1024;
const PER_DEVICE = 8;

interface Client {
  res: ServerResponse;
  device: Device;
  token: string;
  guard: Guard;
  /** The answers whose request was given with them. */
  asked: Set<string>;
}

export interface EventHub {
  add(res: ServerResponse, device: Device, token: string): void;
  /** Ends the streams of a device at once, for a revocation. */
  drop(deviceId: string): void;
  /** Ends every stream and stops listening. */
  close(): void;
}

export function createEventHub(services: Services, pingTime = PING_TIME): EventHub {
  const { bus, devices } = services;
  const clients = new Set<Client>();
  const of = (deviceId: string): Client[] => [...clients].filter((client) => client.device.id === deviceId);

  /** Marks the device offline with its last stream. */
  const forget = (client: Client): void => {
    if (clients.delete(client) && of(client.device.id).length === 0) devices.seen(client.device.id, false);
  };

  const finish = (client: Client): void => {
    client.res.end();
    // A client that does not read would keep the stream half open for ever.
    setTimeout(() => client.res.destroy(), 2_000).unref();
  };

  const write = (client: Client, event: GatewayEvent, line?: string): void => {
    if (client.res.writableLength > BUFFER_LIMIT) {
      client.res.destroy();
      return;
    }
    client.res.write(line ?? lineOf(event));
  };

  const deliver = (event: GatewayEvent): void => {
    let whole: string | undefined;
    for (const client of [...clients]) {
      const seen = eventFor(client.guard, client.device, event);
      if (!seen) continue;
      if (client.guard.oneDoc && seen.type === "message" && !client.asked.has(seen.message.id)) {
        const request = requestOf(client.guard, services.sessions, seen.message);
        if (request) write(client, { type: "message", message: request });
        client.asked.add(seen.message.id);
      }
      // Most clients see the same event: write it once.
      write(client, seen, seen === event ? (whole ??= lineOf(event)) : undefined);
    }
    if (event.type !== "device") return;
    if (event.device.status === "revoked") return drop(event.device.id);
    for (const client of of(event.device.id)) {
      client.device = event.device;
      client.guard = createGuard(services, event.device);
    }
  };

  const drop = (deviceId: string): void => {
    // Not `forget`: « offline » must not take the place of « revoked ».
    for (const client of of(deviceId)) {
      clients.delete(client);
      finish(client);
    }
  };

  const offBus = bus.on(deliver);
  const timer = setInterval(() => {
    const ping: GatewayEvent = { type: "ping", at: new Date().toISOString() };
    for (const client of [...clients]) {
      // A stream outlives the check made when it opened: an expired token ends it here.
      if (devices.authenticate(client.token)) write(client, ping);
      else {
        forget(client);
        finish(client);
      }
    }
  }, pingTime);
  timer.unref();

  return {
    add(res, device, token) {
      const others = of(device.id);
      if (others.length >= PER_DEVICE) {
        clients.delete(others[0]!);
        finish(others[0]!);
      }
      const client: Client = { res, device, token, guard: createGuard(services, device), asked: new Set() };
      res.writeHead(200, { ...BASE_HEADERS, "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store" });
      res.socket?.setNoDelay(true);
      res.on("error", () => res.destroy());
      res.on("close", () => forget(client));
      clients.add(client);
      write(client, { type: "hello", at: new Date().toISOString() });
      if (others.length === 0) devices.seen(device.id, true);
    },
    drop,
    close() {
      clearInterval(timer);
      offBus();
      for (const client of [...clients]) {
        forget(client);
        finish(client);
      }
    },
  };
}

const lineOf = (event: GatewayEvent): string => `data: ${JSON.stringify(event)}\n\n`;
