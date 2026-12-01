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
| `CONTROL_BASE_URL` | `https://192.168.101.125` | indirizzo base per i link personali stampati dal generatore token |

## Universal Remote

MakerGateway espone il telecomando universale e la relativa PWA su `GET /control`. La schermata iniziale e pubblica ma non contiene nomi utente o pulsanti autorizzati: le API richiedono sempre la sessione. L'accesso iniziale usa un link personale nel formato `/control?token=TOKEN_PERSONALE`; dopo la verifica il token viene sostituito da un cookie HttpOnly e rimosso dall'URL. L'applicazione non scrive token nei propri log.

I pulsanti sono definiti in `config/controls.json` e gli utenti in `config/control_users.json`. Configurazioni di esempio versionabili sono disponibili come `config/controls.example.json` e `config/control_users.example.json`. Modifiche ai due file sono lette dinamicamente; aggiornali con sostituzione atomica (`file temporaneo` seguito da `mv`) senza riavviare PM2.

Endpoint:

| Metodo | Percorso | Descrizione |
| --- | --- | --- |
| `GET` | `/control` | interfaccia o verifica della sessione |
| `POST` | `/control/activate` | attivazione dell'app installata con link personale e protezione CSRF |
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
https://192.168.101.125/control?token=TOKEN_DIMOSTRATIVO_NON_VALIDO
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

### Installazione PWA su iPhone e Android

Accedere a `https://192.168.101.125/control` sulla rete locale o tramite VPN. Manifest, icone PNG locali (180, 192 e 512 pixel), CSS, JavaScript e service worker sono pubblicati sotto `/control/`, senza CDN. L'icona e un telecomando generico, senza loghi Cumeja Beach.

- **iPhone:** aprire il portale in Safari, premere **Condividi**, scegliere **Aggiungi alla schermata Home** e confermare. Avviare MakerGateway dalla Home.
- **Android:** premere **Installa applicazione** e confermare il dialogo del browser quando disponibile. In alternativa usare **Installa applicazione** o **Aggiungi alla schermata Home** nel menu del browser.
- Il pulsante di installazione mostra istruzioni solo dopo una pressione; e nascosto in modalita standalone. La disponibilita dell'installazione dipende da browser, versione del sistema operativo e criteri del browser. Non viene forzata alcuna richiesta automatica.
- Layout e messaggi rispettano le safe area anche in orizzontale. La verifica finale di notch, Dynamic Island e barra Home richiede dispositivi fisici.

### Attivazione e riattivazione dell'app installata

iOS puo isolare i cookie dell'app Home da quelli di Safari: non presumere che l'installazione trasferisca la sessione. Se appare **Attiva o riattiva l'applicazione**, incollare il link personale completo e premere **Attiva applicazione**. Il link deve riferirsi alla stessa origine (protocollo, host, porta) e al percorso `/control` del portale aperto; per vecchi link HTTP generare/distribuire un link con la corretta base HTTPS.

Il client e il server validano il link. Il client lo invia con POST same-origin a `/control/activate`, non naviga all'URL incollato e svuota immediatamente il campo. Il server riutilizza verifica dell'hash, controllo dell'utente abilitato e creazione della sessione esistenti. Il token non viene salvato in localStorage, sessionStorage, manifest, service worker o cache. `start_url` resta sempre `/control`, senza token.

I cookie conservano `HttpOnly`, `SameSite=Strict`, scadenza configurata da `CONTROL_SESSION_TTL_MS` (default un'ora) e `Secure` su HTTPS. Le sessioni restano in memoria nel processo Node: scadenza, riavvio di PM2 o rimozione dei dati del sito richiedono la riattivazione. Utenti disabilitati e autorizzazioni revocate sono verificati nuovamente lato server a ogni comando. Un `401` durante l'uso riapre la schermata di attivazione senza ripetere il comando.

### HTTPS e Nginx

Non sono richiesti nuovi percorsi Nginx oltre ai proxy esistenti `/control` (inclusi i sottopercorsi) e `/api/`. Verificare che il proxy mantenga `Host` e imposti/sovrascriva `X-Forwarded-Proto` con lo schema effettivo: MakerGateway lo usa per i cookie Secure e per il controllo Origin/CSRF. La porta 3000 non deve essere esposta a client non fidati che potrebbero falsificare gli header del proxy. Non e stato abilitato globalmente `trust proxy`.

Il certificato HTTPS deve essere valido per l'IP `192.168.101.125` e attendibile su ogni smartphone; per una CA privata installare la CA e abilitarne l'attendibilita, anche esplicitamente su iOS se richiesto. Ignorare un avviso del certificato non garantisce il funzionamento di service worker o installazione PWA. HTTP su IP privato non e un contesto sicuro per queste funzionalita.

Non registrare query dei link personali nei log di accesso del reverse proxy e non abilitare logging dei body di attivazione. Questa configurazione infrastrutturale va verificata dall'amministratore; lo script di deploy non modifica Nginx.

### Offline, cache e aggiornamenti

Il service worker `/control/sw.js` e limitato allo scope `/control` (senza slash finale per includere lo start URL). Usa una lista chiusa di sole risorse pubbliche: CSS, JavaScript, manifest, icone e pagina offline generica. Le navigazioni `/control` senza query sono esclusivamente di rete, con fallback alla pagina offline; il documento del telecomando non viene mai memorizzato dal worker.

API, elenchi pulsanti, dati personali, attivazioni, link con query/token e POST non vengono intercettati o salvati. Le risposte autenticate hanno `Cache-Control: no-store`; non esistono code offline, background sync o tentativi automatici di ripetizione dei comandi.

Senza rete appare **MakerGateway non raggiungibile. Verificare la connessione di rete.** e i comandi vengono rimossi. **Riprova connessione** oppure il ritorno online aggiorna solo l'elenco pulsanti, mai un comando. Se la connessione cade dopo una pressione, l'esito fisico puo restare sconosciuto: verificare prima di premere nuovamente. Senza sensore un successo indica accettazione HTTP, non prova dell'apertura fisica.

Le risorse statiche usano rete prima della cache e header di rivalidazione; il worker viene verificato senza cache HTTP. Incrementare la versione `CACHE_NAME` in `public/control/sw.js` a ogni release dell'interfaccia. Il nuovo worker elimina solo le vecchie cache del modulo e mostra **Aggiornamento disponibile: ricarica** nelle pagine gia controllate, senza ricaricarle automaticamente o interrompere comandi in corso. Chiudere e riaprire l'app online o usare il pulsante per aggiornare. L'HTML viene sempre richiesto alla rete. iOS puo eliminare cache e sessioni per propria gestione dello spazio: riaprire online e riattivare se necessario.

### Deploy e verifica su dispositivi

Eseguire manualmente `./deploy.sh` dal repository per distribuire anche manifest, worker, pagina offline e icone. I file `config/controls.json` e `config/control_users.json` gia esistenti sul server non sono sovrascritti. Il riavvio PM2 previsto dal deploy invalida le sessioni in memoria. Non modificare la configurazione Nginx salvo un problema verificato con i percorsi o gli header descritti sopra.

Prima dell'uso operativo verificare su iPhone e Android fisici: attendibilita HTTPS, icona e avvio standalone, installazione guidata, attivazione con cookie separati, riapertura entro/dopo scadenza, revoca utente, rotazione schermo e safe area, perdita rete e aggiornamento della PWA. I test automatici usano configurazioni temporanee e mock, senza aperture reali.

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