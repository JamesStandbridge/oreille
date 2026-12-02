<script lang="ts">
  import { noteName } from '@oreille/core/browser';
  import type { Command } from '@oreille/core';
  import type { UiState } from '@oreille/core';
  type Profile = UiState['profile'];
  type Props = { profile: Profile; onsubmit: (cmd: Command) => void };
  let { profile, onsubmit }: Props = $props();

  // A local draft, seeded once from the server's profile.
  // svelte-ignore state_referenced_locally
  let draft = $state<Profile>({ ...profile });
  const keys = $derived(Array.from({ length: draft.keyCount }, (_, i) => i + 1));
</script>

<form
  class="profile"
  onsubmit={(e) => {
    e.preventDefault();
    onsubmit({ type: 'setProfile', profile: { ...draft } });
  }}
>
  <fieldset>
    <legend class="label">Clavier</legend>
    <label><input type="radio" name="keys" value={88} bind:group={draft.keyCount} /> 88 touches (la −1 à do 7)</label>
    <label><input type="radio" name="keys" value={85} bind:group={draft.keyCount} /> 85 touches (la −1 à la 6)</label>
  </fieldset>

  <fieldset class="grid">
    <legend class="label">Cordes</legend>
    <label>
      <span>Première note à 2 cordes</span>
      <select bind:value={draft.firstBichordKey}>
        {#each keys as k (k)}<option value={k}>{noteName(k).label}</option>{/each}
      </select>
    </label>
    <label>
      <span>Première note à 3 cordes</span>
      <select bind:value={draft.firstTrichordKey}>
        {#each keys as k (k)}<option value={k}>{noteName(k).label}</option>{/each}
      </select>
    </label>
    <label>
      <span>Dernière corde filée (cuivre)</span>
      <select bind:value={draft.lastWoundKey}>
        {#each keys as k (k)}<option value={k}>{noteName(k).label}</option>{/each}
      </select>
    </label>
  </fieldset>

  <fieldset>
    <legend class="label">Sourdines</legend>
    <label><input type="radio" name="mutes" value="wedges" bind:group={draft.mutes} /> Coins en caoutchouc</label>
    <label><input type="radio" name="mutes" value="strip" bind:group={draft.mutes} /> Bande de feutre</label>
  </fieldset>

  <button class="primary" type="submit">Valider le profil</button>
</form>

<style>
  .profile {
    display: grid;
    gap: 1.1rem;
    max-width: 46rem;
    width: 100%;
  }
  fieldset {
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 0.8rem 1rem 1rem;
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem 1.6rem;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr));
  }
  label {
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }
  .grid label {
    flex-direction: column;
    align-items: stretch;
    gap: 0.3rem;
    font-size: 0.9rem;
    color: var(--muted);
  }
  select {
    padding: 0.5rem;
    border-radius: 8px;
    border: 1px solid var(--line);
    background: var(--panel);
  }
  button {
    justify-self: start;
    padding: 0.7rem 1.4rem;
  }
</style>
