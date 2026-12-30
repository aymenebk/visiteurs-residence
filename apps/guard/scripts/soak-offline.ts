// Offline soak test (005:T024, SC-001/SC-002/SC-003): 100 items captured and synced by the app's own
// queue, capture path and sync engine, while the process is killed and answers are lost, against the
// real backend, which counts how often each key was recorded (005:T014).
//
//   TEST_SUPPORT=true npm run start -w backend          (development database, seeded)
//   npm run soak:offline -w @visiteurs/guard            (API_URL, default http://localhost:3000)
//
// What it covers: SIGKILL while capturing and while sending (nothing survives but the files on disk,
// as after a reboot), and answers dropped after the server recorded the item. What it does not:
// expo-sqlite and Android themselves (node:sqlite here). For those, on a phone: queue items in
// airplane mode, kill the app or reboot, reconnect, then `npm run soak:offline … -- --check=N`
// compares the backend's counters with the N items queued.
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createApiClient } from "@visiteurs/contract";

import { OfflineCapture } from "../src/offline/capture/capture";
import { migrate } from "../src/offline/db/migrations";
import { OfflineQueue } from "../src/offline/db/queue";
import { SyncEngine } from "../src/offline/sync/engine";
import { openTestDatabase } from "../tests/support/sqliteDriver";

const PAIRS = 50; // an entry with its photo, then its exit: 100 items
const API_URL = process.env["API_URL"] ?? "http://localhost:3000";

interface Plan {
  guardId: string;
  token: string;
  items: { kind: "entry" | "exit"; key: string; plate: string; capturedAt: string }[];
}

// ── the « phone »: one process per run, killed by the parent ───────────────────────────────────

async function phone(dir: string, mode: "capture" | "sync", baseUrl: string): Promise<void> {
  const plan = JSON.parse(readFileSync(join(dir, "plan.json"), "utf8")) as Plan;
  const db = openTestDatabase(join(dir, "offline.db"));
  await migrate(db);
  const queue = new OfflineQueue(db);
  const folder = join(dir, "photos");
  mkdirSync(folder, { recursive: true });
  const photos = {
    save: (source: string, key: string) => {
      const target = join(folder, `${key}.jpg`);
      copyFileSync(source, target);
      return Promise.resolve(target);
    },
    remove: (path: string) => Promise.resolve(rmSync(path, { force: true })),
  };

  if (mode === "capture") {
    const capture = new OfflineCapture(queue, photos);
    const uri = join(dir, "camera.jpg");
    for (const { kind, key, plate, capturedAt } of plan.items) {
      const common = { idempotencyKey: key, capturedAt, plate, plateNonStandardConfirmed: false };
      const options = { guardId: plan.guardId };
      if (kind === "entry") {
        await capture.entry(
          { ...common, bloc: 5, apartment: 12, withoutPhoto: false, closePreviousOpenVisit: false },
          { ...options, photo: { uri, name: "photo.jpg", type: "image/jpeg" } },
        );
      } else {
        await capture.exit({ ...common, withoutPhoto: true, recordWithoutEntry: false }, options);
      }
      process.stdout.write(".");
    }
    return;
  }

  const api = createApiClient({ baseUrl, getToken: () => plan.token });
  const engine = new SyncEngine({
    queue,
    photos,
    run: (request) => request(api),
    readPhoto: (path) => new Blob([readFileSync(path)], { type: "image/jpeg" }),
  });
  await engine.recover();
  queue.subscribe(() => process.stdout.write("."));
  for (let pass = 0; (await queue.waiting()).count > 0; pass++) {
    if (pass > 200) throw new Error("the queue does not empty");
    const { stoppedBy } = await engine.sync({ force: true });
    if (stoppedBy === "auth" || stoppedBy === "error") {
      throw new Error(`the server refuses the queue: ${engine.getStatus().lastError}`);
    }
  }
  const refused = await queue.list("quarantined");
  if (refused.length > 0) {
    throw new Error(`quarantined: ${JSON.stringify(refused.map((item) => item.serverResult))}`);
  }
}

// ── the test ───────────────────────────────────────────────────────────────────────────────────

/** Runs the phone; with `killAfter`, SIGKILL after that many steps. True when it finished. */
function run(dir: string, mode: string, baseUrl: string, killAfter = Infinity): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ["--import", "tsx", __filename, "--phone", dir, mode, baseUrl],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    let steps = 0;
    child.stdout.on("data", (chunk: Buffer) => {
      steps += chunk.length;
      if (steps >= killAfter) child.kill("SIGKILL");
    });
    child.on("exit", (code, signal) => {
      if (code === 0) resolve(true);
      else if (signal === "SIGKILL" || steps >= killAfter) resolve(false);
      else reject(new Error(`${mode} failed (exit ${code})`));
    });
  });
}

