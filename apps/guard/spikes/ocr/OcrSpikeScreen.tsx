// Spike 002:T005 — OCR measurement harness (route /spike/ocr, development builds only).
// Each attempt: type the real plate, shoot, ML Kit reads the photo, the result and timings are
// stored on the phone. Nothing here estimates a value: every number comes from a real attempt.
import TextRecognition from "@react-native-ml-kit/text-recognition";
import { isStandardPlate, normalizePlate } from "@visiteurs/contract";
import { Button, TextField, useTheme } from "@visiteurs/mobile-core";
import { useState } from "react";
import { Alert, Image, ScrollView, Share, StyleSheet, Text, View } from "react-native";

import { CaptureScreen, type CapturedPhoto } from "../../src/capture/CaptureScreen";
import {
  isCorrect,
  summarizeByGroup,
  toCsv,
  toJson,
  type Attempt,
  type Condition,
  type OcrSource,
} from "./metrics";
import { extractPlateCandidate, type OcrText } from "./plate";
import { deviceInfo, loadAttempts, photoBytes, saveAttempts } from "./store";

type Step = "setup" | "camera" | "result";

const ms = (v: number | null) => (v === null ? "—" : `${Math.round(v)} ms`);
const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)} %`);

export default function OcrSpikeScreen() {
  const theme = useTheme();
  const [attempts, setAttempts] = useState<Attempt[]>(loadAttempts);
  const [step, setStep] = useState<Step>("setup");
  const [expected, setExpected] = useState("");
  const [condition, setCondition] = useState<Condition>("day");
  const [ocrSource, setOcrSource] = useState<OcrSource>("compressed");
  const [last, setLast] = useState<{ attempt: Attempt; uri: string } | null>(null);

  const text = { color: theme.colors.text, fontSize: theme.fontSizes.body };
  const muted = { color: theme.colors.textMuted, fontSize: theme.fontSizes.label };
  const expectedPlate = normalizePlate(expected);

  function store(next: Attempt[]) {
    setAttempts(next);
    saveAttempts(next);
  }

  async function onCaptured(shot: CapturedPhoto) {
    const source = ocrSource === "compressed" ? shot.photo : shot.original;
    const started = performance.now();
    let parsed: OcrText | null = null;
    let error: string | null = null;
    try {
      parsed = await TextRecognition.recognize(source.uri);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    const done = performance.now();
    const candidate = parsed ? extractPlateCandidate(parsed) : null;
    const shownAt = performance.now();

    const attempt: Attempt = {
      id: `${Date.now()}`,
      at: new Date().toISOString(),
      condition,
      torch: shot.torch,
      ocrSource,
      expected: expectedPlate,
      ocrText: parsed ? parsed.text : "",
      candidate: candidate?.plate ?? null,
      correct: error === null && isCorrect(expectedPlate, candidate?.plate ?? null),
      captureMs: Math.round(shot.captureMs),
      // The compressed photo is always produced (it is the photo sent with the visit).
      compressMs: Math.round(shot.compressMs),
      ocrMs: Math.round(done - started),
      totalMs: Math.round(shownAt - shot.shutterAt),
      photoWidth: source.width,
      photoHeight: source.height,
      photoBytes: photoBytes(shot.photo.uri),
      error,
    };
    store([...attempts, attempt]);
    setLast({ attempt, uri: source.uri });
    setStep("result");
  }

  function exportAs(kind: "json" | "csv") {
    const message = kind === "json" ? toJson(deviceInfo(), attempts) : toCsv(attempts);
    void Share.share({ title: `spike-ocr.${kind}`, message });
  }

  function reset() {
    Alert.alert("Effacer tous les essais ?", "Exportez-les d'abord si besoin.", [
      { text: "Annuler", style: "cancel" },
      { text: "Effacer", style: "destructive", onPress: () => store([]) },
    ]);
  }

  if (step === "camera") {
    return (
      <CaptureScreen
        hint={`Attendu : ${expectedPlate}`}
        onCaptured={(shot) => void onCaptured(shot)}
        onManualEntry={() => setStep("setup")}
      />
    );
  }

  const page = [styles.page, { backgroundColor: theme.colors.background }];
  const content = { padding: theme.spacing.lg, gap: theme.spacing.md };

  if (step === "result" && last) {
    const a = last.attempt;
    return (
      <ScrollView style={page} contentContainerStyle={content}>
        <Image source={{ uri: last.uri }} style={styles.preview} resizeMode="contain" />
        <Text
          style={[text, styles.big, { color: a.correct ? theme.colors.text : theme.colors.danger }]}
        >
          {a.correct ? "✓ Lu correctement" : "✗ Lecture incorrecte"}
        </Text>
        <Text style={text}>Attendu : {a.expected}</Text>
        <Text style={text}>Lu : {a.candidate ?? "(rien)"}</Text>
        {a.error ? (
          <Text style={[text, { color: theme.colors.danger }]}>Erreur OCR : {a.error}</Text>
        ) : null}
        <Text style={muted}>
          Prise {ms(a.captureMs)} · compression {ms(a.compressMs)} · OCR {ms(a.ocrMs)} · total{" "}
          {ms(a.totalMs)}
        </Text>
        <Text style={muted}>Texte brut : {a.ocrText.replace(/\n/g, " ⏎ ") || "(vide)"}</Text>
        <Button label="Essai suivant" onPress={() => setStep("camera")} />
        <Button
          label="Supprimer cet essai (photo ratée)"
          variant="secondary"
          onPress={() => {
            store(attempts.filter((x) => x.id !== a.id));
            setStep("setup");
          }}
        />
        <Button label="Retour au tableau" variant="secondary" onPress={() => setStep("setup")} />
      </ScrollView>
    );
  }

  const rows = summarizeByGroup(attempts);
  const canShoot = expectedPlate.length > 0;

  return (
    <ScrollView style={page} contentContainerStyle={content}>
      <Text style={[text, styles.big]}>Spike OCR (002:T005)</Text>
      <TextField
        label="Plaque réelle (saisie à la main avant la photo)"
        value={expected}
        onChangeText={setExpected}
        autoCapitalize="characters"
        testID="spike-expected"
      />
      {canShoot && !isStandardPlate(expectedPlate) ? (
        <Text style={muted}>Plaque non standard : {expectedPlate}</Text>
      ) : null}
      <View style={styles.row}>
        <Button
          style={styles.flex}
          label="Jour"
          variant={condition === "day" ? "primary" : "secondary"}
          onPress={() => setCondition("day")}
        />
        <Button
          style={styles.flex}
          label="Nuit"
          variant={condition === "night" ? "primary" : "secondary"}
          onPress={() => setCondition("night")}
        />
      </View>
      <View style={styles.row}>
        <Button
          style={styles.flex}
          label="OCR photo compressée"
          variant={ocrSource === "compressed" ? "primary" : "secondary"}
          onPress={() => setOcrSource("compressed")}
        />
        <Button
          style={styles.flex}
          label="OCR photo originale"
          variant={ocrSource === "original" ? "primary" : "secondary"}
          onPress={() => setOcrSource("original")}
        />
      </View>
      <Button
        label="Prendre la photo"
        disabled={!canShoot}
        onPress={() => setStep("camera")}
        testID="spike-shoot"
      />

      <Text style={[text, styles.big]}>Résultats ({attempts.length} essais)</Text>
      {rows.length === 0 ? <Text style={muted}>Aucun essai.</Text> : null}
      {rows.map((r) => (
        <Text key={`${r.condition}${r.torch}${r.ocrSource}`} style={text}>
          {r.condition === "day" ? "Jour" : "Nuit"} · lampe {r.torch ? "oui" : "non"} ·{" "}
          {r.ocrSource}
          {"\n"}
          {r.correct}/{r.attempts} lus ({pct(r.readRate)}) · OCR méd. {ms(r.ocrMedianMs)} / p95{" "}
          {ms(r.ocrP95Ms)} · total méd. {ms(r.totalMedianMs)} / p95 {ms(r.totalP95Ms)}
        </Text>
      ))}
      <View style={styles.row}>
        <Button
          style={styles.flex}
          label="Exporter JSON"
          variant="secondary"
          onPress={() => exportAs("json")}
        />
        <Button
          style={styles.flex}
          label="Exporter CSV"
          variant="secondary"
          onPress={() => exportAs("csv")}
        />
      </View>
      <Button label="Effacer les essais" variant="danger" onPress={reset} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  big: { fontSize: 22, fontWeight: "600" },
  row: { flexDirection: "row", gap: 8 },
  flex: { flex: 1 },
  preview: { width: "100%", aspectRatio: 4 / 3 },
});
