# MakerGateway

Gateway API Node.js/Express riutilizzabile per applicazioni MakerCaputo.

## Avvio

```bash
npm install
cp .env.example .env
npm run dev
```

## Endpoint disponibili

### Health check

`GET /api/health`

Risposta:

```json
{
  "status": "ok",
  "service": "MakerGateway"
}
```

### CumejaBeach

`GET /api/spiaggia/stati?data=10/7/2026`

Il gateway inoltra la richiesta al server DNR configurato tramite `DNR_BASE_URL`.