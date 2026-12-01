# MakerGateway

MakerGateway e una applicazione Node.js basata su Express che espone API HTTP utilizzate dalle applicazioni della suite MakerCaputo e pubblica staticamente la web app `cumejabeach` dal filesystem locale.

## Indice

- [Descrizione](#descrizione)
- [Installazione](#installazione)
- [Avvio](#avvio)
- [Variabili d'ambiente](#variabili-dambiente)
- [Modulo parking](#modulo-parking)
- [Universal Remote](#universal-remote)
- [Sincronizzazione cache parcheggio](#sincronizzazione-cache-parcheggio)
- [Struttura del repository](#struttura-del-repository)
- [API disponibili](#api-disponibili)
- [Risorse statiche](#risorse-statiche)
- [Documentazione correlata](#documentazione-correlata)

## Descrizione

Il repository implementa:

- un server Express in [server.js](server.js)
- un endpoint di health check su `/api/health`
- un endpoint di verifica parcheggio su `/api/parking_code_verification`
- un endpoint di apertura diretta barriera su `/api/open_parking_barrier`
- un endpoint su `/api/spiaggia/stati` che inoltra una richiesta al sistema DNR
- la pubblicazione statica della directory `cumejabeach` sotto `/apps/cumejabeach`

Scopo del progetto:

- esporre API HTTP a supporto delle applicazioni MakerCaputo
- recuperare dati da sistemi esistenti tramite servizi backend dedicati
- gestire l'apertura della barriera parcheggio tramite validazione del file `cache_sync.txt` oppure comando diretto da dispositivo affidabile
- mantenere separata la logica di backend dalle applicazioni client

Nel codice attuale sono implementate sia l'integrazione DNR sia il modulo parking, che legge una cache locale e invia una richiesta HTTP diretta al dispositivo della barriera.

## Installazione

```bash
npm install
cp .env.example .env
```

## Avvio

Avvio standard:

```bash
npm start
```

Avvio equivalente in sviluppo:

```bash
npm run dev
```

Il server ascolta sulla porta definita da `PORT`, con fallback a `3000`.

## Variabili d'ambiente

| Variabile | Default | Uso |
| --- | --- | --- |
| `PORT` | `3000` | porta del server Express |
| `DNR_BASE_URL` | `http://192.168.15.11/wspa` | base URL del servizio DNR |
| `PARKING_CACHE_FILE_PATH` | `path.join(process.cwd(), 'cache_sync.txt')` | percorso del file cache usato dalla validazione parking |
| `PARKING_BARRIER_URL` | definito direttamente in [config/app.config.js](config/app.config.js) | URL HTTP completa invocata per aprire la barriera |
| `PARKING_TIMEOUT_MS` | `8000` | timeout HTTP della chiamata verso la barriera |
| `PARKING_VALID_CODE` | `4444` | variabile ancora presente in configurazione ma non utilizzata dalla logica attuale |
| `APPS_ROOT` | `/opt/apps` | directory root delle risorse statiche |
| `CONTROL_SESSION_TTL_MS` | `3600000` | durata in millisecondi delle sessioni Universal Remote |

## Universal Remote

MakerGateway espone il telecomando universale su `GET /control`. L'accesso iniziale usa un link personale nel formato `/control?token=TOKEN_PERSONALE`; il token viene verificato una sola volta, non viene scritto nei log e viene sostituito da un cookie HttpOnly di sessione.

I pulsanti sono definiti in `config/controls.json` e gli utenti in `config/control_users.json`. Configurazioni di esempio versionabili sono disponibili come `config/controls.example.json` e `config/control_users.example.json`. Modifiche ai due file sono lette dinamicamente; aggiornali con sostituzione atomica (`file temporaneo` seguito da `mv`) senza riavviare PM2.

Endpoint:

| Metodo | Percorso | Descrizione |
| --- | --- | --- |
| `GET` | `/control` | interfaccia o verifica della sessione |
| `GET` | `/api/control/buttons` | pulsanti pubblici autorizzati |
| `POST` | `/api/control/execute` | esecuzione di un pulsante |

Generazione token:

```bash
npm run generate-control-token
```

Inserire esclusivamente `TOKEN_HASH` in `control_users.json`. Conservare `TOKEN` nel link personale. I link personali devono essere usati solo via HTTPS o rete privata protetta/VPN.

## Modulo parking

Il modulo parking espone due endpoint GET distinti:

| Metodo | Percorso | Descrizione |
| --- | --- | --- |
| `GET` | `/api/parking_code_verification?code=XXXX` | valida le ultime 4 cifre di `id_prenotazione` leggendo `cache_sync.txt` e, se valide, apre la barriera |
| `GET` | `/api/open_parking_barrier` | apre direttamente la barriera senza verifica del codice |

Stato reale del flusso di verifica:

- il parametro `code` rappresenta le ultime 4 cifre di `id_prenotazione`
- la validazione legge il file `cache_sync.txt` dal percorso configurato in `PARKING_CACHE_FILE_PATH`
- ogni riga utile del file e attesa nel formato `id_prenotazione;id_prenotazione_DNR;id_anagrafica_dnr;nome;cognome;servizio_prenotato;data_from;data_to`
- il codice e valido se esiste almeno una riga in cui le ultime 4 cifre di `id_prenotazione` coincidono con `code`
- `data_from` e `data_to` sono trattati come timestamp Unix riferiti al giorno di calendario
- `data_to` viene esteso fino alle 23:59:59 del giorno indicato aggiungendo `86399` secondi
- se `data_from` e `data_to` coincidono, la prenotazione rimane valida per l'intera giornata
- se il codice e valido, il gateway richiama la stessa funzione interna di apertura barriera usata anche dall'endpoint diretto
- se il codice non e valido, la route restituisce `403`
- se la chiamata verso la barriera fallisce, la route restituisce `500`

Stato reale del flusso di apertura diretta:

- non richiede parametri
- non esegue alcuna verifica del codice
- richiama direttamente la funzione di apertura barriera gia usata dal modulo parking
- e pensato come comando diretto da dispositivo affidabile

## Sincronizzazione cache parcheggio

Il file `cache_sync.txt` non viene aggiornato dal processo Node.js. Sul server MakerGateway l'aggiornamento operativo avviene tramite script esterno:

- percorso script: `/opt/MakerGateway/MakerGateway/update_cache.sh`
- lo script legge il file da una condivisione SMB
- usa `smbclient`
- scarica prima il contenuto in un file temporaneo
- verifica il file scaricato
- crea un backup della cache precedente
- sostituisce `cache_sync.txt` tramite `mv`, cosi Node non legge mai un file parziale
- la sincronizzazione e pianificata con cron ogni 15 minuti

## Struttura del repository

```text
MakerGatway/
|- config/
|  '- app.config.js
|- routes/
|  |- health.routes.js
|  |- openParkingBarrier.routes.js
|  |- parking.routes.js
|  '- parkingResponse.js
|  '- spiaggia.routes.js
|- services/
|  |- parking.service.js
|  '- dnr.service.js
|- .env.example
|- cache_sync.txt
|- package.json
|- server.js
|- README.md
|- ARCHITECTURE.md
'- API_REFERENCE.md
```

## API disponibili

| Metodo | Percorso | Descrizione |
| --- | --- | --- |
| `GET` | `/api/health` | verifica locale dello stato del servizio |
| `GET` | `/api/parking_code_verification?code=...` | validazione codice parcheggio e apertura barriera |
| `GET` | `/api/open_parking_barrier` | apertura diretta della barriera |
| `GET` | `/api/spiaggia/stati?data=...` | inoltro della richiesta al backend DNR |

## Risorse statiche

La web app `cumejabeach` viene servita dal percorso:

- `/apps/cumejabeach`

Il server cerca i file in:

- `APPS_ROOT/cumejabeach`

Per le rotte client-side sotto `/apps/cumejabeach/*`, il server restituisce `index.html`.

## Documentazione correlata

- [ARCHITECTURE.md](ARCHITECTURE.md)
- [API_REFERENCE.md](API_REFERENCE.md)