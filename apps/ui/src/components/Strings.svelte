<script lang="ts">
  import type { StringRole } from '@oreille/core';

  type Props = {
    /** Strings of the key, reference first. */
    strings: readonly StringRole[];
    /** Strings that must sound now; the others are muted. */
    sounding: readonly StringRole[];
  };
  let { strings, sounding }: Props = $props();

  const LABEL: Record<StringRole, string> = { milieu: 'milieu', laterale_grave: 'lat. grave', laterale_aigue: 'lat. aiguë' };
  /** Left to right as seen from the keyboard: the bass side first. */
  const ORDER: StringRole[] = ['laterale_grave', 'milieu', 'laterale_aigue'];
  const shown = $derived(ORDER.filter((s) => strings.includes(s)));
</script>

<div class="strings">
  <svg viewBox="0 0 {shown.length * 64} 150" role="img" aria-label="Cordes de la note : en couleur celles qui sonnent">
    {#each shown as s, i (s)}
      {@const on = sounding.includes(s)}
      {@const x = 32 + i * 64}
      <line class="string" class:on x1={x} y1="8" x2={x} y2="112" />
      {#if !on}
        <rect class="mute" x={x - 12} y="48" width="24" height="22" rx="4"><title>étouffée</title></rect>
      {/if}
      <text class="name" class:on {x} y="138">{LABEL[s]}</text>
    {/each}
  </svg>
</div>

<style>
  .strings {
    display: grid;
    justify-items: center;
  }
  svg {
    width: 100%;
    max-width: 220px;
    height: auto;
  }
  .string {
    stroke: var(--faint);
    stroke-width: 3;
    stroke-dasharray: 4 6;
  }
  .string.on {
    stroke: var(--accent);
    stroke-width: 5;
    stroke-dasharray: none;
  }
  .mute {
    fill: var(--muted);
    opacity: 0.55;
  }
  .name {
    fill: var(--muted);
    font-size: 13px;
    text-anchor: middle;
  }
  .name.on {
    fill: var(--ink);
    font-weight: 600;
  }
</style>
