<script lang="ts">
  import { onMount } from 'svelte';
  import { formatHz, formatSignedCents, noteName, stringsOf } from '@oreille/core/browser';
  import type { StringRole } from '@oreille/core';
  import { announceSampleRate, command, connect, live, sendFrame } from './lib/server.svelte.ts';
  import { startMicrophone, type Microphone } from './lib/microphone.ts';
  import { startCamera, takePhoto } from './lib/camera.ts';
  import Gauge from './components/Gauge.svelte';
  import Keyboard from './components/Keyboard.svelte';
  import Strings from './components/Strings.svelte';
  import Meter from './components/Meter.svelte';
  import Stepper from './components/Stepper.svelte';
  import ProfileForm from './components/ProfileForm.svelte';
  import Help from './components/Help.svelte';

  const MIN_CONFIDENCE = 0.6;

  /** French typography: a no-break space before « : ; ! ? » and inside guillemets. */
  function typeset(text: string): string {
    return text.replace(/ ([:;!?»])/g, '\u00a0$1').replace(/« /g, '«\u00a0');
  }
  const STALE_MS = 2000;

  let microphone = $state<Microphone | null>(null);
  let micError = $state<string | null>(null);
  let cameraOn = $state(false);
  let stopCamera: (() => void) | null = null;
  let video = $state<HTMLVideoElement | null>(null);
  let photoVersion = $state(0);
  let photoError = $state<string | null>(null);
  let showHelp = $state(false);
  let showSettings = $state(false);
  let notice = $state<string | null>(null);

  onMount(() => {
    connect();
    return () => {
      microphone?.stop();
      stopCamera?.();
    };
  });

  const ui = $derived(live.state);
  const reading = $derived(ui?.reading ?? null);
  const step = $derived(reading?.etape ?? 0);
  const isTest = $derived(reading?.source === 'test');
  const mesure = $derived(reading?.mesure ?? null);
  const unstable = $derived(mesure !== null && mesure.confiance < MIN_CONFIDENCE);
  const stale = $derived(mesure !== null && mesure.age_ms > STALE_MS);
  const stops = $derived(reading?.alertes.filter((a) => a.niveau === 'arret') ?? []);
  const otherAlerts = $derived(
    reading?.alertes.filter(
      (a) =>
        a.niveau !== 'arret' &&
        a.id !== 'SIGNAL_TEST' &&
        // Before the microphone is on, the start card already says so.
        !(a.id === 'PAS_DE_SIGNAL' && microphone === null && !isTest),
    ) ?? [],
  );
  const instructionKind = $derived.by(() => {
    const id = reading?.consigne.id ?? '';
    if (id.startsWith('ARRETE')) return 'stop';
    if (id === 'RELACHE_CHEVILLE' || id === 'CORDE_VALIDEE' || id === 'UNISSON_JUSTE' || id === 'FRAPPE_FORT') return 'ok';
    if (id === 'VERIFIE_TOUCHE' || id === 'MESURE_INSTABLE') return 'warn';
    return 'plain';
  });
  const keyStrings = $derived<StringRole[]>(ui && reading ? stringsOf(ui.profile, reading.note.touche) : []);
  const sounding = $derived.by<StringRole[]>(() => {
    if (!ui || keyStrings.length === 0) return [];
    const item = ui.item;
    if (item === null) return [keyStrings[0] as StringRole];
    return item.mode === 'together' ? [keyStrings[0] as StringRole, item.string] : [item.string];
  });
  const stringLabel = $derived.by(() => {
    if (!reading || keyStrings.length < 2) return null;
    const labels: Record<string, string> = {
      milieu: 'corde du milieu',
      laterale_grave: 'latérale grave',
      laterale_aigue: 'latérale aiguë',
      ensemble: 'les deux cordes ensemble',
    };
    return labels[reading.note.corde];
  });
  const finishAt = $derived(
    ui?.projection.finishAt ? new Date(ui.projection.finishAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : null,
  );
  const isChrome = typeof navigator !== 'undefined' && /Chrome\//.test(navigator.userAgent) && !/Edg\//.test(navigator.userAgent);

  async function toggleMicrophone(): Promise<void> {
    if (microphone) {
      microphone.stop();
      microphone = null;
      return;
    }
    micError = null;
    try {
      const mic = await startMicrophone(sendFrame);
      microphone = mic;
      announceSampleRate(mic.sampleRate);
      await command({ type: 'micStatus', warnings: [...mic.warnings] });
      if (isTest) await command({ type: 'setSource', source: 'micro' });
    } catch (error) {
      micError = error instanceof Error && error.name === 'NotAllowedError' ? 'Accès au micro refusé : autorise-le dans le navigateur.' : `Micro indisponible : ${String(error)}`;
    }
  }

  async function setSource(source: 'micro' | 'test', secondString?: boolean): Promise<void> {
    await command({ type: 'setSource', source, secondString });
  }

  async function toggleCamera(): Promise<void> {
    if (cameraOn) {
      stopCamera?.();
      stopCamera = null;
      cameraOn = false;
      return;
    }
    cameraOn = true;
    await Promise.resolve();
    try {
      if (video) stopCamera = await startCamera(video);
    } catch {
      cameraOn = false;
      photoError = 'Caméra indisponible (l’app marche sans).';
    }
  }

  async function photo(): Promise<void> {
    if (!video || !cameraOn) {
      photoError = 'Allume la caméra pour prendre une photo.';
      return;
    }
    photoError = null;
    try {
      await takePhoto(video);
      photoVersion++;
    } catch (error) {
      photoError = String(error);
    }
  }

  async function act(cmd: Parameters<typeof command>[0]): Promise<void> {
    const result = await command(cmd);
    notice = result.ok ? null : result.refus;
  }

  function onKey(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    if (target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    switch (event.key) {
      case 'v':
      case 'V':
        void act({ type: 'pegSlipping' });
        break;
      case 'k':
      case 'K':
        void act({ type: 'confirmKey' });
        break;
      case 'r':
      case 'R':
        void act({ type: 'restartString' });
        break;
      case 'n':
      case 'N':
        void act({ type: 'skip' });
        break;
      case 'p':
      case 'P':
        void photo();
        break;
      case 'm':
      case 'M':
        void setSource(isTest ? 'micro' : 'test');
        break;
      case '?':
      case '/':
        showHelp = !showHelp;
        break;
      case 'Escape':
        showHelp = false;
        showSettings = false;
        break;
      default:
        return;
    }
    event.preventDefault();
  }
</script>

<svelte:window onkeydown={onKey} />

{#if isTest}
  <div class="test-banner" role="status">Signal de test — ce n’est pas ton piano</div>
{/if}
{#if !live.connected}
  <div class="offline-banner" role="alert">Serveur Oreille injoignable : lance <code>npm start</code>. Nouvelle tentative…</div>
{/if}

<header class="top">
  <div class="brand">
    <span class="logo">Oreille</span>
  </div>
  <Stepper {step} pass={reading?.passage ?? null} />
  <div class="tools">
    <div class="source" role="group" aria-label="Source du son">
      <button class:active={!isTest} onclick={() => setSource('micro')}>Micro</button>
      <button class:active={isTest} onclick={() => setSource('test', ui?.testSecondString)}>Signal de test</button>
    </div>
    <div class="mic" class:on={microphone !== null}>
      <button class="mic-toggle" onclick={toggleMicrophone} title="Micro">
        {microphone ? 'Micro actif' : 'Activer le micro'}
      </button>
      <Meter rmsDb={ui?.level?.rmsDb ?? null} clipped={ui?.level?.clipped ?? false} />
    </div>
    {#if finishAt}
      <div class="finish num" title="Projection à partir de ton rythme réel">Fin vers {finishAt}</div>
    {/if}
    <button class="icon" onclick={() => (showSettings = !showSettings)} aria-label="Réglages">Réglages</button>
    <button class="icon" onclick={() => (showHelp = true)} aria-label="Aide"><kbd>?</kbd></button>
  </div>
</header>

{#if showSettings && ui}
  <section class="settings panel" aria-label="Réglages">
    <div>
      <span class="label">Sur-tension (remontée)</span>
      <label>
        Part de la correction
        <input
          type="range"
          min="0"
          max="50"
          step="5"
          value={ui.overtension.percent}
          onchange={(e) => act({ type: 'setOvertension', percent: Number(e.currentTarget.value), capCents: ui.overtension.capCents })}
        />
        <span class="num">{ui.overtension.percent} %</span>
      </label>
      <label>
        Plafond
        <input
          type="range"
          min="0"
          max="15"
          step="1"
          value={ui.overtension.capCents}
          onchange={(e) => act({ type: 'setOvertension', percent: ui.overtension.percent, capCents: Number(e.currentTarget.value) })}
        />
        <span class="num">{ui.overtension.capCents} c</span>
      </label>
    </div>
    <div>
      <span class="label">Signal de test</span>
      <label>
        <input type="checkbox" checked={ui.testSecondString} onchange={(e) => setSource('test', e.currentTarget.checked)} />
        2e corde légèrement désaccordée (battements)
      </label>
    </div>
    <div>
      <span class="label">Micro</span>
      <p class="hint">macOS : Centre de contrôle → Mode micro → « Standard » ou « Large spectre », jamais « Isolation de la voix ».</p>
    </div>
  </section>
{/if}

<main class="layout">
  <section class="stage panel">
    {#if reading}
      {#if step > 0}
      <div class="note">
        <div class="note-fr">{reading.note.fr}</div>
        <div class="note-meta">
          <span class="note-intl">{reading.note.intl}</span>
          {#if stringLabel}<span class="note-string">{stringLabel}</span>{/if}
          {#if step >= 1}
            <span class="target num">cible {formatHz(reading.cible.note_hz)}{reading.cible.partiel_ref > 1 ? ` · lu sur le partiel ${reading.cible.partiel_ref}` : ''}</span>
          {/if}
        </div>
      </div>
      {/if}

      {#if step >= 1}
        <Gauge
          offsetCents={mesure?.ecart_cents ?? null}
          aimCents={ui?.aimCents ?? 0}
          tolerance={ui?.tolerance ?? null}
          {unstable}
          {stale}
        />
        {#if ui?.mode === 'together' && mesure?.battements_s != null}
          <div class="beats num">{mesure.battements_s.toFixed(1).replace('.', ',')} battements / s</div>
        {/if}
      {/if}

      <p class="instruction {instructionKind}" aria-live="assertive">{typeset(reading.consigne.texte)}</p>

      {#each stops as alert (alert.id)}
        {#if alert.id !== reading.consigne.id}<p class="alert stop">{typeset(alert.texte)}</p>{/if}
      {/each}
      {#each otherAlerts as alert (alert.id)}
        <p class="alert {alert.niveau}">{typeset(alert.texte)}</p>
      {/each}
      {#if notice}<p class="alert alerte">{notice}</p>{/if}

      {#if !microphone && !isTest}
        <div class="start panel-inset">
          <button class="primary big" onclick={toggleMicrophone}>Activer le micro</button>
          <p>Le son reste sur ce Mac et n’est jamais enregistré.</p>
          <p class="hint">
            macOS : Centre de contrôle → Mode micro → « Standard » ou « Large spectre ». Jamais « Isolation de la voix ».
            {#if !isChrome}<br />Chrome est recommandé.{/if}
          </p>
          {#if micError}<p class="alert alerte">{micError}</p>{/if}
          <button onclick={() => setSource('test')}>Essayer avec le signal de test</button>
        </div>
      {/if}
      {#if microphone && microphone.warnings.length > 0}
        <p class="alert alerte">Le navigateur garde : {microphone.warnings.join(', ')}. Préfère Chrome.</p>
      {/if}

      {#if ui}
        {#if step === 0}
          <ProfileForm profile={ui.profile} onsubmit={act} />
        {:else if step === 1}
          <div class="strikes" aria-label="Frappes du la 3">
            {#each [0, 1, 2] as i (i)}
              {@const value = ui.a4.strikesCents[i]}
              <span class="strike num" class:filled={value !== undefined}>{value === undefined ? '·' : formatSignedCents(value)}</span>
            {/each}
          </div>
        {:else if step === 2 && ui.a4.proposal && ui.a4.measuredCents !== null}
          <div class="proposal">
            <p>
              Ton la 3 est à <strong class="num">{formatSignedCents(ui.a4.measuredCents)}</strong> de 440 Hz.
              {#if ui.a4.proposal.rule === 'standard'}On vise 440 Hz.
              {:else if ui.a4.proposal.rule === 'halfway'}On ne remonte que la moitié aujourd’hui.
              {:else if ui.a4.proposal.rule === 'partialRaise'}On ne remonte que d’environ 30 c aujourd’hui, pour ménager les cordes.
              {:else}Il est trop haut : on redescend à 440 Hz.{/if}
            </p>
            <div class="actions">
              <button class="primary" onclick={() => act({ type: 'acceptDayPitch' })}>Accepter {formatHz(ui.a4.targetHz ?? 440)}</button>
              <button onclick={() => act({ type: 'redoA4' })}>Réécouter le la 3</button>
            </div>
          </div>
        {:else if step === 3}
          <div class="probes">
            {#each ui.probes.keys as key (key)}
              <span class="chip" class:done={ui.probes.done.includes(key)} class:current={key === reading.note.touche}>{noteName(key).label}</span>
            {/each}
            <button onclick={() => act({ type: 'skip' })}>Passer (courbe moyenne)</button>
          </div>
          <p class="hint">Les autres cordes de la note doivent être étouffées : une seule corde sonne. B {ui.curves.b === 'measured' ? 'mesuré' : 'par défaut'}.</p>
        {/if}
      {/if}
    {:else}
      <p class="instruction plain">Connexion au serveur…</p>
    {/if}
  </section>

  <aside class="side">
    {#if keyStrings.length > 0 && step > 0}
      <section class="panel card">
        <span class="label">Cordes</span>
        <Strings strings={keyStrings} {sounding} />
      </section>
    {/if}

    {#if step === 4}
      <section class="panel card actions-card">
        <span class="label">Actions</span>
        <button class="danger" onclick={() => act({ type: 'pegSlipping' })}>La cheville tourne dans le vide <kbd>V</kbd></button>
        <button onclick={() => act({ type: 'confirmKey' })}>C’est la bonne touche <kbd>K</kbd></button>
        <button onclick={() => act({ type: 'restartString' })}>Recommencer la corde <kbd>R</kbd></button>
        <button onclick={() => act({ type: 'skip' })}>Corde suivante <kbd>N</kbd></button>
      </section>
    {/if}

    <section class="panel card camera">
      <span class="label">Caméra (optionnelle)</span>
      <!-- svelte-ignore a11y_media_has_caption -->
      <video bind:this={video} class:hidden={!cameraOn} muted playsinline></video>
      {#if ui?.photo}
        <img src="/api/photo?v={photoVersion}" alt="Dernière photo, {ui.photo.note ?? ''}" />
        <span class="hint num">Photo de {new Date(ui.photo.pris_a).toLocaleTimeString('fr-FR')} · {ui.photo.note ?? ''}</span>
      {/if}
      <div class="row">
        <button onclick={toggleCamera}>{cameraOn ? 'Éteindre' : 'Allumer'}</button>
        <button onclick={photo} disabled={!cameraOn}>Photo <kbd>P</kbd></button>
      </div>
      {#if photoError}<span class="hint">{photoError}</span>{/if}
    </section>

    {#if ui && step === 4}
      <section class="panel card">
        <span class="label">Avancement</span>
        <p class="progress num">{ui.progress.doneItems} / {ui.progress.totalItems} dans ce passage</p>
        <p class="hint num">{ui.projection.remainingItems} cordes restantes en tout{finishAt ? ` · fin vers ${finishAt}` : ''}</p>
        <p class="hint">Courbe d’étirement {ui.curves.stretch === 'measured' ? 'calculée' : 'moyenne'}</p>
      </section>
    {/if}
  </aside>

  {#if ui && reading}
    <footer class="panel keys">
      <Keyboard
        keyCount={ui.profile.keyCount}
        progress={ui.progress.keys}
        current={reading.note.touche}
        selectable={step === 4}
        onselect={(key) => act({ type: 'select', key })}
      />
    </footer>
  {/if}
</main>

{#if showHelp}<Help onclose={() => (showHelp = false)} />{/if}

<style>
  .test-banner {
    position: sticky;
    top: 0;
    z-index: 5;
    background: repeating-linear-gradient(135deg, var(--test) 0 14px, color-mix(in srgb, var(--test) 85%, black) 14px 28px);
    color: white;
    text-align: center;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    padding: 0.45rem;
    font-size: 0.9rem;
  }
  .offline-banner {
    background: var(--warn-soft);
    color: var(--warn);
    text-align: center;
    padding: 0.5rem;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 1.2rem;
    padding: 0.9rem 1.4rem;
    flex-wrap: wrap;
  }
  .logo {
    font-family: var(--serif);
    font-size: 1.5rem;
    letter-spacing: 0.01em;
  }
  .tools {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 0.8rem;
    flex-wrap: wrap;
  }
  .source {
    display: inline-flex;
    border: 1px solid var(--line);
    border-radius: 10px;
    overflow: hidden;
  }
  .source button {
    border: 0;
    border-radius: 0;
    background: transparent;
    padding: 0.45rem 0.8rem;
    color: var(--muted);
  }
  .source button.active {
    background: var(--ink);
    color: var(--paper);
  }
  .mic {
    display: flex;
    align-items: center;
    gap: 0.6rem;
  }
  .mic.on .mic-toggle {
    border-color: var(--ok);
    color: var(--ok);
  }
  .finish {
    color: var(--muted);
    font-size: 0.9rem;
  }
  .icon {
    padding: 0.45rem 0.7rem;
  }
  .settings {
    margin: 0 1.4rem 1rem;
    padding: 1rem 1.2rem;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
    gap: 1rem 2rem;
  }
  .settings label {
    display: flex;
    gap: 0.6rem;
    align-items: center;
    margin-top: 0.4rem;
  }
  .layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 300px;
    gap: 1rem;
    padding: 0 1.4rem 1.4rem;
  }
  .stage {
    padding: 1.6rem 2rem 2rem;
    display: grid;
    justify-items: center;
    align-content: start;
    gap: 0.6rem;
    text-align: center;
    min-height: 34rem;
  }
  .note {
    display: grid;
    justify-items: center;
  }
  .note-fr {
    font-family: var(--serif);
    font-size: clamp(3.5rem, 7vw, 6rem);
    line-height: 1;
    letter-spacing: -0.01em;
  }
  .note-meta {
    display: flex;
    gap: 0.9rem;
    align-items: baseline;
    color: var(--muted);
    flex-wrap: wrap;
    justify-content: center;
    margin-top: 0.4rem;
  }
  .note-intl {
    font-size: 1.6rem;
    color: var(--ink);
    font-weight: 600;
  }
  .note-string {
    font-size: 1.1rem;
    color: var(--accent);
    font-weight: 600;
  }
  .target {
    font-size: 0.95rem;
  }
  .beats {
    font-size: 1.4rem;
    color: var(--accent);
  }
  .instruction {
    margin: 0.4rem 0 0;
    font-size: clamp(1.8rem, 3.6vw, 3rem);
    line-height: 1.15;
    font-weight: 600;
    max-width: 22ch;
    text-wrap: balance;
  }
  .instruction.ok {
    color: var(--ok);
  }
  .instruction.warn {
    color: var(--warn);
  }
  .instruction.stop {
    color: var(--stop);
    background: var(--stop-soft);
    padding: 0.6rem 1.2rem;
    border-radius: 12px;
  }
  .alert {
    margin: 0;
    padding: 0.5rem 0.9rem;
    border-radius: 10px;
    font-size: 1rem;
  }
  .alert.stop,
  .alert.arret {
    background: var(--stop-soft);
    color: var(--stop);
    font-weight: 600;
  }
  .alert.alerte {
    background: var(--warn-soft);
    color: var(--warn);
  }
  .alert.info {
    background: var(--paper);
    color: var(--muted);
  }
  .start {
    display: grid;
    justify-items: center;
    gap: 0.5rem;
    margin-top: 1rem;
    padding: 1.2rem;
    border: 1px dashed var(--line);
    border-radius: var(--radius);
  }
  .start p {
    margin: 0;
  }
  .big {
    font-size: 1.2rem;
    padding: 0.8rem 1.6rem;
  }
  .hint {
    color: var(--muted);
    font-size: 0.88rem;
    margin: 0;
  }
  .strikes {
    display: flex;
    gap: 0.8rem;
    margin-top: 0.6rem;
  }
  .strike {
    min-width: 6.5rem;
    padding: 0.6rem 0.8rem;
    border: 1px dashed var(--line);
    border-radius: 10px;
    color: var(--faint);
  }
  .strike.filled {
    border-style: solid;
    color: var(--ink);
  }
  .proposal {
    display: grid;
    gap: 0.8rem;
    justify-items: center;
    font-size: 1.15rem;
  }
  .proposal p {
    margin: 0;
  }
  .actions,
  .row {
    display: flex;
    gap: 0.6rem;
    flex-wrap: wrap;
    justify-content: center;
  }
  .probes {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    justify-content: center;
    align-items: center;
  }
  .chip {
    padding: 0.35rem 0.75rem;
    border-radius: 999px;
    border: 1px solid var(--line);
    color: var(--muted);
  }
  .chip.done {
    background: var(--ok-soft);
    color: var(--ok);
    border-color: var(--ok);
  }
  .chip.current {
    border-color: var(--accent);
    color: var(--ink);
    font-weight: 600;
  }
  .side {
    display: grid;
    gap: 1rem;
    align-content: start;
  }
  .card {
    padding: 1rem 1.1rem;
    display: grid;
    gap: 0.6rem;
  }
  .actions-card button {
    display: flex;
    justify-content: space-between;
    align-items: center;
    text-align: left;
  }
  .camera video,
  .camera img {
    width: 100%;
    border-radius: 10px;
    background: var(--line);
    aspect-ratio: 4 / 3;
    object-fit: cover;
  }
  .hidden {
    display: none;
  }
  .progress {
    margin: 0;
    font-size: 1.1rem;
  }
  .keys {
    grid-column: 1 / -1;
    padding: 0.8rem 1rem;
  }
  @media (max-width: 900px) {
    .layout {
      grid-template-columns: 1fr;
    }
  }
</style>
