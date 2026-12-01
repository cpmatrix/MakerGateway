const controlsElement = document.getElementById('controls');
const userNameElement = document.getElementById('userName');
const resultElement = document.getElementById('result');
const activationElement = document.getElementById('activation');
const activationForm = document.getElementById('activationForm');
const personalLinkInput = document.getElementById('personalLink');
const activationError = document.getElementById('activationError');
const activateButton = document.getElementById('activateApp');
const userBar = document.getElementById('userBar');
const connectionStatus = document.getElementById('connectionStatus');
const retryConnection = document.getElementById('retryConnection');
const offlineMessage = 'MakerGateway non raggiungibile. Verificare la connessione di rete.';
let resultTimer;
let controlsRequest = 0;

if (window.location.search) window.history.replaceState(null, '', '/control');

function showActivation(message = '') {
  controlsRequest += 1;
  controlsElement.replaceChildren();
  userNameElement.textContent = '-';
  userBar.hidden = true;
  resultElement.hidden = true;
  activationElement.hidden = false;
  personalLinkInput.value = '';
  activationError.textContent = message;
}

function showOffline() {
  controlsRequest += 1;
  controlsElement.replaceChildren();
  userNameElement.textContent = '-';
  userBar.hidden = true;
  connectionStatus.textContent = offlineMessage;
  connectionStatus.hidden = false;
  retryConnection.hidden = false;
}

function validatePersonalLink(value) {
  const link = new URL(value.trim());
  if (link.origin !== window.location.origin || link.pathname !== '/control' ||
      link.username || link.password || link.hash ||
      !link.searchParams.get('token') || link.searchParams.getAll('token').length !== 1 ||
      [...link.searchParams.keys()].some((key) => key !== 'token')) {
    throw new Error('Invalid personal link');
  }
  return link.href;
}

activationForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  activationError.textContent = '';
  let link;
  try {
    link = validatePersonalLink(personalLinkInput.value);
  } catch (_) {
    personalLinkInput.value = '';
    activationError.textContent = 'Inserisci un link personale valido per questo portale.';
    return;
  }
  personalLinkInput.value = '';
  if (!navigator.onLine) {
    showOffline();
    return;
  }
  activateButton.disabled = true;
  try {
    const response = await fetch('/control/activate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Control-CSRF': '1' },
      credentials: 'same-origin',
      cache: 'no-store',
      body: JSON.stringify({ link })
    });
    link = '';
    const data = await response.json();
    if (!response.ok || !data.success) {
      activationError.textContent = data.message || 'Attivazione non riuscita.';
      return;
    }
    await loadControls();
  } catch (_) {
    showOffline();
  } finally {
    link = '';
    activateButton.disabled = false;
  }
});

function iconSvg(icon) {
  if (icon === 'car') {
    return '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M6 21l2-8h16l2 8"></path><path d="M4 21h24v5H4zM8 26v3M24 26v3M9 18h14"></path><circle cx="9" cy="21" r="1"></circle><circle cx="23" cy="21" r="1"></circle></svg>';
  }
  if (icon === 'door') {
    return '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M8 28V6l16-3v25"></path><path d="M12 28V8l8-2v22M20 17h1"></path></svg>';
  }
  return '<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="10"></circle><path d="M16 10v6l4 3"></path></svg>';
}

function showResult(success, message) {
  clearTimeout(resultTimer);
  resultElement.className = `result ${success ? 'success' : 'error'}`;
  const mark = success
    ? '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="27"></circle><path d="M18 33l9 9 19-20"></path></svg>'
    : '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="27"></circle><path d="M32 17v22M32 47v1"></path></svg>';
  resultElement.innerHTML = `${mark}<strong>${escapeHtml(message)}</strong>`;
  resultElement.hidden = false;
  resultTimer = setTimeout(() => { resultElement.hidden = true; }, success ? 5000 : 7000);
}

function escapeHtml(value) {
  const element = document.createElement('span');
  element.textContent = String(value);
  return element.innerHTML;
}

async function execute(controlId, button) {
  if (!navigator.onLine) {
    showOffline();
    return;
  }
  button.disabled = true;
  const original = button.dataset.label;
  const copy = button.querySelector('.control-copy');
  copy.querySelector('strong').textContent = 'Esecuzione in corso';
  try {
    const response = await fetch('/api/control/execute', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Control-CSRF': '1'
      },
      credentials: 'same-origin',
      cache: 'no-store',
      body: JSON.stringify({ id: controlId })
    });
    if (response.status === 401) {
      showActivation('Sessione scaduta o accesso revocato. Riattiva con il tuo link personale.');
      return;
    }
    const data = await response.json();
    showResult(data.success === true, data.message || (response.ok ? 'Comando completato' : 'Operazione non riuscita'));
  } catch (_) {
    showOffline();
    showResult(false, `${offlineMessage} Esito del comando non confermato: non viene ripetuto automaticamente.`);
  } finally {
    copy.querySelector('strong').textContent = original;
    button.disabled = false;
  }
}

async function loadControls() {
  const request = ++controlsRequest;
  if (!navigator.onLine) {
    showOffline();
    return;
  }
  try {
    const response = await fetch('/api/control/buttons', { credentials: 'same-origin', cache: 'no-store' });
    if (request !== controlsRequest) return;
    connectionStatus.hidden = true;
    retryConnection.hidden = true;
    if (response.status === 401) {
      showActivation();
      return;
    }
    const data = await response.json();
    if (request !== controlsRequest) return;
    if (!response.ok || !data.success) {
      showActivation('Telecomando non disponibile. Contatta un amministratore.');
      return;
    }
    activationElement.hidden = true;
    userBar.hidden = false;
    userNameElement.textContent = data.user.name;
    controlsElement.replaceChildren();
    if (!data.controls.length) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'Nessun pulsante autorizzato';
      controlsElement.appendChild(empty);
      return;
    }
    for (const control of data.controls) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'control-button';
      button.dataset.label = control.label;
      button.innerHTML = `<div class="control-icon">${iconSvg(control.icon)}</div><div class="control-copy"><strong>${escapeHtml(control.label)}</strong><span>${escapeHtml(control.description)}</span></div><span class="arrow" aria-hidden="true">›</span>`;
      button.addEventListener('click', () => execute(control.id, button));
      controlsElement.appendChild(button);
    }
  } catch (_) {
    if (request === controlsRequest) showOffline();
  }
}

retryConnection.addEventListener('click', loadControls);
window.addEventListener('offline', showOffline);
window.addEventListener('online', loadControls);
window.addEventListener('pagehide', () => {
  personalLinkInput.value = '';
  controlsRequest += 1;
  controlsElement.replaceChildren();
  userNameElement.textContent = '-';
  userBar.hidden = true;
  resultElement.hidden = true;
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) loadControls();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !document.querySelector('.control-button:disabled')) loadControls();
});

loadControls();
