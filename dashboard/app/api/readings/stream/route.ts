import { NextRequest } from "next/server";
import {
  isDashboardRequestAuthenticated,
  SESSION_COOKIE,
  verifySessionToken,
} from "@/lib/auth";
import { readingBus } from "@/lib/eventBus";
import { ensureOfflineMonitorStarted } from "@/lib/offlineMonitor";
import type { StreamPacket } from "@/types/sensor";

export const dynamic = "force-dynamic"; // never cache a live stream

export async function GET(req: NextRequest) {
  if (!isDashboardRequestAuthenticated(req)) {
    return new Response("unauthorized", { status: 401 });
  }

  if (!readingBus.tryAcquireStreamSlot()) {
    return new Response("too many active streams", { status: 503 });
  }

  ensureOfflineMonitorStarted();

  const token = req.cookies.get(SESSION_COOKIE)?.value;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      let heartbeat: NodeJS.Timeout | undefined;

      const closeStream = () => {
        if (closed) return;
        closed = true;
        if (heartbeat) clearInterval(heartbeat);
        readingBus.off("packet", send);
        readingBus.releaseStreamSlot();
        try {
          controller.close();
        } catch {
          // Already closed
        }
      };

      const send = (packet: StreamPacket) => {
        if (closed) return;
        if (!verifySessionToken(token)) {
          closeStream();
          return;
        }
        try {
          const chunk = `data: ${JSON.stringify(packet)}\n\n`;
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closeStream();
        }
      };

      readingBus.on("packet", send);

      heartbeat = setInterval(() => {
        if (!verifySessionToken(token)) {
          closeStream();
          return;
        }
        try {
          controller.enqueue(encoder.encode(`: heartbeat\n\n`));
        } catch {
          closeStream();
        }
      }, 15000);

      req.signal.addEventListener("abort", closeStream);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
