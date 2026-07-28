# API Reference

## Indice

- [Panoramica](#panoramica)
- [GET /api/health](#get-apihealth)
- [GET /api/spiaggia/stati](#get-apispiaggiastati)
- [Note sul payload DNR](#note-sul-payload-dnr)

## Panoramica

Le API effettivamente implementate nel repository sono due:

| Metodo | Percorso | Descrizione |
| --- | --- | --- |
| `GET` | `/api/health` | health check locale del gateway |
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