const installButton = document.getElementById('installApp');
const installHelp = document.getElementById('installHelp');
const updateButton = document.getElementById('updateApp');
const standaloneMedia = window.matchMedia('(display-mode: standalone)');
let installPrompt;

function isStandalone() {
  return standaloneMedia.matches || navigator.standalone === true;
}

function updateInstallVisibility() {
  installButton.hidden = isStandalone();
  if (isStandalone()) installHelp.hidden = true;
}

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
  updateInstallVisibility();
});
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  installButton.hidden = true;
  installHelp.hidden = true;
});
standaloneMedia.addEventListener('change', updateInstallVisibility);

installButton.addEventListener('click', async () => {
  if (installPrompt) {
    const prompt = installPrompt;
    installPrompt = null;
    try {
      await prompt.prompt();
      await prompt.userChoice;
    } catch (_) {
      installHelp.textContent = 'Installazione non disponibile. Usa il menu del browser per aggiungere MakerGateway alla schermata Home.';
      installHelp.hidden = false;
    }
    return;
  }
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  installHelp.textContent = isIOS
    ? 'Su iPhone: 1. Apri il portale in Safari. 2. Premi Condividi. 3. Seleziona Aggiungi alla schermata Home. 4. Conferma l\'aggiunta. Apri poi MakerGateway dalla Home e, se richiesto, incolla il link personale per attivarlo.'
    : 'Apri il menu del browser e scegli Installa applicazione o Aggiungi alla schermata Home. Se la voce manca, usa un browser compatibile e HTTPS con certificato attendibile.';
  installHelp.hidden = false;
});

updateButton.addEventListener('click', () => {
  if (!document.querySelector('.control-button:disabled') && !document.getElementById('activateApp').disabled) window.location.reload();
});

if ('serviceWorker' in navigator && window.isSecureContext) {
  let alreadyControlled = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (alreadyControlled) updateButton.hidden = false;
    alreadyControlled = true;
  });
  navigator.serviceWorker.register('/control/sw.js', { scope: '/control', updateViaCache: 'none' })
    .catch(() => {
      installHelp.textContent = 'Supporto offline non disponibile. Verifica HTTPS e il certificato del portale; il telecomando resta utilizzabile online.';
      installHelp.hidden = false;
    });
}

updateInstallVisibility();
