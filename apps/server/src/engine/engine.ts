/**
 * The session engine: source of truth of the tuning session (ADR 0002). Audio frames in,
 * commands in; Reading (MCP) and UiState (WebSocket) out. No I/O: persistence and the clock
 * are injected, so it is tested by feeding synthetic frames.
 */
import {
  centsBetween,
  chooseDayPitch,
  computeStretch,
  defaultBModel,
  describeString,
  fitBModel,
  inharmonicityAt,
  inharmonicityProbeKeys,
  initialStringState,
  itemId,
  itemLabel,
  maxTargetHz,
  MeasurementPipeline,
  median,
  noteName,
  overtensionCents,
  parseNote,
  partialHz,
  passItems,
  PASSES,
  profileProblems,
  reduceString,
  referencePartial,
  referenceString,
  render,
  stringCount,
  targetFirstPartialHz,
  f0FromFirstPartial,
  toleranceCents,
  unisonInstruction,
  UNISON_CLEAN_PER_SEC,
  MIN_BEAT_STRENGTH,
  type BeatSample,
  type BModel,
  type Command,
  type CommandResult,
  type KeyProgress,
  type MeasurementTarget,
  type Pass,
  type PhotoMeta,
  type PipelineEvent,
  type Reading,
  type RenderedInstruction,
  type Settings,
  type SettingsResult,
  type StretchCurve,
  type StringAlert,
  type StringContext,
  type StringState,
  type UiState,
  type WorkItem,
} from '@oreille/core';
import type { Session } from '../session/schema.ts';

export const MIN_CONFIDENCE = 0.6;
const CHECKS_REQUIRED = 2;
const A4_KEY = 49;
const A4_STRIKES = 3;
const PROBE_STRIKES = 2;
const NO_AUDIO_MS = 3000;
const CLIP_HOLD_MS = 1000;
const VALIDATED_HOLD_MS = 8000;
const BEATS_KEEP_MS = 10_000;
const CLEAN_READINGS = 2;

type Measurement = Extract<PipelineEvent, { type: 'measurement' }>;
type Timed<T> = T & { readonly wallMs: number };

export type EngineOptions = {
  readonly session: Session;
  /** Called on every change of the session; `urgent` asks for an immediate write. */
  readonly persist: (session: Session, urgent: boolean) => void;
  readonly now: () => number;
  readonly sampleRate?: number;
};

type Listener = () => void;

export class Engine {
  #session: Session;
  readonly #persist: EngineOptions['persist'];
  readonly #now: () => number;
  #sampleRate: number;
  #pipeline: MeasurementPipeline;
  #targetKey = '';
  #bModel: BModel;
  #stretch: StretchCurve;

  #latest: Timed<Measurement> | null = null;
  #unstableAtWall: number | null = null;
  #beats: BeatSample[] = [];
  #level: Timed<{ rmsDb: number; peak: number; clipped: boolean }> | null = null;
  #lastClipWall = -Infinity;
  #lastFrameWall = -Infinity;
  #micWarnings: string[] = [];
  #photo: PhotoMeta | null = null;

  #machine: StringState = initialStringState();
  #initialOffset: number | null = null;
  #cleanReadings = 0;
  /** The strike that validated a string: its remaining readings belong to no one. */
  #spentStrikeAtMs: number | null = null;
  #lastValidated: { label: string | null; wallMs: number } | null = null;
  #passJustDone: { next: Pass; wallMs: number } | null = null;
  readonly #countedStrikes = new Set<number>();
  #probeValues = new Map<number, number[]>();
  readonly #listeners = new Set<Listener>();

  constructor(options: EngineOptions) {
    this.#session = options.session;
    this.#persist = options.persist;
    this.#now = options.now;
    this.#sampleRate = options.sampleRate ?? 48_000;
    this.#bModel = this.#computeBModel();
    this.#stretch = computeStretch((key) => inharmonicityAt(this.#bModel, key));
    this.#pipeline = new MeasurementPipeline({ sampleRate: this.#sampleRate, target: this.#target() });
    this.#targetKey = JSON.stringify(this.#pipeline.target);
  }

