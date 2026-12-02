<script lang="ts">
  import { Tween } from 'svelte/motion';
  import { cubicOut } from 'svelte/easing';
  import { formatSignedCents } from '@oreille/core/browser';

  type Props = {
    /** Offset from the target in cents, or null without a usable reading. */
    offsetCents: number | null;
    aimCents: number;
    tolerance: number | null;
    unstable: boolean;
    stale: boolean;
  };
  let { offsetCents, aimCents, tolerance, unstable, stale }: Props = $props();

  const MAX_CENTS = 50;
  const SWEEP = 78; // degrees each side
  const CX = 200;
  const CY = 212;
  const R = 170;

  /** Square-root scale: room for the last cent near zero, still ±50 c at the ends. */
  function angle(cents: number): number {
    const clamped = Math.max(-MAX_CENTS, Math.min(MAX_CENTS, cents));
    return Math.sign(clamped) * Math.sqrt(Math.abs(clamped) / MAX_CENTS) * SWEEP;
  }

  function point(deg: number, radius: number): [number, number] {
    const rad = ((deg - 90) * Math.PI) / 180;
    return [CX + radius * Math.cos(rad), CY + radius * Math.sin(rad)];
  }

  function arc(from: number, to: number, radius: number): string {
    const [x1, y1] = point(from, radius);
    const [x2, y2] = point(to, radius);
    return `M ${x1} ${y1} A ${radius} ${radius} 0 0 1 ${x2} ${y2}`;
  }

  const TICKS = [-50, -20, -10, -5, -2, -1, 0, 1, 2, 5, 10, 20, 50];
  const LABELED = new Set([-50, -20, -10, -5, 0, 5, 10, 20, 50]);

  const visible = $derived(offsetCents !== null && !unstable);
  const error = $derived(offsetCents === null ? 0 : offsetCents - aimCents);
  const inside = $derived(visible && tolerance !== null && Math.abs(error) <= tolerance);
  const needle = new Tween(0, { duration: 260, easing: cubicOut });
  $effect(() => {
    needle.target = visible ? angle(offsetCents as number) : 0;
  });
  const tip = $derived(point(needle.current, R - 18));
</script>

<figure class="gauge" class:inside class:stale aria-label="Écart en cents">
  <svg viewBox="0 0 400 236" role="img">
    <path class="track" d={arc(-SWEEP, SWEEP, R)} />
    {#if tolerance !== null}
      <path class="band" d={arc(angle(aimCents - tolerance), angle(aimCents + tolerance), R)} />
    {/if}
    {#each TICKS as t (t)}
      {@const [x1, y1] = point(angle(t), R + 8)}
      {@const [x2, y2] = point(angle(t), R + (t === 0 ? 24 : LABELED.has(t) ? 18 : 14))}
      <line class="tick" class:zero={t === 0} {x1} {y1} {x2} {y2} />
      {#if LABELED.has(t)}
        {@const [lx, ly] = point(angle(t), R + 38)}
        <text class="tick-label" x={lx} y={ly}>{t > 0 ? `+${t}` : t === 0 ? '0' : `−${-t}`}</text>
      {/if}
    {/each}
    {#if visible}
      <line class="needle" x1={CX} y1={CY} x2={tip[0]} y2={tip[1]} />
      <circle class="hub" cx={CX} cy={CY} r="9" />
    {/if}
  </svg>
  <figcaption class="readout num">
    {#if offsetCents === null}
      <span class="quiet">—</span>
    {:else if unstable}
      <span class="unstable">Mesure instable</span>
    {:else}
      {formatSignedCents(offsetCents)}
    {/if}
  </figcaption>
</figure>

<style>
  .gauge {
    margin: 0;
    display: grid;
    justify-items: center;
  }
  svg {
    width: min(100%, 520px);
    height: auto;
    overflow: visible;
  }
  .track {
    fill: none;
    stroke: var(--line);
    stroke-width: 14;
    stroke-linecap: round;
  }
  .band {
    fill: none;
    stroke: var(--ok-soft);
    stroke-width: 28;
  }
  .inside .band {
    stroke: var(--ok);
    opacity: 0.35;
  }
  .tick {
    stroke: var(--faint);
    stroke-width: 2;
  }
  .tick.zero {
    stroke: var(--ink);
    stroke-width: 3;
  }
  .tick-label {
    fill: var(--muted);
    font-size: 14px;
    text-anchor: middle;
    dominant-baseline: middle;
    font-variant-numeric: tabular-nums;
  }
  .needle {
    stroke: var(--accent);
    stroke-width: 5;
    stroke-linecap: round;
  }
  .inside .needle {
    stroke: var(--ok);
  }
  .hub {
    fill: var(--ink);
  }
  .stale .needle,
  .stale .hub {
    opacity: 0.3;
  }
  .readout {
    margin-top: -0.4rem;
    font-size: 2.4rem;
    font-weight: 600;
    letter-spacing: -0.01em;
  }
  .inside .readout {
    color: var(--ok);
  }
  .quiet {
    color: var(--faint);
  }
  .unstable {
    font-size: 1.6rem;
    color: var(--warn);
  }
</style>
