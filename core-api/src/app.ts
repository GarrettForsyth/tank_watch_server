/*******************************************************************************
 * Filename: app.ts
 * Project: Tank Watch (Server)
 * Author: Garrett Forsyth
 * Date: May 6th 2026
 * Description: Entry point of the appliation.
 *
 * Creates the express app, sets the middlware, routes, and error handler.
 ******************************************************************************/
import express from 'express';
import { authenticate } from './middleware/authenticate'
import { errorHandler } from './middleware/errorHandler';
import { DeviceRepository } from './repositories/DeviceRepository';
import { SensorRepository } from './repositories/SensorRepository';
import { NotificationRepository } from './repositories/NotificationRepository';
import { TankRepository } from './repositories/TankRepository';
import { createDevicesRouter } from './routes/devices';
import { createSensorsRouter } from './routes/sensors';
import { createNotificationsRouter } from './routes/notifications';
import { createInternalRouter } from './routes/internal';
import { db } from './db';
import { sql } from 'drizzle-orm';

const deviceRepository = new DeviceRepository();
const sensorRepository = new SensorRepository();
const notificationRepository = new NotificationRepository();
const tankRepository = new TankRepository();

export const app = express();

// Docker healthcheck. Before authenticate; also checks SQLite answers a query.
app.get('/health', (_req, res) => {
  try {
    db.get(sql`select 1`);
    res.json({ status: 'ok' });
  } catch (error) {
    console.error('[health] SQLite check failed:', error);
    res.status(503).json({ status: 'unavailable' });
  }
});

app.use(authenticate);
app.use(express.json());
app.use('/devices/', createDevicesRouter(deviceRepository));
app.use('/sensors/', createSensorsRouter(sensorRepository, deviceRepository, tankRepository));
app.use('/notifications/', createNotificationsRouter(notificationRepository));
app.use('/internal/', createInternalRouter(sensorRepository));
app.use(errorHandler);
