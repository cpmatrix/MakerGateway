# MakerGateway

MakerGateway e una applicazione Node.js basata su Express che espone API HTTP utilizzate dalle applicazioni della suite MakerCaputo e pubblica staticamente la web app `cumejabeach` dal filesystem locale.

## Indice

- [Descrizione](#descrizione)
- [Installazione](#installazione)
- [Avvio](#avvio)
- [Variabili d'ambiente](#variabili-dambiente)
- [Struttura del repository](#struttura-del-repository)
- [API disponibili](#api-disponibili)
- [Risorse statiche](#risorse-statiche)
- [Documentazione correlata](#documentazione-correlata)

## Descrizione

Il repository implementa:

- un server Express in [server.js](server.js)
- un endpoint di health check su `/api/health`
- un endpoint su `/api/spiaggia/stati` che inoltra una richiesta al sistema DNR
- la pubblicazione statica della directory `cumejabeach` sotto `/apps/cumejabeach`

Scopo del progetto:

- esporre API HTTP a supporto delle applicazioni MakerCaputo
- recuperare dati da sistemi esistenti tramite servizi backend dedicati
- mantenere separata la logica di backend dalle applicazioni client

Nel codice attuale e implementato il recupero dati da DNR; eventuali logiche applicative aggiuntive o comunicazioni con dispositivi esterni non risultano presenti nel repository corrente.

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
| `APPS_ROOT` | `/opt/apps` | directory root delle risorse statiche |

## Struttura del repository

```text
MakerGatway/
|- config/
|  '- app.config.js
|- routes/
|  |- health.routes.js
|  '- spiaggia.routes.js
|- services/
|  '- dnr.service.js
|- .env.example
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