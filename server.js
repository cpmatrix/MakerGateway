require('dotenv').config();

const path = require('path');
const express = require('express');
const cors = require('cors');

const appConfig = require('./config/app.config');
const healthRoutes = require('./routes/health.routes');
const openParkingBarrierRoutes = require('./routes/openParkingBarrier.routes');
const parkingRoutes = require('./routes/parking.routes');
const spiaggiaRoutes = require('./routes/spiaggia.routes');
const controlRoutes = require('./routes/control.routes');

const app = express();
const appsRoot = process.env.APPS_ROOT || '/opt/apps';

app.use(cors());
app.use(express.json());
app.use('/apps/cumejabeach', express.static(path.join(appsRoot, 'cumejabeach')));

app.use('/api/health', healthRoutes);
app.use('/api/open_parking_barrier', openParkingBarrierRoutes);
app.use('/api/parking_code_verification', parkingRoutes);
app.use('/api/spiaggia', spiaggiaRoutes);
app.use(controlRoutes);

app.get('/apps/cumejabeach/*', (req, res) => {
  res.sendFile(path.join(appsRoot, 'cumejabeach', 'index.html'));
});

app.listen(appConfig.port, () => {
  console.log(`MakerGateway listening on port ${appConfig.port}`);
});