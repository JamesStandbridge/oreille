<script lang="ts">
  import type { Pass } from '@oreille/core';
  type Props = { step: number; pass: Pass | null };
  let { step, pass }: Props = $props();
  const STEPS = ['Profil', 'La 3', 'Hauteur', 'Inharmonicité', 'Accord'];
  const PASSES: { id: Pass; label: string }[] = [
    { id: 'remontee', label: 'Remontée' },
    { id: 'finition', label: 'Finition' },
    { id: 'unissons', label: 'Unissons' },
  ];
</script>

<nav class="stepper" aria-label="Étapes">
  <ol>
    {#each STEPS as label, i (label)}
      <li class:done={i < step} class:current={i === step}>
        <span class="dot num">{i}</span>
        <span class="name">{label}</span>
      </li>
    {/each}
  </ol>
  {#if step === 4 && pass}
    <ol class="passes" aria-label="Passages">
      {#each PASSES as p, i (p.id)}
        {@const index = PASSES.findIndex((x) => x.id === pass)}
        <li class:done={i < index} class:current={p.id === pass}>{p.label}</li>
      {/each}
    </ol>
  {/if}
</nav>

<style>
  .stepper {
    display: flex;
    align-items: center;
    gap: 1rem;
    flex-wrap: wrap;
  }
  ol {
    display: flex;
    gap: 0.25rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.3rem 0.6rem;
    border-radius: 999px;
    color: var(--faint);
    font-size: 0.9rem;
  }
  .dot {
    width: 1.4rem;
    height: 1.4rem;
    display: grid;
    place-items: center;
    border-radius: 50%;
    border: 1.5px solid currentColor;
    font-size: 0.75rem;
  }
  li.done {
    color: var(--muted);
  }
  li.done .dot {
    background: var(--muted);
    border-color: var(--muted);
    color: var(--panel);
  }
  li.current {
    color: var(--ink);
    background: var(--accent-soft);
    font-weight: 600;
  }
  li.current .dot {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--panel);
  }
  .passes li {
    font-size: 0.82rem;
    padding: 0.2rem 0.6rem;
    border: 1px solid var(--line);
  }
  .passes li.current {
    border-color: var(--accent);
  }
  @media (max-width: 1100px) {
    .name {
      display: none;
    }
    li.current .name {
      display: inline;
    }
  }
</style>