/** Forwards to the backend; every `n`th item is recorded there but its answer never comes back. */
async function lossyProxy(n: number) {
  let items = 0;
  let lost = 0;
  const server = createServer((req, res) => {
    const upstream = httpRequest(
      new URL(req.url ?? "/", API_URL),
      { method: req.method, headers: req.headers },
      (answer) => {
        if (++items % n === 0) {
          lost++;
          answer.resume().on("end", () => req.socket.destroy());
          return;
        }
        res.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(res);
      },
    );
    upstream.on("error", () => req.socket.destroy());
    req.on("error", () => upstream.destroy());
    req.pipe(upstream);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    lost: () => lost,
    close: () => server.close(),
  };
}

interface Counters {
  items: { key: string; received: number; applied: number }[];
  duplicates: string[];
  missing: string[];
}

async function counters(): Promise<Counters> {
  const res = await fetch(`${API_URL}/v1/__test/sync-counters`);
  if (!res.ok)
    throw new Error(`no counters (${res.status}): start the backend with TEST_SUPPORT=true`);
  return (await res.json()) as Counters;
}

function verify({ items, duplicates, missing }: Counters, expected: number): void {
  const retries = items.reduce((sum, item) => sum + item.received - 1, 0);
  console.log(
    `${items.length}/${expected} items on the server, ${missing.length} lost, ` +
      `${duplicates.length} duplicates, ${retries} resends`,
  );
  if (items.length !== expected || missing.length > 0 || duplicates.length > 0) {
    throw new Error("SOAK FAILED");
  }
}

async function newBatch(root: string, name: string): Promise<string> {
  const deviceId = randomUUID();
  const session = await createApiClient({ baseUrl: API_URL }).guardLogin({
    identifier: "g01",
    password: "Gardien01",
    deviceId,
  });
  const dir = join(root, name);
  mkdirSync(dir);
  const run = String(Date.now()).slice(-5);
  const start = Date.now() - 3 * 3_600_000; // a 3-hour outage
  const items = Array.from({ length: PAIRS }, (_, i) => {
    const plate = `${run}${String(i).padStart(2, "0")}.123.16`;
    const at = (seconds: number) => new Date(start + i * 60_000 + seconds * 1000).toISOString();
    return [
      { kind: "entry", key: randomUUID(), plate, capturedAt: at(0) },
      { kind: "exit", key: randomUUID(), plate, capturedAt: at(30) },
    ] as Plan["items"];
  }).flat();
  const plan: Plan = { guardId: session.guard!.id, token: session.token, items };
  writeFileSync(join(dir, "plan.json"), JSON.stringify(plan));
  // JPEG markers around 200 KB of filler: the size of a compressed photo.
  const jpeg = Buffer.alloc(200 * 1024, 0x55);
  jpeg.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  jpeg.set([0xff, 0xd9], jpeg.length - 2);
  writeFileSync(join(dir, "camera.jpg"), jpeg);
  await fetch(`${API_URL}/v1/__test/sync-counters/reset`, { method: "POST" });
  return dir;
}

function checkPhoneIsEmpty(dir: string): void {
  const left = existsSync(join(dir, "photos")) ? readdirSync(join(dir, "photos")) : [];
  if (left.length > 0) throw new Error(`${left.length} photo files left on the phone`);
}

async function main(): Promise<void> {
  await counters(); // fails early when the backend is not in test mode
  const root = mkdtempSync(join(tmpdir(), "soak-offline-"));
  try {
    const rough = await newBatch(root, "rough");
    let kills = 0;
    for (const after of [7, 31, 58]) if (!(await run(rough, "capture", "-", after))) kills++;
    await run(rough, "capture", "-");
    const proxy = await lossyProxy(9);
    for (const after of [5, 14, 33, 50]) if (!(await run(rough, "sync", proxy.url, after))) kills++;
    await run(rough, "sync", proxy.url);
    proxy.close();
    console.log(`rough run: ${kills} kills, ${proxy.lost()} answers lost`);
    verify(await counters(), PAIRS * 2);
    checkPhoneIsEmpty(rough);

    const clean = await newBatch(root, "clean");
    await run(clean, "capture", "-");
    const t0 = Date.now();
    await run(clean, "sync", API_URL);
    const seconds = (Date.now() - t0) / 1000;
    console.log(`clean run: 100 items synced in ${seconds.toFixed(1)} s (SC-003: under 60)`);
    verify(await counters(), PAIRS * 2);
    if (seconds > 60) throw new Error("SOAK FAILED: over 1 minute");
    console.log("SOAK OK");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

async function start([flag = "", ...rest]: string[]): Promise<void> {
  if (flag === "--phone") await phone(rest[0]!, rest[1] as "capture" | "sync", rest[2]!);
  else if (flag.startsWith("--check=")) {
    verify(await counters(), Number(flag.slice("--check=".length)));
  } else await main();
}

start(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
