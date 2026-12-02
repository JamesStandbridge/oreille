<script lang="ts">
  import { noteName } from '@oreille/core/browser';
  import type { KeyProgress } from '@oreille/core';

  type Props = {
    keyCount: number;
    progress: readonly KeyProgress[];
    current: number;
    selectable: boolean;
    onselect: (key: number) => void;
  };
  let { keyCount, progress, current, selectable, onselect }: Props = $props();

  const BLACK = new Set([1, 4, 6, 9, 11]); // pitch classes from A: A♯, C♯, D♯, F♯, G♯
  const WHITE_W = 14;
  const WHITE_H = 72;
  const BLACK_W = 9;
  const BLACK_H = 44;

  const layout = $derived.by(() => {
    const whites: { key: number; x: number }[] = [];
    const blacks: { key: number; x: number }[] = [];
    let x = 0;
    for (let key = 1; key <= keyCount; key++) {
      if (BLACK.has((key - 1) % 12)) blacks.push({ key, x: x - BLACK_W / 2 });
      else {
        whites.push({ key, x });
        x += WHITE_W;
      }
    }
    return { whites, blacks, width: x };
  });

  const state = (key: number): KeyProgress => progress[key - 1] ?? 'todo';
</script>

<svg class="keyboard" viewBox="0 0 {layout.width} {WHITE_H + 2}" role="group" aria-label="Avancement sur le clavier">
  {#each layout.whites as { key, x } (key)}
    <rect
      class="white {state(key)}"
      class:current={key === current}
      class:selectable
      {x}
      y="1"
      width={WHITE_W - 1}
      height={WHITE_H}
      rx="2"
      role="button"
      tabindex="-1"
      aria-label={noteName(key).label}
      onclick={() => selectable && onselect(key)}
      onkeydown={() => {}}
    ><title>{noteName(key).label}</title></rect>
  {/each}
  {#each layout.blacks as { key, x } (key)}
    <rect
      class="black {state(key)}"
      class:current={key === current}
      class:selectable
      {x}
      y="1"
      width={BLACK_W}
      height={BLACK_H}
      rx="1.5"
      role="button"
      tabindex="-1"
      aria-label={noteName(key).label}
      onclick={() => selectable && onselect(key)}
      onkeydown={() => {}}
    ><title>{noteName(key).label}</title></rect>
  {/each}
</svg>

<style>
  .keyboard {
    width: 100%;
    height: auto;
    display: block;
  }
  /* A piano keeps its colours in dark mode: ivory and ebony, tinted by progress. */
  rect {
    stroke: #b9b0a2;
    stroke-width: 1;
  }
  .white {
    fill: #f8f5ef;
  }
  .black {
    fill: #1d1b18;
    stroke: #1d1b18;
  }
  .white.partial {
    fill: #f0d6b8;
  }
  .white.done {
    fill: #cfe8d8;
  }
  .black.partial {
    fill: #7a4a1e;
  }
  .black.done {
    fill: #2f5c40;
  }
  .current {
    stroke: var(--accent);
    stroke-width: 3;
  }
  .white.current {
    fill: #d9822b;
  }
  .black.current {
    fill: #b0601a;
  }
  .selectable {
    cursor: pointer;
  }
</style>
