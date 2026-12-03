import { EventEmitter } from "events";
import type { StreamPacket } from "@/types/sensor";

// Single in-process event bus: ingest/admin routes publish, SSE route subscribes.
// A multi-instance deployment would replace this with Redis pub/sub or MQTT.
class ReadingEventBus extends EventEmitter {
  publish(packet: StreamPacket) {
    this.emit("packet", packet);
  }
}

const globalForBus = globalThis as unknown as { readingBus?: ReadingEventBus };

export const readingBus = globalForBus.readingBus ?? new ReadingEventBus();
globalForBus.readingBus = readingBus;
