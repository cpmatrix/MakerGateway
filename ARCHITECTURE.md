# Architecture

## Indice

- [Panoramica](#panoramica)
- [Componenti](#componenti)
- [Struttura delle cartelle](#struttura-delle-cartelle)
- [Routing HTTP](#routing-http)
- [Flusso delle richieste](#flusso-delle-richieste)
- [Services](#services)
- [Browser e JSON](#browser-e-json)
- [Sincronizzazione cache parcheggio](#sincronizzazione-cache-parcheggio)
- [Middleware](#middleware)
- [Configurazione](#configurazione)
- [Logging](#logging)

## Panoramica

MakerGateway e una applicazione Express a processo singolo. Il server espone endpoint API per health check, integrazione DNR e gestione parking, oltre a una directory statica per la web app `cumejabeach`.

Nel repository attuale il backend e usato per separare la logica server-side dalle applicazioni client. Le integrazioni reali presenti sono due: il sistema DNR e il dispositivo HTTP che apre la barriera del parcheggio.

```text
Client HTTP
    |
    v
MakerGateway (Express)
    |-- /api/health ----------> risposta locale JSON
    |-- /api/parking_code_verification
    |      '--> route -> parking.service.verifyParkingCode()
    |              |--> lettura cache_sync.txt
    |              '--> openBarrier() via Axios
    |-- /api/open_parking_barrier
    |      '--> route -> parking.service.openParkingBarrier()
    |              '--> openBarrier() via Axios
    |-- /api/spiaggia/stati --> chiamata DNR via Axios
    |
    '-- /apps/cumejabeach ---> file statici da APPS_ROOT
```

## Componenti

| Componente | Ruolo |
| --- | --- |
| `server.js` | bootstrap dell'app Express, middleware globali, mount route e static hosting |
| `routes/health.routes.js` | endpoint di health check |
| `routes/parking.routes.js` | endpoint di verifica codice parcheggio |
| `routes/openParkingBarrier.routes.js` | endpoint di apertura diretta barriera |
| `routes/parkingResponse.js` | generazione della risposta HTML o JSON per le route parking |
| `routes/spiaggia.routes.js` | endpoint API per la richiesta a DNR |
| `services/parking.service.js` | validazione del codice parking e chiamata HTTP alla barriera |
| `services/dnr.service.js` | integrazione HTTP verso il sistema DNR |
| `config/app.config.js` | configurazione di porta, DNR e parking |
| `config/controls.json` | configurazione operativa dei pulsanti |
| `config/control_users.json` | utenti, hash token e autorizzazioni |
| `routes/control.routes.js` | sessione, API e interfaccia Universal Remote |
| `services/control.service.js` | caricamento dinamico, autorizzazioni, lock, rate limit ed esecuzione |
| `public/control/` | interfaccia statica responsive Universal Remote |

## Struttura delle cartelle

```text
config/
routes/
services/
test/
```

Dettaglio:

- `config/`: parametri applicativi centralizzati
- `routes/`: definizione degli endpoint Express
- `services/`: validazione parking e chiamate verso sistemi esterni
- `test/`: test automatici del comportamento HTTP del modulo parking

## Routing HTTP

Routing effettivamente implementato:

| Metodo | Percorso | Gestione |
| --- | --- | --- |
| `GET` | `/api/health` | [routes/health.routes.js](routes/health.routes.js) |
| `GET` | `/api/open_parking_barrier` | [routes/openParkingBarrier.routes.js](routes/openParkingBarrier.routes.js) |
| `GET` | `/api/parking_code_verification` | [routes/parking.routes.js](routes/parking.routes.js) |
| `GET` | `/api/spiaggia/stati` | [routes/spiaggia.routes.js](routes/spiaggia.routes.js) |
| `GET` | `/apps/cumejabeach/*` | [server.js](server.js) |

Il mount delle route avviene in [server.js](server.js):

- `/api/health`
- `/api/open_parking_barrier`
- `/api/parking_code_verification`
- `/api/spiaggia`
- `/apps/cumejabeach`

## Flusso delle richieste

### Health check

```text
GET /api/health
    -> route locale
    -> risposta JSON immediata
```

### API spiaggia

```text
GET /api/spiaggia/stati?data=...
    -> validazione query param `data`
    -> chiamata a services/dnr.service.js
    -> GET verso DNR_BASE_URL/getpuntiaddebito.aspx
    -> ritorno del payload upstream
    -> in caso di errore: HTTP 502
```

### Verifica parcheggio

```text
GET /api/parking_code_verification?code=XXXX
    -> route Express
    -> parking.service.verifyParkingCode(code)
    -> verifyCode(code)
    -> lettura di cache_sync.txt
    -> ricerca delle ultime 4 cifre in id_prenotazione
    -> controllo validita tra data_from e fine giornata di data_to
    -> se valido: openBarrier()
    -> risposta 200 oppure 403 se codice non valido
    -> in caso di errore apertura: HTTP 500
```

La logica reale del service e:

- `verifyParkingCode()` gestisce il flusso route -> validazione -> apertura barriera
- `verifyCode()` legge `cache_sync.txt`, divide ogni riga per `;` e usa i campi da indice `0`, `6` e `7`
- `openBarrier()` invoca via Axios `parkingBarrierUrl` con timeout `parkingTimeoutMs`

### Apertura diretta barriera

```text
GET /api/open_parking_barrier
    -> route Express
    -> parking.service.openParkingBarrier()
    -> openBarrier()
    -> risposta 200 se la barriera viene aperta
    -> in caso di errore apertura: HTTP 500
```

### Risorse statiche Flutter

```text
GET /apps/cumejabeach/...
    -> express.static(APPS_ROOT/cumejabeach)
    -> per i path non risolti: invio di index.html
```

## Services

Il repository contiene due service applicativi: [services/dnr.service.js](services/dnr.service.js) e [services/parking.service.js](services/parking.service.js).

Responsabilita di [services/dnr.service.js](services/dnr.service.js):

- costruzione dell'URL dell'endpoint DNR
- esecuzione della richiesta HTTP con Axios
- applicazione del timeout configurato
- ritorno del payload senza trasformazioni

Responsabilita di [services/parking.service.js](services/parking.service.js):

- lettura del file `cache_sync.txt`
- verifica del codice sulle ultime 4 cifre di `id_prenotazione`
- estensione di `data_to` fino a fine giornata
- apertura della barriera tramite chiamata HTTP diretta
- riuso della stessa funzione `openBarrier()` sia per la verifica sia per il comando diretto

## Browser e JSON

Le route parking usano un helper dedicato per scegliere il formato della risposta:

- se l'header `Accept` contiene `application/json`, il gateway restituisce i payload JSON attuali
- negli altri casi restituisce una pagina HTML generata direttamente dalla route helper, senza template engine e senza dipendenze esterne

Stati HTML correnti:

- verde per apertura riuscita
- arancione per codice non valido
- rosso per errore di apertura o richiesta non valida

## Sincronizzazione cache parcheggio

L'aggiornamento di `cache_sync.txt` non e implementato nel processo Express. Operativamente, sul server MakerGateway viene gestito da uno script esterno:

- percorso: `/opt/MakerGateway/MakerGateway/update_cache.sh`
- origine dati: condivisione SMB
- strumento usato: `smbclient`
- modalita: download in file temporaneo, verifica, backup della cache precedente, sostituzione finale con `mv`
- pianificazione: cron ogni 15 minuti

## Middleware

Middleware globali registrati in [server.js](server.js):

| Middleware | Scopo |
| --- | --- |
| `cors()` | abilita CORS per tutte le route |
| `express.json()` | parsing dei body JSON |
| `express.static(...)` | pubblicazione file statici sotto `/apps/cumejabeach` |

## Configurazione

Configurazione disponibile:

| Voce | Origine | Default |
| --- | --- | --- |
| `port` | [config/app.config.js](config/app.config.js) | `3000` |
| `dnrBaseUrl` | [config/app.config.js](config/app.config.js) | `http://192.168.15.11/wspa` |
| `dnrTimeoutMs` | [config/app.config.js](config/app.config.js) | `8000` |
| `parkingCacheFilePath` | [config/app.config.js](config/app.config.js) | `path.join(process.cwd(), 'cache_sync.txt')` |
| `parkingBarrierUrl` | [config/app.config.js](config/app.config.js) | URL HTTP hard-coded della barriera |
| `parkingTimeoutMs` | [config/app.config.js](config/app.config.js) | `8000` |
| `parkingValidCode` | [config/app.config.js](config/app.config.js) | `4444` |
| `APPS_ROOT` | [server.js](server.js) | `/opt/apps` |

Nota: `parkingValidCode` e ancora definita in configurazione ma la logica attuale di [services/parking.service.js](services/parking.service.js) non la utilizza.

## Universal Remote

Il modulo Universal Remote e separato dalle route esistenti:

- `routes/control.routes.js` gestisce cookie di sessione, interfaccia, API e CSRF
- `services/control.service.js` rilegge entrambe le configurazioni JSON ad ogni richiesta, valida la struttura e reimposta le autorizzazioni senza riavvio
- `public/control/` contiene HTML, CSS e JavaScript locali senza dipendenze CDN
- `services/parking.service.js.openParkingBarrier()` e il registro interno consentito per il primo comando reale

Il browser riceve solo dati pubblici dei pulsanti. URL, header, autenticazione e azioni interne non vengono esposti. Il server applica nuovamente sessione, utente, stato pulsante e autorizzazioni prima di ogni esecuzione. La sostituzione atomica dei due JSON produce aggiornamenti dinamici; una configurazione illeggibile o invalida blocca il modulo senza modificare gli altri endpoint.

`GET /control?token=...` verifica sempre il token e l'utente abilitato, emette un nuovo cookie di sessione e restituisce direttamente l'HTML; il link personale resta nell'URL e puo essere salvato come collegamento Home. Se il parametro e presente ma vuoto, duplicato o non valido, viene rifiutato anche con una sessione valida. Senza parametro viene richiesta la sessione. Le sessioni in memoria conservano l'hash del token all'accesso e vengono invalidate se l'utente e disabilitato o se l'hash configurato cambia. Gli header `no-store` e `no-referrer` proteggono la pagina; API e risorse statiche usano percorsi senza query del token. Il link rimane comunque una credenziale visibile a cronologia, segnalibri ed eventuali log di proxy: verificare la configurazione dei log infrastrutturali.

## Logging

Logging osservabile nel codice:

- log di avvio del server con la porta in ascolto
- log della URL DNR invocata con il parametro `data`
- log delle richieste di verifica parking
- log del risultato di validazione parking
- log dell'invio del comando di apertura barriera