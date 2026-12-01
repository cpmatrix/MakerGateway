# API Reference

## Indice

- [Panoramica](#panoramica)
- [GET /api/health](#get-apihealth)
- [GET /api/parking_code_verification](#get-apiparking_code_verification)
- [GET /api/open_parking_barrier](#get-apiopen_parking_barrier)
- [GET /api/spiaggia/stati](#get-apispiaggiastati)
- [Risposte browser del modulo parking](#risposte-browser-del-modulo-parking)
- [Note sul payload DNR](#note-sul-payload-dnr)
- [Universal Remote](#universal-remote)

## Panoramica

Le API effettivamente implementate nel repository sono quattro:

| Metodo | Percorso | Descrizione |
| --- | --- | --- |
| `GET` | `/api/health` | health check locale del gateway |
| `GET` | `/api/parking_code_verification?code=XXXX` | validazione codice parcheggio e apertura barriera |
| `GET` | `/api/open_parking_barrier` | apertura diretta della barriera |
| `GET` | `/api/spiaggia/stati` | inoltro verso il backend DNR con query `data` |

## GET /api/health

### Descrizione

Restituisce lo stato base del processo MakerGateway.

### Parametri

Nessuno.

### Esempio richiesta

```http
GET /api/health HTTP/1.1
Host: localhost:3000
```

### Esempio risposta

```json
{
  "status": "ok",
  "service": "MakerGateway"
}
```

### Codici HTTP restituiti

| Codice | Descrizione |
| --- | --- |
| `200` | risposta di health check |

## GET /api/parking_code_verification

### Descrizione

Valida il parametro `code` confrontandolo con le ultime 4 cifre di `id_prenotazione` lette dal file `cache_sync.txt`. Se almeno una prenotazione e valida nel periodo consentito, il gateway invia il comando di apertura barriera.

### Parametri

| Nome | Posizione | Obbligatorio | Descrizione |
| --- | --- | --- | --- |
| `code` | query string | si | ultime 4 cifre di `id_prenotazione` |

### Formato del file cache

Ogni riga utile del file `cache_sync.txt` e attesa nel formato seguente:

```text
id_prenotazione;id_prenotazione_DNR;id_anagrafica_dnr;nome;cognome;servizio_prenotato;data_from;data_to
```

Comportamento reale della validazione:

- il match viene fatto su `id_prenotazione.slice(-4)`
- `data_from` e `data_to` vengono letti come timestamp Unix
- `data_to` e considerato valido fino alle 23:59:59 dello stesso giorno aggiungendo `86399` secondi
- se `data_from` e `data_to` coincidono, il codice resta valido per l'intera giornata
- se la validazione ha esito positivo, la route richiama la funzione interna di apertura barriera
- se la validazione fallisce, la route restituisce `403`
- se la chiamata HTTP alla barriera fallisce, la route restituisce `500`

### Esempio richiesta

```http
GET /api/parking_code_verification?code=2869 HTTP/1.1
Host: localhost:3000
Accept: application/json
```

### Esempio risposta JSON 200

```json
{
  "success": true,
  "message": "Accesso autorizzato"
}
```

### Esempio risposta JSON 403

```json
{
  "success": false,
  "message": "Codice non valido"
}
```

### Esempio risposta JSON 500

```json
{
  "success": false,
  "message": "Errore interno"
}
```

### Codici HTTP restituiti

| Codice | Quando |
| --- | --- |
| `200` | codice valido e apertura barriera completata |
| `400` | il parametro `code` e assente |
| `403` | nessuna prenotazione valida per le ultime 4 cifre richieste |
| `500` | errore nella chiamata di apertura barriera o errore interno durante il flusso parking |

## GET /api/open_parking_barrier

### Descrizione

Apre direttamente la barriera senza eseguire verifiche del codice. Riutilizza la stessa funzione di apertura gia usata dal flusso di verifica parcheggio.

### Parametri

Nessuno.

### Esempio richiesta

```http
GET /api/open_parking_barrier HTTP/1.1
Host: localhost:3000
Accept: application/json
```

### Esempio risposta JSON 200

```json
{
  "success": true,
  "message": "Barriera aperta"
}
```

### Esempio risposta JSON 500

```json
{
  "success": false,
  "message": "Errore apertura barriera"
}
```

### Codici HTTP restituiti

| Codice | Quando |
| --- | --- |
| `200` | la barriera viene aperta correttamente |
| `500` | la chiamata di apertura fallisce |

## GET /api/spiaggia/stati

### Descrizione

Richiede al backend DNR i dati dell'endpoint `getpuntiaddebito.aspx`, passando il parametro query `data` ricevuto dal client.

### Parametri

| Nome | Posizione | Obbligatorio | Descrizione |
| --- | --- | --- | --- |
| `data` | query string | si | data inoltrata al servizio DNR |

### Esempio richiesta

```http
GET /api/spiaggia/stati?data=10/7/2026 HTTP/1.1
Host: localhost:3000
```

## Risposte browser del modulo parking

Le route parking non restituiscono sempre JSON. Il comportamento reale e:

- se l'header `Accept` contiene `application/json`, la risposta rimane JSON
- in una richiesta tipica da browser, il gateway restituisce una pagina HTML responsive generata direttamente dal codice della route helper

Stati HTML correnti:

| Caso | HTTP | Aspetto |
| --- | --- | --- |
| apertura riuscita | `200` | riquadro verde `#2ecc71`, icona `✅`, titolo `CANCELLO APERTO`, sottotitolo `Operazione completata con successo` |
| codice non valido | `403` | riquadro arancione `#f39c12`, icona `⚠️`, titolo `CODICE NON VALIDO`, sottotitolo `Accesso non autorizzato` |
| errore apertura | `500` | riquadro rosso `#e74c3c`, icona `❌`, titolo `ERRORE`, sottotitolo `Impossibile aprire il cancello` |

Nota aggiuntiva: se `code` manca in `/api/parking_code_verification`, la route restituisce `400`; con richiesta browser la pagina HTML usa comunque lo stato visivo rosso e mostra il messaggio `Parametro 'code' mancante`.

### Esempio risposta

Il repository non contiene un payload di esempio del sistema DNR.

Comportamento garantito dal gateway:

- inoltra la richiesta a `DNR_BASE_URL/getpuntiaddebito.aspx`
- restituisce il body ricevuto da DNR senza trasformazioni applicative

### Codici HTTP restituiti

| Codice | Quando |
| --- | --- |
| `200` | la chiamata a DNR completa con successo |
| `400` | il parametro `data` e assente |
| `502` | il server DNR non risponde o la chiamata Axios fallisce |

### Esempio risposta errore 400

```json
{
  "error": "Il parametro data è obbligatorio"
}
```

### Esempio risposta errore 502

```json
{
  "error": "Il server DNR non risponde"
}
```

## Note sul payload DNR

Il contratto dettagliato del payload di successo non e deducibile dal solo repository, perche MakerGateway non ne valida ne trasforma la struttura. La forma effettiva della risposta dipende dal sistema DNR configurato in `DNR_BASE_URL`.

## Universal Remote

### GET /control

Con il parametro `token` valido crea una sessione HttpOnly e reindirizza a `/control`, rimuovendo il token dalla barra degli indirizzi. Un token non valido restituisce `401` con la schermata di riattivazione. Senza parametro token restituisce `200` con una shell pubblica, priva di dati personali: le API controllano comunque la sessione e, in caso di `401`, il client mostra **Attiva o riattiva l'applicazione**. Il documento ha `Cache-Control: no-store` e `Referrer-Policy: no-referrer`.

### POST /control/activate

Attiva la PWA nel proprio contesto cookie, anche quando iOS non trasferisce la sessione da Safari. Richiede JSON `{ "link": "https://192.168.101.125/control?token=TOKEN_PERSONALE" }` e `X-Control-CSRF: 1`; Origin, se presente, deve coincidere con l'origine esterna.

Il link deve essere assoluto, della stessa origine del portale, con percorso `/control`, un solo parametro `token` non vuoto, senza credenziali URL, frammenti o altri parametri. Il server riusa la verifica del token e dell'utente abilitato gia esistenti e sostituisce la sessione corrente. Risposta `200`: `{ "success": true }` con cookie HttpOnly, SameSite Strict e Secure su HTTPS. Non restituisce il token. Errori: `400` link non valido, `401` token/utente non valido, `403` CSRF, `500` configurazione non disponibile. Tutte le risposte hanno no-store.

### Risorse pubbliche PWA

- `GET /control/manifest.webmanifest`: manifest senza token, `start_url: /control`, `scope: /control`.
- `GET /control/style.css`, `/control/app.js`, `/control/pwa.js`: interfaccia e installazione guidata.
- `GET /control/icons/icon-180.png`, `icon-192.png`, `icon-512.png`: icone locali generiche (tutte sotto `/control/icons/`).
- `GET /control/sw.js`: worker con `Service-Worker-Allowed: /control`.
- `GET /control/offline.html`: messaggio offline pubblico senza dati personali.

Solo gli asset pubblici esplicitamente elencati dal worker possono essere salvati nella sua cache. API, navigazioni autenticate e richieste contenenti token non sono memorizzate; nessun comando viene accodato o ripetuto offline.

### GET /api/control/buttons

Richiede una sessione valida. Restituisce solo id, label, description, icon e order dei pulsanti abilitati e autorizzati.

### POST /api/control/execute

Accetta esclusivamente `{ "id": "IDENTIFICATIVO_PULSANTE" }` e richiede l'header `X-Control-CSRF: 1`.

Codici principali:

| Codice | Significato |
| --- | --- |
| `200` | comando completato |
| `400` | payload non valido |
| `401` | sessione assente, scaduta o revocata |
| `403` | utente/pulsante non autorizzato o protezione CSRF |
| `404` | pulsante inesistente |
| `409` | stesso comando gia in esecuzione |
| `429` | frequenza delle richieste superata |
| `500` | configurazione o errore interno |
| `502` | errore dispositivo remoto |
| `504` | timeout dispositivo remoto |

Nota di compatibilita: `GET /api/open_parking_barrier` resta privo di autenticazione Universal Remote come era in precedenza.