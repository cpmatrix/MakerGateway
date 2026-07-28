# Architecture

## Indice

- [Panoramica](#panoramica)
- [Componenti](#componenti)
- [Struttura delle cartelle](#struttura-delle-cartelle)
- [Routing HTTP](#routing-http)
- [Flusso delle richieste](#flusso-delle-richieste)
- [Services](#services)
- [Middleware](#middleware)
- [Configurazione](#configurazione)
- [Logging](#logging)

## Panoramica

MakerGateway e una applicazione Express a processo singolo. Il server espone due endpoint API e una directory statica per la web app `cumejabeach`.

Nel repository attuale il backend e usato per separare la logica server-side dalle applicazioni client. In particolare, l'implementazione presente mostra un caso concreto di integrazione verso un sistema esterno esistente, DNR. Non risultano invece implementate nel codice logiche applicative ulteriori o comunicazioni verso dispositivi esterni.

```text
Client HTTP
    |
    v
MakerGateway (Express)
    |-- /api/health ----------> risposta locale JSON
    |-- /api/spiaggia/stati --> chiamata DNR via Axios
    |
    '-- /apps/cumejabeach ---> file statici da APPS_ROOT
```

## Componenti

| Componente | Ruolo |
| --- | --- |
| `server.js` | bootstrap dell'app Express, middleware globali, mount route e static hosting |
| `routes/health.routes.js` | endpoint di health check |
| `routes/spiaggia.routes.js` | endpoint API per la richiesta a DNR |
| `services/dnr.service.js` | integrazione HTTP verso il sistema DNR |
| `config/app.config.js` | configurazione di porta, base URL DNR e timeout |

## Struttura delle cartelle

```text
config/
routes/
services/
```

Dettaglio:

- `config/`: parametri applicativi centralizzati
- `routes/`: definizione degli endpoint Express
- `services/`: chiamate verso sistemi esterni

## Routing HTTP

Routing effettivamente implementato:

| Metodo | Percorso | Gestione |
| --- | --- | --- |
| `GET` | `/api/health` | [routes/health.routes.js](routes/health.routes.js) |
| `GET` | `/api/spiaggia/stati` | [routes/spiaggia.routes.js](routes/spiaggia.routes.js) |
| `GET` | `/apps/cumejabeach/*` | [server.js](server.js) |

Il mount delle route avviene in [server.js](server.js):

- `/api/health`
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

### Risorse statiche Flutter

```text
GET /apps/cumejabeach/...
    -> express.static(APPS_ROOT/cumejabeach)
    -> per i path non risolti: invio di index.html
```

## Services

Il repository contiene un solo service applicativo: [services/dnr.service.js](services/dnr.service.js).

Responsabilita:

- costruzione dell'URL dell'endpoint DNR
- esecuzione della richiesta HTTP con Axios
- applicazione del timeout configurato
- ritorno del payload senza trasformazioni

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
| `APPS_ROOT` | [server.js](server.js) | `/opt/apps` |

## Logging

Logging osservabile nel codice:

- log di avvio del server con la porta in ascolto
- log della URL DNR invocata con il parametro `data`