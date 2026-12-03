# 03 — Phase 2: Dashboard Backend

Goal: Create a small Next.js API that accepts sensor readings and stores them in SQLite.

You will end this phase with two working endpoints:
- `POST /api/readings` — the ESP32 will call this later
- `GET /api/readings` — returns latest + history

No UI yet. Just data in and data out.

---

## Prerequisites

- Node.js 18 or newer (`node -v`). On Fedora:
  ```bash
  sudo dnf install nodejs npm
  ```
- Build tools, in case `better-sqlite3` has to compile itself:
  ```bash
  sudo dnf install gcc-c++ make python3
  ```
- Basic terminal comfort
- Phase 1 working (you don’t need the ESP32 for this phase)

---

## Step 1 — Create the Next.js project

Open a terminal in the `mine-sensor-monitor` folder and run:

```bash
npx create-next-app@latest dashboard --typescript --tailwind --eslint --app --src-dir --import-alias "@/*" --use-npm
```

Answer the prompts (defaults are fine).  
When it finishes:

```bash
cd dashboard
npm install better-sqlite3
npm install -D @types/better-sqlite3
```

`better-sqlite3` is a fast, simple SQLite library that works well for a portfolio project.

If the install fails with a compile error, install the build tools from the prerequisites above and run `npm install better-sqlite3` again.

Add the database to `.gitignore` so test data never lands in Git:

```
/data/*.db
```

---

## Step 2 — Project structure we will use

```
dashboard/
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   └── readings/
│   │   │       └── route.ts      ← our API
│   │   ├── layout.tsx
│   │   └── page.tsx
│   ├── lib/
│   │   └── db.ts                 ← SQLite setup
│   └── types/
│       └── readings.ts           ← TypeScript types
├── data/
│   └── readings.db               ← created automatically
```

---

## Step 3 — Define the data shape

Create `src/types/readings.ts`:

```ts
export interface Reading {
  id?: number;
  deviceId: string;
  temperature: number | null;
  humidity: number | null;
  vibration: boolean;
  waterLevel: number | null;   // raw ADC or mapped 0-100
  createdAt?: string;
}

export interface CreateReadingPayload {
  deviceId: string;
  temperature?: number;
  humidity?: number;
  vibration?: boolean;
  waterLevel?: number;
  apiKey: string;
}
```

---

## Step 4 — Database helper

Create `src/lib/db.ts`:

```ts
import Database from "better-sqlite3";
import path from "path";
import fs from "fs";

const dataDir = path.join(process.cwd(), "data");
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, "readings.db");
const db = new Database(dbPath);

// Create table if it does not exist
db.exec(`
  CREATE TABLE IF NOT EXISTS readings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id TEXT NOT NULL,
    temperature REAL,
    humidity REAL,
    vibration INTEGER NOT NULL DEFAULT 0,
    water_level REAL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

export default db;
```

---

## Step 5 — The API route

Create `src/app/api/readings/route.ts`:

```ts
import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import type { CreateReadingPayload } from "@/types/readings";

// Simple per-device API keys (change these later)
const VALID_KEYS: Record<string, string> = {
  "esp32-mine-01": "dev-key-change-me-later",
};

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as CreateReadingPayload;

    // Basic validation
    if (!body.deviceId || !body.apiKey) {
      return NextResponse.json(
        { error: "deviceId and apiKey are required" },
        { status: 400 }
      );
    }

    if (VALID_KEYS[body.deviceId] !== body.apiKey) {
      return NextResponse.json({ error: "Invalid API key" }, { status: 401 });
    }

    const stmt = db.prepare(`
      INSERT INTO readings (device_id, temperature, humidity, vibration, water_level)
      VALUES (?, ?, ?, ?, ?)
    `);

    const result = stmt.run(
      body.deviceId,
      body.temperature ?? null,
      body.humidity ?? null,
      body.vibration ? 1 : 0,
      body.waterLevel ?? null
    );

    return NextResponse.json({
      success: true,
      id: result.lastInsertRowid,
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const limit = Math.min(Number(searchParams.get("limit") || 50), 200);
  const deviceId = searchParams.get("deviceId");

  let rows;
  if (deviceId) {
    rows = db
      .prepare(
        `SELECT * FROM readings WHERE device_id = ? ORDER BY created_at DESC LIMIT ?`
      )
      .all(deviceId, limit);
  } else {
    rows = db
      .prepare(`SELECT * FROM readings ORDER BY created_at DESC LIMIT ?`)
      .all(limit);
  }

  // Convert vibration back to boolean
  const readings = rows.map((r: any) => ({
    ...r,
    vibration: Boolean(r.vibration),
  }));

  return NextResponse.json({ readings });
}
```

---

## Step 6 — Test the API manually

Start the development server:

```bash
npm run dev
```

Open another terminal and test with curl (or use Postman / Thunder Client):

**Create a reading:**

```bash
curl -X POST http://localhost:3000/api/readings \
  -H "Content-Type: application/json" \
  -d '{
    "deviceId": "esp32-mine-01",
    "apiKey": "dev-key-change-me-later",
    "temperature": 24.5,
    "humidity": 48,
    "vibration": false,
    "waterLevel": 1200
  }'
```

You should get: `{"success":true,"id":1}`

**Read the data:**

```bash
curl http://localhost:3000/api/readings
```

You should see the reading you just inserted.

---

## What you have built

- A real HTTP API
- Input validation
- Per-device API key check (basic security)
- Persistent storage in SQLite
- Ability to query latest readings

This is already more than many portfolio projects show.

---

## Phase 2 checklist

- [ ] `npm run dev` starts without errors
- [ ] POST with correct key returns `success: true`
- [ ] POST with wrong key returns 401
- [ ] GET returns the inserted reading
- [ ] A file `data/readings.db` appears after the first POST

When all boxes are ticked → go to [05-phase4-connect.md](05-phase4-connect.md) (or [deployment.md](deployment.md) for the full dashboard & MQTT setup).
