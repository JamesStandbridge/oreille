<script lang="ts">
  type Props = { onclose: () => void };
  let { onclose }: Props = $props();
  const SHORTCUTS: [string, string][] = [
    ['V', 'La cheville tourne dans le vide'],
    ['K', 'C’est la bonne touche'],
    ['R', 'Recommencer la corde'],
    ['N', 'Passer à la corde suivante'],
    ['P', 'Prendre une photo'],
    ['M', 'Micro / signal de test'],
    ['?', 'Afficher cette aide'],
    ['Échap', 'Fermer'],
  ];
</script>

<div class="backdrop" role="presentation" onclick={onclose}>
  <div class="dialog panel" role="dialog" aria-modal="true" aria-label="Raccourcis clavier" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={() => {}}>
    <h2>Raccourcis</h2>
    <dl>
      {#each SHORTCUTS as [key, label] (key)}
        <dt><kbd>{key}</kbd></dt>
        <dd>{label}</dd>
      {/each}
    </dl>
    <p class="note">
      L’app ne dit jamais dans quel sens tourner la clé : elle dit « monte » ou « descends » (la hauteur), puis
      « relâche la cheville ».
    </p>
    <button onclick={onclose}>Fermer</button>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    background: rgb(0 0 0 / 35%);
    display: grid;
    place-items: center;
    z-index: 10;
  }
  .dialog {
    padding: 1.5rem 1.8rem;
    max-width: 30rem;
  }
  h2 {
    margin: 0 0 1rem;
    font-family: var(--serif);
    font-weight: 500;
  }
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.55rem 1rem;
    margin: 0 0 1rem;
  }
  dd {
    margin: 0;
  }
  .note {
    color: var(--muted);
    font-size: 0.9rem;
  }
</style>
