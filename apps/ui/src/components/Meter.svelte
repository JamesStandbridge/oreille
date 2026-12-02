<script lang="ts">
  type Props = { rmsDb: number | null; clipped: boolean };
  let { rmsDb, clipped }: Props = $props();
  const FLOOR = -80;
  const fill = $derived(rmsDb === null ? 0 : Math.max(0, Math.min(1, (rmsDb - FLOOR) / -FLOOR)));
</script>

<div class="meter" class:clipped role="meter" aria-label="Niveau du micro" aria-valuemin={FLOOR} aria-valuemax="0" aria-valuenow={rmsDb ?? FLOOR}>
  <div class="bar" style:transform="scaleX({fill})"></div>
</div>

<style>
  .meter {
    width: 88px;
    height: 8px;
    border-radius: 4px;
    background: var(--line);
    overflow: hidden;
  }
  .bar {
    height: 100%;
    background: var(--ok);
    transform-origin: left;
    transition: transform 80ms linear;
  }
  .clipped .bar {
    background: var(--stop);
  }
</style>