  get session(): Session {
    return this.#session;
  }

  onChange(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  // ————————————————————————————————————————— audio

  setSampleRate(sampleRate: number): void {
    if (sampleRate === this.#sampleRate) return;
    this.#sampleRate = sampleRate;
    this.#pipeline = new MeasurementPipeline({ sampleRate, target: this.#target() });
  }

  get sampleRate(): number {
    return this.#sampleRate;
  }

  /** Frames from the microphone or the test signal; those of the inactive source are dropped. */
  pushFrame(frame: Float32Array, source: 'micro' | 'test'): void {
    if (source !== this.#session.source) return;
    const wallMs = this.#now();
    this.#lastFrameWall = wallMs;
    for (const event of this.#pipeline.push(frame)) this.#onEvent(event, wallMs);
    this.#emit();
  }

  #onEvent(event: PipelineEvent, wallMs: number): void {
    switch (event.type) {
      case 'level':
        this.#level = { rmsDb: event.rmsDb, peak: event.peak, clipped: event.clipped, wallMs };
        if (event.clipped) this.#lastClipWall = wallMs;
        return;
      case 'strike':
        return;
      case 'unstable':
        this.#unstableAtWall = wallMs;
        return;
      case 'beats':
        this.#beats = [...this.#beats.filter((b) => b.atMs > wallMs - BEATS_KEEP_MS), { atMs: wallMs, beatsPerSec: event.beatsPerSec, strength: event.strength }];
        this.#onBeats();
        return;
      case 'measurement':
        this.#latest = { ...event, wallMs };
        this.#unstableAtWall = null;
        this.#onMeasurement(event);
        return;
    }
  }

  #onMeasurement(m: Measurement): void {
    const s = this.#session;
    if (m.confidence < MIN_CONFIDENCE || m.strikeAtMs === this.#spentStrikeAtMs) return;
    if (s.step === 1) return this.#onA4Strike(m);
    if (s.step === 3) return this.#onProbe(m);
    if (s.step !== 4) return;
    const item = this.currentItem();
    if (item === null || item.mode === 'together') return;

    if (this.#initialOffset === null) this.#initialOffset = m.offsetCents;
    const before = this.#machine.phase;
    this.#machine = reduceString(
      this.#machine,
      { type: 'measurement', atMs: m.atMs, strikeAtMs: m.strikeAtMs, offsetCents: m.offsetCents, confidence: m.confidence },
      this.#context(item),
    );
    if (before !== 'validated' && this.#machine.phase === 'validated') {
      if (item.mode === 'single' && item.string === referenceString(s.profile, item.key)) {
        this.#update({ referenceHz: { ...s.referenceHz, [String(item.key)]: m.referenceHz } });
      }
      this.#validate(item);
    }
  }

  #onA4Strike(m: Measurement): void {
    if (this.#countedStrikes.has(m.strikeAtMs)) return;
    this.#countedStrikes.add(m.strikeAtMs);
    const strikesCents = [...this.#session.a4.strikesCents, m.offsetCents].slice(-A4_STRIKES);
    if (strikesCents.length < A4_STRIKES) {
      this.#update({ a4: { ...this.#session.a4, strikesCents } }, true);
      return;
    }
    const measuredCents = median(strikesCents);
    const proposal = chooseDayPitch(measuredCents);
    this.#update({ step: 2, a4: { strikesCents, measuredCents, targetHz: proposal.targetHz } }, true);
  }

  #onProbe(m: Measurement): void {
    const key = this.#currentProbe();
    if (key === null || !m.bFitted) return;
    const values = this.#probeValues.get(m.strikeAtMs) ?? [];
    this.#probeValues.set(m.strikeAtMs, [...values, m.b]);
    if (this.#probeValues.size < PROBE_STRIKES) return;
    const perStrike = [...this.#probeValues.values()].map((v) => median(v));
    this.#probeValues = new Map();
    const points = [...this.#session.probes.points, { key, b: median(perStrike) }];
    this.#update({ probes: { points } }, true);
    if (this.#currentProbe() === null) this.#finishProbes();
  }

  #onBeats(): void {
    const item = this.currentItem();
    if (this.#session.step !== 4 || item?.mode !== 'together') return;
    const latest = this.#beats[this.#beats.length - 1] as BeatSample;
    const clean = latest.strength < MIN_BEAT_STRENGTH || latest.beatsPerSec < UNISON_CLEAN_PER_SEC;
    this.#cleanReadings = clean ? this.#cleanReadings + 1 : 0;
    if (this.#cleanReadings >= CLEAN_READINGS) this.#validate(item);
  }

  // ————————————————————————————————————————— plan

  #computeBModel(): BModel {
    const { points } = this.#session.probes;
    const { lastWoundKey } = this.#session.profile;
    return points.length > 0 ? fitBModel(points, lastWoundKey) : defaultBModel(lastWoundKey);
  }

  #refreshCurves(): void {
    this.#bModel = this.#computeBModel();
    this.#stretch = computeStretch((key) => inharmonicityAt(this.#bModel, key));
  }

  probeKeys(): number[] {
    const { keyCount, lastWoundKey } = this.#session.profile;
    return inharmonicityProbeKeys(keyCount, lastWoundKey);
  }

  #currentProbe(): number | null {
    const measured = new Set(this.#session.probes.points.map((p) => p.key));
    return this.probeKeys().find((k) => !measured.has(k)) ?? null;
  }

  #finishProbes(): void {
    this.#refreshCurves();
    this.#update({ step: 4, pass: 'remontee', current: null }, true);
    this.#resetItem();
  }

  /** The item being tuned in step 4: the one selected, or the first not yet done. */
  currentItem(): WorkItem | null {
    const s = this.#session;
    if (s.step !== 4) return null;
    if (s.current !== null) return s.current;
    const done = new Set(s.done);
    return passItems(s.profile, s.pass).find((item) => !done.has(itemId(s.pass, item))) ?? null;
  }

  #nextItemAfter(item: WorkItem): WorkItem | null {
    const s = this.#session;
    const done = new Set([...s.done, itemId(s.pass, item)]);
    const items = passItems(s.profile, s.pass);
    const index = items.findIndex((i) => itemId(s.pass, i) === itemId(s.pass, item));
    return [...items.slice(index + 1), ...items.slice(0, index)].find((i) => !done.has(itemId(s.pass, i))) ?? null;
  }

  #validate(item: WorkItem): void {
    const s = this.#session;
    this.#spentStrikeAtMs = this.#latest?.strikeAtMs ?? null;
    const next = this.#nextItemAfter(item);
    const validations = [...s.validations, this.#now()].slice(-50);
    const done = [...new Set([...s.done, itemId(s.pass, item)])];
    this.#lastValidated = { label: next ? itemLabel(s.profile, next) : null, wallMs: this.#now() };
    if (next !== null) {
      this.#update({ done, validations, current: next }, true);
    } else {
      const following = PASSES[PASSES.indexOf(s.pass) + 1];
      if (following !== undefined) this.#passJustDone = { next: following, wallMs: this.#now() };
      this.#update({ done, validations, current: null, pass: following ?? s.pass }, true);
    }
    this.#resetItem();
  }

  #resetItem(): void {
    this.#machine = initialStringState();
    this.#initialOffset = null;
    this.#cleanReadings = 0;
    this.#beats = [];
    this.#latest = null;
    this.#retarget();
  }

  #context(item: WorkItem): StringContext {
    const s = this.#session;
    const next = this.#nextItemAfter(item);
    const raising = s.pass === 'remontee' && item.mode === 'single' && this.#initialOffset !== null;
    return {
      toleranceCents: item.mode === 'match' ? 1 : toleranceCents(s.pass, item.key),
      aimCents: raising ? overtensionCents(this.#initialOffset as number, s.overtension) : 0,
      minConfidence: MIN_CONFIDENCE,
      checksRequired: CHECKS_REQUIRED,
      noteLabel: itemLabel(s.profile, item),
      nextLabel: next ? itemLabel(s.profile, next) : null,
      keyConfirmed: s.keysConfirmed.includes(item.key),
    };
  }

  // ————————————————————————————————————————— target

  /** Key the microphone listens for, whatever the step. */
  lockedKey(): number {
    const s = this.#session;
    if (s.step === 3) return this.#currentProbe() ?? A4_KEY;
    return this.currentItem()?.key ?? A4_KEY;
  }

  /** Today's la 3, or 440 Hz until it is chosen. */
  a4TargetHz(): number {
    return this.#session.a4.targetHz ?? 440;
  }

  #target(): MeasurementTarget {
    const s = this.#session;
    const key = this.lockedKey();
    const b = inharmonicityAt(this.#bModel, key);
    const n = referencePartial(key);
    // Pitches name the first partial, the one heard (as with a tuning fork).
    if (s.step < 3) {
      const f0 = f0FromFirstPartial(440, b);
      return { expectedF0Hz: f0, bPrior: b, referencePartial: n, targetReferenceHz: partialHz(f0, b, n), beatPartial: null };
    }
    if (s.step === 3) {
      // The piano is still where it was: listen around its present pitch.
      const a4 = 440 * 2 ** ((s.a4.measuredCents ?? 0) / 1200);
      const f0 = f0FromFirstPartial(a4 * 2 ** ((key - A4_KEY) / 12), b);
      return { expectedF0Hz: f0, bPrior: b, referencePartial: n, targetReferenceHz: partialHz(f0, b, n), beatPartial: null };
    }
    const item = this.currentItem();
    const f0 = f0FromFirstPartial(targetFirstPartialHz(this.#stretch, key, this.a4TargetHz()), b);
    if (item === null || item.mode === 'single') {
      return { expectedF0Hz: f0, bPrior: b, referencePartial: n, targetReferenceHz: partialHz(f0, b, n), beatPartial: null };
    }
    // Unisons: the side string goes to the measured pitch of the reference string.
    const reference = s.referenceHz[String(key)] ?? partialHz(f0, b, n);
    const expected = reference / (n * Math.sqrt(1 + b * n * n));
    return {
      expectedF0Hz: expected,
      bPrior: b,
      referencePartial: n,
      targetReferenceHz: reference,
      beatPartial: item.mode === 'together' ? n : null,
    };
  }

  #retarget(): void {
    const target = this.#target();
    const key = JSON.stringify(target);
    if (key === this.#targetKey) return;
    this.#targetKey = key;
    this.#pipeline.setTarget(target);
  }

  // ————————————————————————————————————————— session updates

  #update(patch: Partial<Session>, urgent = false): void {
    this.#session = { ...this.#session, ...patch, updatedAt: new Date(this.#now()).toISOString() };
    this.#persist(this.#session, urgent);
    this.#retarget();
  }

  #emit(): void {
    for (const listener of this.#listeners) listener();
  }

  // ————————————————————————————————————————— commands

  command(command: Command): CommandResult {
    const result = this.#command(command);
    this.#emit();
    return result;
  }

  #command(command: Command): CommandResult {
    const s = this.#session;
    switch (command.type) {
      case 'setProfile': {
        const problems = profileProblems(command.profile);
        if (problems.length > 0) return { ok: false, refus: problems.join(' ') };
        this.#update({ profile: command.profile, step: Math.max(s.step, 1), current: null }, true);
        this.#refreshCurves();
        this.#resetItem();
        return { ok: true };
      }
      case 'redoA4':
        this.#countedStrikes.clear();
        this.#update({ step: 1, a4: { strikesCents: [], measuredCents: null, targetHz: null } }, true);
        return { ok: true };
      case 'acceptDayPitch':
        if (s.a4.targetHz === null) return { ok: false, refus: 'Écoute d’abord le la 3 (étape 1).' };
        this.#probeValues = new Map();
        this.#update({ step: 3 }, true);
        return { ok: true };
      case 'pegSlipping':
        this.#machine = reduceString(this.#machine, { type: 'pegSlipping' }, this.#context(this.currentItem() ?? { key: A4_KEY, string: 'milieu', mode: 'single' }));
        return { ok: true };
      case 'restartString':
        this.#resetItem();
        return { ok: true };
      case 'confirmKey': {
        const key = this.lockedKey();
        if (!s.keysConfirmed.includes(key)) this.#update({ keysConfirmed: [...s.keysConfirmed, key] });
        return { ok: true };
      }
      case 'skip':
        return this.#skip();
      case 'select':
        return this.#select(command.key, command.string);
      case 'setSource':
        this.#update({ source: command.source, testSecondString: command.secondString ?? s.testSecondString });
        this.#latest = null;
        this.#beats = [];
        return { ok: true };
      case 'setOvertension':
        this.#update({ overtension: { percent: command.percent, capCents: command.capCents } });
        return { ok: true };
      case 'micStatus':
        this.#micWarnings = command.warnings;
        return { ok: true };
    }
  }

  #skip(): CommandResult {
    const s = this.#session;
    if (s.step === 3) {
      // Skipping the remaining probes: the measured points (if any) or the default model.
      this.#finishProbes();
      return { ok: true };
    }
    const item = this.currentItem();
    if (item === null) return { ok: false, refus: 'Rien à passer ici.' };
    const next = this.#nextItemAfter(item);
    if (next === null) return { ok: false, refus: 'C’est la dernière corde du passage.' };
    this.#update({ current: next });
    this.#resetItem();
    return { ok: true };
  }

  #select(key: number, string?: Settings['corde']): CommandResult {
    const s = this.#session;
    if (s.step !== 4) return { ok: false, refus: 'Le choix de la note se fait à l’étape 4.' };
    if (key > s.profile.keyCount) return { ok: false, refus: `Ce piano n’a que ${s.profile.keyCount} touches.` };
    const items = passItems(s.profile, s.pass).filter((i) => i.key === key && (string === undefined || i.string === string));
    if (items.length === 0) {
      return { ok: false, refus: `${noteName(key).label} n’a pas de ${string ?? 'corde'} à accorder dans ce passage.` };
    }
    const done = new Set(s.done);
    const item = items.find((i) => !done.has(itemId(s.pass, i))) ?? (items[0] as WorkItem);
    this.#update({ current: item });
    this.#resetItem();
    return { ok: true };
  }

  /** The `regler` tool: validated against the bounds, or refused with a reason. */
  regler(settings: Settings): SettingsResult {
    const refusal = this.#regler(settings);
    this.#emit();
    return refusal === null ? { ok: true, etat: this.reading() } : { ok: false, refus: refusal };
  }

  #regler(settings: Settings): string | null {
    const s = this.#session;
    if (settings.a4_hz !== undefined) {
      if (s.a4.measuredCents === null) return 'Écoute d’abord le la 3 (étape 1) : la hauteur du jour en dépend.';
      if (settings.a4_hz > maxTargetHz(s.a4.measuredCents)) {
        const raise = centsBetween(settings.a4_hz, 440) - s.a4.measuredCents;
        return `Cible refusée : elle ferait remonter le la 3 de ${raise.toFixed(1).replace('.', ',')} c, au-delà de 30 c.`;
      }
      this.#update({ a4: { ...s.a4, targetHz: settings.a4_hz } }, true);
    }
    if (settings.etape !== undefined) {
      if (settings.etape >= 3 && this.#session.a4.targetHz === null) return 'Choisis d’abord la hauteur du jour (étape 2).';
      this.#update({ step: settings.etape, current: null }, true);
      this.#resetItem();
    }
    if (settings.passage !== undefined) {
      if (this.#session.a4.targetHz === null) return 'Choisis d’abord la hauteur du jour (étape 2).';
      this.#update({ step: 4, pass: settings.passage, current: null }, true);
      this.#resetItem();
    }
    if (settings.note !== undefined || settings.corde !== undefined) {
      const key = settings.note === undefined ? this.lockedKey() : typeof settings.note === 'number' ? settings.note : parseNote(settings.note);
      if (key === null) return `Note inconnue : « ${String(settings.note)} ».`;
      const result = this.#select(key, settings.corde);
      if (!result.ok) return result.refus;
    }
    return null;
  }

  photoTaken(meta: PhotoMeta): void {
    this.#photo = meta;
    this.#emit();
  }

  currentLabel(): string {
    const item = this.currentItem();
    return item ? itemLabel(this.#session.profile, item) : noteName(this.lockedKey()).label;
  }

  // ————————————————————————————————————————— views

  #instructionAndAlerts(): { instruction: RenderedInstruction; alerts: StringAlert[] } {
    const s = this.#session;
    const now = this.#now();
    const alerts: StringAlert[] = [];
    if (s.source === 'test') alerts.push({ ...render('SIGNAL_TEST'), niveau: 'info' });
    if (now - this.#lastFrameWall > NO_AUDIO_MS) alerts.push({ ...render('PAS_DE_SIGNAL'), niveau: 'alerte' });
    if (now - this.#lastClipWall < CLIP_HOLD_MS) alerts.push({ ...render('SATURATION'), niveau: 'alerte' });
    if (this.#micWarnings.length > 0 && s.source === 'micro') alerts.push({ ...render('MICRO_FILTRE'), niveau: 'alerte' });

    const unstable = this.#unstableAtWall !== null || (this.#latest !== null && this.#latest.confidence < MIN_CONFIDENCE);
    const withAlerts = (instruction: RenderedInstruction, extra: StringAlert[] = []) => ({ instruction, alerts: [...extra, ...alerts] });

    switch (s.step) {
      case 0:
        return withAlerts(render('PROFIL_DU_PIANO'));
      case 1:
        return withAlerts(render('JOUE_LA_3', { remaining: A4_STRIKES - s.a4.strikesCents.length }));
      case 2: {
        const hz = this.a4TargetHz();
        return withAlerts(render('HAUTEUR_DU_JOUR', { hz, cents: centsBetween(hz, 440) }));
      }
      case 3: {
        const key = this.#currentProbe() ?? A4_KEY;
        return withAlerts(render('MESURE_INHARMONICITE', { note: noteName(key).label }));
      }
    }

    const item = this.currentItem();
    if (item === null) return withAlerts(render('NOTE_TERMINEE'));
    const muteHint: StringAlert[] =
      stringCount(s.profile, item.key) > 1 && item.mode !== 'together' ? [{ ...render('ISOLE_CORDE', { corde: item.string }), niveau: 'info' }] : [];

    if (item.mode === 'together') {
      if (this.#beats.length === 0) return withAlerts(render('ECOUTE_ENSEMBLE', { corde: item.string }));
      return withAlerts(unisonInstruction(this.#beats, itemLabel(s.profile, item)));
    }

    const described = describeString(this.#machine, this.#context(item));
    const stopped = described.alerts.some((a) => a.niveau === 'arret');
    if (!stopped && this.#machine.lastOffsetCents === null) {
      if (this.#passJustDone && now - this.#passJustDone.wallMs < VALIDATED_HOLD_MS) {
        const next = this.#passJustDone.next === 'finition' ? 'la finition' : 'les unissons';
        return withAlerts(render('PASSAGE_TERMINE', { next }), [...described.alerts, ...muteHint]);
      }
      if (this.#lastValidated && now - this.#lastValidated.wallMs < VALIDATED_HOLD_MS && this.#lastValidated.label) {
        return withAlerts(render('CORDE_VALIDEE', { next: this.#lastValidated.label }), [...described.alerts, ...muteHint]);
      }
    }
    if (!stopped && unstable && this.#machine.phase === 'approach' && this.#machine.lastOffsetCents !== null) {
      return withAlerts(render('MESURE_INSTABLE'), [...described.alerts, ...muteHint]);
    }
    return withAlerts(described.instruction, [...described.alerts, ...muteHint]);
  }

  reading(): Reading {
    const s = this.#session;
    const now = this.#now();
    const key = this.lockedKey();
    const item = this.currentItem();
    const names = noteName(key);
    const target = this.#pipeline.target;
    const { instruction, alerts } = this.#instructionAndAlerts();
    const latest = this.#latest;
    const beat = this.#beats[this.#beats.length - 1];
    const round = (value: number, digits: number) => Number(value.toFixed(digits));

    return {
      source: s.source,
      etape: s.step,
      passage: s.step === 4 ? s.pass : null,
      note: {
        fr: names.fr,
        intl: names.intl,
        touche: key,
        cordes: stringCount(s.profile, key),
        corde: item?.mode === 'together' ? 'ensemble' : (item?.string ?? referenceString(s.profile, key)),
      },
      cible: {
        a4_hz: round(s.step < 3 ? 440 : this.a4TargetHz(), 2),
        // The pitch heard: the target of the first partial.
        note_hz: round(partialHz(target.expectedF0Hz, target.bPrior, 1), 2),
        partiel_ref: target.referencePartial,
      },
      mesure:
        latest === null
          ? null
          : {
              hz: round(latest.referenceHz, 2),
              ecart_cents: round(latest.offsetCents, 2),
              confiance: round(latest.confidence, 2),
              battements_s: beat && now - beat.atMs < 3000 ? round(beat.beatsPerSec, 2) : null,
              age_ms: Math.max(0, Math.round(now - latest.wallMs)),
            },
      consigne: instruction,
      alertes: alerts.map(({ id, niveau, texte }) => ({ id, niveau, texte })),
    };
  }

  #progress(): UiState['progress'] {
    const s = this.#session;
    const done = new Set(s.done);
    const items = passItems(s.profile, s.pass);
    const keys: KeyProgress[] = [];
    for (let key = 1; key <= s.profile.keyCount; key++) {
      const own = items.filter((i) => i.key === key);
      const finished = own.filter((i) => done.has(itemId(s.pass, i))).length;
      if (own.length > 0 && finished === own.length) keys.push('done');
      else keys.push(finished > 0 ? 'partial' : 'todo');
    }
    return { keys, doneItems: items.filter((i) => done.has(itemId(s.pass, i))).length, totalItems: items.length };
  }

  #projection(): UiState['projection'] {
    const s = this.#session;
    const done = new Set(s.done);
    const remainingItems = PASSES.slice(PASSES.indexOf(s.pass)).reduce(
      (sum, pass) => sum + passItems(s.profile, pass).filter((i) => !done.has(itemId(pass, i))).length,
      0,
    );
    const recent = s.validations.slice(-11);
    if (recent.length < 4) return { finishAt: null, remainingItems };
    const gaps = recent.slice(1).map((t, i) => t - (recent[i] as number));
    const finishAt = new Date(this.#now() + remainingItems * median(gaps)).toISOString();
    return { finishAt, remainingItems };
  }

  uiState(): UiState {
    const s = this.#session;
    const item = this.currentItem();
    const level = this.#level;
    const proposal = s.a4.measuredCents === null ? null : chooseDayPitch(s.a4.measuredCents);
    return {
      reading: this.reading(),
      mode: item?.mode ?? null,
      item,
      tolerance: item ? (item.mode === 'single' ? toleranceCents(s.pass, item.key) : 1) : null,
      aimCents: item && item.mode !== 'together' ? this.#context(item).aimCents : 0,
      level: level ? { rmsDb: level.rmsDb, peak: level.peak, clipped: level.clipped } : null,
      a4: {
        strikesCents: s.a4.strikesCents,
        measuredCents: s.a4.measuredCents,
        proposal: proposal ? { hz: proposal.targetHz, cents: proposal.targetCents, rule: proposal.rule } : null,
        targetHz: s.a4.targetHz,
      },
      probes: { keys: this.probeKeys(), done: s.probes.points.map((p) => p.key) },
      curves: { b: this.#bModel.source, stretch: this.#stretch.source },
      profile: s.profile,
      progress: this.#progress(),
      projection: this.#projection(),
      overtension: s.overtension,
      photo: this.#photo,
      micWarnings: this.#micWarnings,
      testSecondString: s.testSecondString,
    };
  }

}
