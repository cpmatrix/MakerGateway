require('dotenv').config();

const express = require('express');
const cors = require('cors');

const appConfig = require('./config/app.config');
const healthRoutes = require('./routes/health.routes');
const spiaggiaRoutes = require('./routes/spiaggia.routes');

const app = express();

app.use(cors());
app.use(express.json());

app.use('/api/health', healthRoutes);
app.use('/api/spiaggia', spiaggiaRoutes);

app.listen(appConfig.port, () => {
  console.log(`MakerGateway listening on port ${appConfig.port}`);
});