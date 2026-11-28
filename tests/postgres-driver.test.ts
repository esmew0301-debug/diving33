import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { QUESTIONS } from "@/content/questions";

// Exercises the PRODUCTION driver (postgres.js over the Postgres wire protocol, as used with Supabase).
let server: PGLiteSocketServer;
let g: typeof import("@/server/game");

beforeAll(async () => {
  const pg = await PGlite.create();
  const port = 55000 + Math.floor(Math.random() * 5000);
  server = new PGLiteSocketServer({ db: pg, port, host: "127.0.0.1", maxConnections: 1 });
  await server.start();
  vi.resetModules();
  process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:${port}/postgres?sslmode=disable`;
  process.env.DB_POOL_MAX = "1";
  const db = await import("@/server/db");
  db.__setDbForTests(undefined);
  g = await import("@/server/game");
});

afterAll(async () => {
  delete process.env.DATABASE_URL;
  vi.useRealTimers();
  await server?.stop();
});

describe("postgres.js driver (production path)", () => {
  it("runs open → join → group start → retry → depth scoring → timeouts → reveal → history", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    let T = Date.now();
    const at = (d: number) => vi.setSystemTime((T += d));
    await g.newGame({ groupCount: 1, groupCapacity: 2, open: true });
    const a = await g.joinGroup({ groupNumber: 1, name: "Ana <b>" });
    const b = await g.joinGroup({ groupNumber: "1", name: "Ben" });
    await g.startGame(a.token);
    at(3000 + 4000);
    const r1 = await g.submitAnswer(a.token, QUESTIONS[0].id, "CO₂");
    expect(r1).toMatchObject({ isCorrect: true, depthAwarded: 30, personalDepth: 30 });
    expect((await g.submitAnswer(a.token, QUESTIONS[0].id, "CO₂")).duplicate).toBe(true);
    expect(await g.submitAnswer(b.token, QUESTIONS[0].id, "oxygen")).toMatchObject({ isCorrect: false, depthAwarded: 0, personalDepth: 0 });
    at(20 * 60 * 1000); // everything else times out
    const st = await g.getPublicState(a.token);
    expect(st.session.status).toBe("revealed");
    expect(st.me?.displayName).toBe("Ana b");
    expect(st.leaderboard?.[0]).toMatchObject({ groupNumber: 1, totalDepth: 30, members: 2, rank: 1 });
    const h = await g.getHistory(b.token);
    expect(h.entries[0]).toMatchObject({ myAnswer: "oxygen", isCorrect: false, depthAwarded: 0 });
    expect(h.entries[1]).toMatchObject({ myAnswer: null, attempts: [] });
  });
});

describe("host RESTART on the production driver", () => {
  it("wipes the game atomically and invalidates old tokens", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    let T = Date.now() + 3600_000;
    const at = (d: number) => vi.setSystemTime((T += d));
    at(0);
    process.env.HOST_PASSWORD = "pg-test-pw";
    const host = await import("@/server/host");
    await g.newGame({ groupCount: 4, groupCapacity: 4 }); // the previous test left a finished game
    await host.hostLogin("pg-test-pw");
    const a = await g.joinGroup({ groupNumber: 1, name: "Ana" });
    const b = await g.joinGroup({ groupNumber: 3, name: "Bo" });
    await g.startGame(a.token);
    at(3000 + 2000);
    expect((await g.submitAnswer(a.token, QUESTIONS[0].id, "CO2")).depthAwarded).toBe(30);
    const old = (await g.getPublicState(a.token)).session.id;

    const { sessionId } = await g.restartGame();
    expect(sessionId).not.toBe(old);
    const { getDb } = await import("@/server/db");
    const db = await getDb();
    expect(db.driver).toBe("postgres");
    const [c] = await db.query<Record<string, number>>(
      `select (select count(*)::int from sessions) s, (select count(*)::int from groups) g, (select count(*)::int from participants) p,
              (select count(*)::int from dive_results) r, (select count(*)::int from dive_attempts) a, (select count(*)::int from host_sessions) h`,
    );
    expect(c).toEqual({ s: 1, g: 4, p: 0, r: 0, a: 0, h: 0 });
    const st = await g.getPublicState(a.token);
    expect(st).toMatchObject({ me: null, group: null, leaderboard: null, session: { id: sessionId, opened: false } });
    await expect(g.submitAnswer(a.token, QUESTIONS[0].id, "CO2")).rejects.toThrow(/diver slot was not found/);
    await expect(g.joinGroup({ groupNumber: 3, name: "Bo", token: b.token })).rejects.toThrow(/Waiting for the host/);
    delete process.env.HOST_PASSWORD;
  });
});
