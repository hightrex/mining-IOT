import { EventEmitter } from "events";
import type { StreamPacket } from "@/types/sensor";

const MAX_SSE_CONNECTIONS = Math.max(
  1,
  Number(process.env.MAX_SSE_CONNECTIONS ?? 100) || 100
);

// Single in-process event bus: ingest/admin routes publish, SSE route subscribes.
// A multi-instance deployment would replace this with Redis pub/sub or MQTT.
class ReadingEventBus extends EventEmitter {
  private activeConnections = 0;

  constructor() {
    super();
    this.setMaxListeners(0);
  }

  publish(packet: StreamPacket) {
    this.emit("packet", packet);
  }

  tryAcquireStreamSlot(): boolean {
    if (this.activeConnections >= MAX_SSE_CONNECTIONS) {
      return false;
    }
    this.activeConnections++;
    return true;
  }

  releaseStreamSlot(): void {
    if (this.activeConnections > 0) {
      this.activeConnections--;
    }
  }
}

const globalForBus = globalThis as unknown as { readingBus?: ReadingEventBus };

export const readingBus = globalForBus.readingBus ?? new ReadingEventBus();
globalForBus.readingBus = readingBus;
