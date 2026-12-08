// Spike 005:T002 — offline modules measured on a real phone (route /spike/offline, development
// builds only). Nothing here estimates a value: every number comes from a run on the device.
import NetInfo, { type NetInfoState } from "@react-native-community/netinfo";
import { Button, useTheme } from "@visiteurs/mobile-core";
import * as BackgroundTask from "expo-background-task";
import { File, Paths } from "expo-file-system";
import * as SQLite from "expo-sqlite";
import { randomBytes, scryptSync } from "react-native-quick-crypto";
import { useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";

import { createExpoSqliteDriver } from "../../src/offline/db/expoSqliteDriver";
import { migrate } from "../../src/offline/db/migrations";
import { OfflineQueue, type QueuePayload } from "../../src/offline/db/queue";
import { openSpikeDb, SPIKE_TASK } from "./backgroundTask";

const now = () => globalThis.performance.now();
const round = (v: number) => Math.round(v * 10) / 10;
const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
const uuid = () =>
  Array.from(randomBytes(16))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

type Log = Record<string, string[]>;

export default function OfflineSpikeScreen() {
  const theme = useTheme();
  const [log, setLog] = useState<Log>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [net, setNet] = useState<string[]>([]);
  const launched = useRef(false);

  const put = (section: string, lines: string[]) => setLog((old) => ({ ...old, [section]: lines }));

  async function run(section: string, job: () => Promise<string[]>) {
    setBusy(section);
    try {
      const lines = await job();
      put(section, lines);
      console.log(`[spike-offline] ${section}: ${lines.join(" | ")}`);
    } catch (error) {
      const message = `ERREUR ${error instanceof Error ? error.message : String(error)}`;
      put(section, [message]);
      console.log(`[spike-offline] ${section}: ${message}`);
    } finally {
      setBusy(null);
    }
  }

  // NetInfo: the current state, then every change with its time (toggle Wi-Fi / airplane mode).
  useEffect(() => {
    const describe = (s: NetInfoState) =>
      `${new Date().toLocaleTimeString()} ${s.type} connecté=${String(s.isConnected)} internet=${String(s.isInternetReachable)}`;
    void NetInfo.fetch().then((s) => {
      console.log(`[spike-offline] netinfo départ: ${describe(s)}`);
      setNet((old) => [`départ ${describe(s)}`, ...old]);
    });
    return NetInfo.addEventListener((s) => {
      console.log(`[spike-offline] netinfo: ${describe(s)}`);
      setNet((old) => [describe(s), ...old].slice(0, 8));
    });
  }, []);

  // Launch counter: proves the database survives closing the app (open, force-stop, reopen).
  useEffect(() => {
    if (launched.current) return;
    launched.current = true;
    void run("persistance", async () => {
      const db = await openSpikeDb();
      await db.runAsync("INSERT INTO spike_events (kind, at) VALUES ('launch', ?)", [
        new Date().toISOString(),
      ]);
      const launches = await db.getFirstAsync<{ n: number }>(
        "SELECT COUNT(*) AS n FROM spike_events WHERE kind = 'launch'",
      );
      const background = await db.getFirstAsync<{ n: number; last: string | null }>(
        "SELECT COUNT(*) AS n, MAX(at) AS last FROM spike_events WHERE kind = 'background'",
      );
      return [
        `ouvertures de l'écran enregistrées : ${launches?.n ?? 0}`,
        `exécutions en arrière-plan enregistrées : ${background?.n ?? 0} (dernière : ${background?.last ?? "aucune"})`,
      ];
    });
  }, []);

  const sqliteJob = async () => {
    const db = await SQLite.openDatabaseAsync("spike-queue.db");
    await db.execAsync("DROP TABLE IF EXISTS queue_meta; DROP TABLE IF EXISTS pending_items;");
    const driver = createExpoSqliteDriver(db);
    const t0 = now();
    const version = await migrate(driver);
    const migrateMs = now() - t0;
    const queue = new OfflineQueue(driver);
    const keys = [uuid(), uuid(), uuid()];
    const t1 = now();
    for (const key of keys) {
      await queue.enqueue({
        idempotencyKey: key,
        kind: "call",
        payload: { blocNumber: 5 } as unknown as QueuePayload,
        capturedAt: new Date().toISOString(),
      });
    }
    const enqueueMs = (now() - t1) / keys.length;
    await queue.enqueue({
      idempotencyKey: keys[0]!,
      kind: "call",
      payload: { blocNumber: 5 } as unknown as QueuePayload,
      capturedAt: new Date().toISOString(),
    });
    const rows = await driver.all<{ idempotency_key: string; seq: number }>(
      "SELECT idempotency_key, seq FROM pending_items ORDER BY seq",
    );
    const orderOk = rows.length === 3 && rows.every((r, i) => r.idempotency_key === keys[i]);
    // Volume: 1000 rows in one transaction, then a read of them all.
    await db.execAsync("CREATE TABLE IF NOT EXISTS bulk (id INTEGER PRIMARY KEY, v TEXT)");
    await db.execAsync("DELETE FROM bulk");
    const t2 = now();
    await driver.transaction(async (tx) => {
      for (let i = 0; i < 1000; i++)
        await tx.run("INSERT INTO bulk (v) VALUES (?)", [`ligne ${i}`]);
    });
    const insertMs = now() - t2;
    const t3 = now();
    const all = await driver.all("SELECT * FROM bulk");
    const readMs = now() - t3;
    return [
      `migrations appliquées jusqu'à la version ${version} en ${round(migrateMs)} ms`,
      `file d'attente : 3 éléments, ordre FIFO ${orderOk ? "OK" : "FAUX"}, doublon de clé ignoré ${rows.length === 3 ? "OK" : "FAUX"}`,
      `ajout d'un élément : ${round(enqueueMs)} ms en moyenne`,
      `1000 lignes en une transaction : ${round(insertMs)} ms ; relecture de ${all.length} lignes : ${round(readMs)} ms`,
    ];
  };

  const filesJob = async () => {
    const bytes = new Uint8Array(300 * 1024).map((_, i) => i % 251); // a photo-sized payload
    const file = new File(Paths.document, "spike-photo.bin");
    if (file.exists) file.delete();
    const t0 = now();
    file.create();
    await file.write(bytes);
    const writeMs = now() - t0;
    const t1 = now();
    const back = await file.bytes();
    const readMs = now() - t1;
    const same = back.length === bytes.length && back[1000] === bytes[1000];
    const where = file.uri;
    file.delete();
    return [
      `dossier documents : ${Paths.document.uri}`,
      `écriture de ${bytes.length} octets : ${round(writeMs)} ms ; relecture : ${round(readMs)} ms ; contenu identique : ${same ? "oui" : "NON"}`,
      `fichier supprimé ensuite : ${file.exists ? "NON" : "oui"} (${where})`,
    ];
  };

  const backgroundJob = async () => {
    const status = await BackgroundTask.getStatusAsync();
    await BackgroundTask.registerTaskAsync(SPIKE_TASK, { minimumInterval: 15 });
    const triggered = await BackgroundTask.triggerTaskWorkerForTestingAsync();
    await new Promise((resolve) => setTimeout(resolve, 3000));
    const db = await openSpikeDb();
    const runs = await db.getFirstAsync<{ n: number }>(
      "SELECT COUNT(*) AS n FROM spike_events WHERE kind = 'background'",
    );
    return [
      `état du système (1 = restreint, 2 = disponible) : ${status}`,
      `tâche enregistrée, intervalle minimal 15 min ; déclenchement de test accepté : ${String(triggered)}`,
      `exécutions enregistrées dans la base : ${runs?.n ?? 0} (le déclenchement de test ne prouve pas le réveil réel : voir l'essai de 30 min)`,
    ];
  };

  const scryptJob = () => {
    const salt = randomBytes(16);
    const lines: string[] = [];
    for (const N of [8192, 16384, 32768, 65536]) {
      const times: number[] = [];
      try {
        for (let i = 0; i < 5; i++) {
          const t = now();
          scryptSync("Gardien01", salt, 32, { N, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });
          times.push(now() - t);
        }
        lines.push(
          `N=${N} r=8 p=1 : médiane ${round(median(times))} ms (min ${round(Math.min(...times))}, max ${round(Math.max(...times))}, 5 essais)`,
        );
      } catch (error) {
        lines.push(`N=${N} : ERREUR ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return Promise.resolve(lines);
  };

  const sections: { key: string; title: string; action: string; job: () => Promise<string[]> }[] = [
    {
      key: "sqlite",
      title: "expo-sqlite + ma file d'attente (T003)",
      action: "Lancer SQLite",
      job: sqliteJob,
    },
    {
      key: "fichiers",
      title: "expo-file-system (dossier documents)",
      action: "Lancer fichiers",
      job: filesJob,
    },
    {
      key: "fond",
      title: "expo-background-task",
      action: "Enregistrer + déclencher",
      job: backgroundJob,
    },
    {
      key: "scrypt",
      title: "react-native-quick-crypto : scrypt",
      action: "Mesurer scrypt",
      job: scryptJob,
    },
  ];

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      style={{ backgroundColor: theme.colors.background }}
    >
      <Text style={[styles.title, { color: theme.colors.text }]}>Spike hors ligne (005:T002)</Text>
      <Block
        title="Persistance (base fermée puis rouverte)"
        lines={log["persistance"]}
        theme={theme}
      />
      <Block title="NetInfo (coupe puis rétablis le Wi-Fi)" lines={net} theme={theme} />
      {sections.map((s) => (
        <View key={s.key} style={styles.block}>
          <Block title={s.title} lines={log[s.key]} theme={theme} />
          <Button
            label={busy === s.key ? "En cours…" : s.action}
            disabled={busy !== null}
            onPress={() => void run(s.key, s.job)}
          />
        </View>
      ))}
    </ScrollView>
  );
}

function Block({
  title,
  lines,
  theme,
}: {
  title: string;
  lines: string[] | undefined;
  theme: ReturnType<typeof useTheme>;
}) {
  return (
    <View style={styles.block}>
      <Text style={[styles.heading, { color: theme.colors.text }]}>{title}</Text>
      {(lines ?? ["—"]).map((line, i) => (
        <Text key={i} style={{ color: theme.colors.text }}>
          {line}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingTop: 48, gap: 16 },
  title: { fontSize: 22, fontWeight: "700" },
  block: { gap: 6 },
  heading: { fontSize: 16, fontWeight: "700" },
});
