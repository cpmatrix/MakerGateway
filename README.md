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
- [Deploy e ripristino versioni](#deploy-e-ripristino-versioni)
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
| `CONTROL_BASE_URL` | `http://192.168.101.125:3000` | indirizzo base per i link personali stampati dal generatore token |

## Universal Remote

MakerGateway espone il telecomando universale su `GET /control`. Un link personale nel formato `/control?token=TOKEN_PERSONALE` verifica il token a ogni apertura, crea un cookie HttpOnly di sessione e restituisce direttamente la pagina senza redirect: il token rimane nell'indirizzo. Il link originale puo quindi essere salvato come collegamento sulla schermata Home dello smartphone, senza installare una PWA; riaprendolo si crea una nuova sessione anche se il cookie precedente manca o e scaduto.

Il link e una credenziale: chi lo possiede puo accedere con i privilegi dell'utente. Condividerlo solo attraverso canali sicuri e utilizzarlo via HTTPS o rete privata protetta/VPN. Puo essere conservato nella cronologia del browser, nei segnalibri, nei collegamenti Home o nei log di sistemi intermedi: proteggere il dispositivo e verificare che reverse proxy e infrastruttura non registrino le query contenenti token. MakerGateway non registra il token nei log applicativi. Le pagine usano `Cache-Control: no-store` e `Referrer-Policy: no-referrer`; gli URL di API e risorse statiche non includono il token.

Un token esplicitamente presente e sempre verificato, anche in presenza di un cookie valido: un token vuoto, duplicato, non valido o revocato non consente l'accesso. Disabilitare l'utente o cambiare il suo `tokenHash` in `config/control_users.json` invalida anche le sessioni gia emesse; distribuire il nuovo link attraverso un canale sicuro. Gli accessi a `/control` senza token continuano a richiedere un cookie valido.

I pulsanti sono definiti in `config/controls.json` e gli utenti in `config/control_users.json`. Configurazioni di esempio versionabili sono disponibili come `config/controls.example.json` e `config/control_users.example.json`. Modifiche ai due file sono lette dinamicamente; aggiornali con sostituzione atomica (`file temporaneo` seguito da `mv`) senza riavviare PM2.

Endpoint:

| Metodo | Percorso | Descrizione |
| --- | --- | --- |
| `GET` | `/control` | interfaccia o verifica della sessione |
| `GET` | `/api/control/buttons` | pulsanti pubblici autorizzati |
| `POST` | `/api/control/execute` | esecuzione di un pulsante |

### Generazione token e configurazione utenti

```bash
npm run generate-control-token
```

Il generatore interattivo usa il modulo nativo `readline`. Dopo l'intestazione chiede `Inserisci il nome utente: `: accetta nomi composti come `Mario Rossi`, elimina gli spazi iniziali e finali e ripete la richiesta se il nome e vuoto.

Genera un ID casuale di esattamente 8 caratteri nell'alfabeto `A-Z` e `0-9` usando `crypto.randomInt`. Se `config/control_users.json` e presente nel repository locale, legge gli ID esistenti e ripete la generazione in caso di collisione. Se il file manca procede senza controllo locale; se esiste ma e illeggibile o non valido interrompe con un errore esplicito, senza stampare credenziali. Il controllo fotografa il file al momento della lettura: prima di inserire record prodotti contemporaneamente verificare nuovamente l'unicita degli ID.

Il comando stampa sezioni separate con nome utente, ID, TOKEN completo, TOKEN_HASH SHA-256 completo, link personale e un record JSON pronto da copiare. La generazione del token usa sempre 32 byte casuali crittograficamente sicuri e SHA-256. Il link completo viene stampato su una singola riga senza prefissi:

```text
http://192.168.101.125:3000/control?token=TOKEN_DIMOSTRATIVO_NON_VALIDO
```

Per utilizzare un altro indirizzo, esportare `CONTROL_BASE_URL` nel terminale oppure passarlo al comando:

```bash
CONTROL_BASE_URL=https://gateway.example.com/ npm run generate-control-token
```

Il generatore legge la variabile dall'ambiente del processo, non carica automaticamente `.env` e rimuove gli slash finali prima di aggiungere `/control?token=...`. Il comando npm rimane invariato.

Il record stampato ha questa struttura (hash dimostrativo non utilizzabile):

```json
{
  "id": "K7M2X9B4",
  "name": "Mario Rossi",
  "enabled": true,
  "tokenHash": "HASH_DIMOSTRATIVO_NON_VALIDO",
  "allowedControls": []
}
```

Nell'output reale `id` contiene l'ID casuale, `name` il nome inserito e `tokenHash` l'hash appena generato. Per aggiungere l'utente:

1. Copiare il record completo nella lista `users` di `config/control_users.json`.
2. Inserire in `allowedControls` solo gli identificativi dei pulsanti consentiti, ad esempio `["sbarra_parcheggio"]`. La lista iniziale vuota non autorizza alcun pulsante; non vengono assegnati automaticamente permessi wildcard.
3. Salvare solo l'hash in `tokenHash` e aggiornare il JSON tramite un file temporaneo seguito da `mv`. Le modifiche sono operative senza riavviare PM2.
4. Inviare il link personale attraverso un canale sicuro. Utilizzarlo solo via HTTPS o rete privata protetta/VPN.

Il generatore non modifica alcun file operativo e non salva token o link. Non reindirizzare il suo output verso file o log persistenti: TOKEN e link personale sono credenziali di accesso.

Premere CTRL+C per annullare la richiesta del nome: il generatore chiude `readline`, stampa un messaggio di annullamento ed esce con codice `130` senza generare credenziali. Anche la chiusura dell'input senza nome annulla l'operazione.

La logica di generazione e esportata separatamente dall'interazione: importare lo script non avvia domande e non stampa token. Non vengono introdotte dipendenze npm.

Eseguire `npm test` per tutti i test, inclusi quelli su ID, collisioni, validazione del nome, lettura dei file locali, annullamento, record JSON, hash del token e indirizzo base con o senza slash finale.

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

## Deploy e ripristino versioni

Lo script [deploy.sh](deploy.sh) distribuisce il checkout locale su `root@192.168.101.125`, directory `/opt/MakerGateway/MakerGateway`, e riavvia il processo PM2 `MakerGateway`. Non modifica Nginx o certificati SSL. Richiede `ssh`, `scp` e `rsync` sul computer locale e `rsync` sul server; i percorsi locali sono relativi allo script, non alla directory del terminale.

Prima di un deploy o dopo il cambio di branch/versione, verificare la sintassi e visualizzare la simulazione:

```bash
bash -n deploy.sh
bash deploy.sh --dry-run
```

`--dry-run` verifica i percorsi tramite SSH e mostra con rsync solo le modifiche previste per `public/control/`, comprese le cancellazioni (`*deleting`). Non copia altri componenti, non crea directory, non installa dipendenze e non riavvia PM2. Richiede quindi comunque accesso SSH al server. Per eseguire il deploy, dopo aver esaminato la simulazione:

```bash
bash deploy.sh
```

Anche il deploy normale esegue prima la simulazione. La sincronizzazione `rsync --checksum --delete` e circoscritta esclusivamente a `/opt/MakerGateway/MakerGateway/public/control/`: include file nascosti e sottodirectory ed elimina gli asset non piu presenti nel checkout, ad esempio manifest, worker e icone rimasti dopo un rollback della PWA. Gli slash finali indicano di sincronizzare il contenuto, senza creare un ulteriore livello `control/`. Non collocare dati operativi o file da conservare dentro questa directory, interamente gestita dal deploy.

Prima della sincronizzazione lo script controlla l'esistenza della sorgente, le risorse minime `index.html`, `style.css`, `app.js`, la destinazione assoluta consentita e l'assenza di collegamenti simbolici nei percorsi locali e remoti. Una sorgente mancante, incompleta o una destinazione non sicura interrompe il deploy, senza cancellazioni. Non viene mai usato `--delete` sulla root di MakerGateway, su `config/` o sulla cache delle prenotazioni.

I file operativi `config/controls.json`, `config/control_users.json`, utenti, hash/token e autorizzazioni non sono sovrascritti; sono inizializzati soltanto se assenti. Anche le configurazioni JavaScript gia presenti in `config/` e `cache_sync.txt` vengono preservate (`--ignore-existing`); eventuali migrazioni delle configurazioni operative devono essere effettuate esplicitamente dall'amministratore. `.env` e le credenziali remote non vengono copiati o cancellati. Le configurazioni `*.example.json` restano invece esempi versionati aggiornabili.

Restano attive la copia di server, route, service e script amministrativi, l'installazione delle dipendenze e il riavvio PM2. Qualsiasi errore di trasferimento o sincronizzazione interrompe lo script prima dei passaggi successivi. La pulizia riguarda il filesystem sul server: non svuota eventuali cache o service worker gia presenti nei browser.

`npm test` include test di deploy con SSH/SCP simulati e rsync reale su directory temporanee locali: verificano anteprima senza modifiche, rimozione degli asset obsoleti, preservazione dei dati operativi e rifiuto di percorsi mancanti, incompleti o simbolici. Per questi test serve rsync locale; non contattano la produzione e non eseguono npm/PM2 remoti.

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