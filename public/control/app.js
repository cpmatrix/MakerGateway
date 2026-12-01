const controlsElement = document.getElementById('controls');
const userNameElement = document.getElementById('userName');
const resultElement = document.getElementById('result');
let resultTimer;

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
    const data = await response.json();
    showResult(data.success === true, data.message || (response.ok ? 'Comando completato' : 'Operazione non riuscita'));
  } catch (_) {
    showResult(false, 'Errore di comunicazione');
  } finally {
    copy.querySelector('strong').textContent = original;
    button.disabled = false;
  }
}

async function loadControls() {
  try {
    const response = await fetch('/api/control/buttons', { credentials: 'same-origin', cache: 'no-store' });
    if (response.status === 401) {
      document.body.innerHTML = '<main style="min-height:100vh;display:grid;place-items:center;background:#1f2328;color:#fff;font-family:sans-serif"><h1>ACCESSO NON AUTORIZZATO</h1></main>';
      return;
    }
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error('load failed');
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
    controlsElement.innerHTML = '<div class="empty">Telecomando non disponibile</div>';
  }
}

loadControls();
