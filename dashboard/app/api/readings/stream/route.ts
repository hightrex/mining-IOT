import { NextRequest } from "next/server";
import { isDashboardRequestAuthenticated } from "@/lib/auth";
import { readingBus } from "@/lib/eventBus";
import { ensureOfflineMonitorStarted } from "@/lib/offlineMonitor";
import type { StreamPacket } from "@/types/sensor";

export const dynamic = "force-dynamic"; // never cache a live stream

export async function GET(req: NextRequest) {
  if (!isDashboardRequestAuthenticated(req)) {
    return new Response("unauthorized", { status: 401 });
  }

  ensureOfflineMonitorStarted();

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      const send = (packet: StreamPacket) => {
        try {
          const chunk = `data: ${JSON.stringify(packet)}\n\n`;
          controller.enqueue(encoder.encode(chunk));
        } catch {
          // Ignore enqueue after close
        }
      };

      readingBus.on("packet", send);

      const heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`: heartbeat\n\n`));
        } catch {
          clearInterval(heartbeat);
        }
      }, 15000);

      req.signal.addEventListener("abort", () => {
        clearInterval(heartbeat);
        readingBus.off("packet", send);
        try {
          controller.close();
        } catch {
          // Already closed
        }
      });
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
