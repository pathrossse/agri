import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import path from 'path';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env';
import { checkDatabaseConnection } from './config/db';
import { openApiSpec } from './config/swagger';
import { errorHandler, notFoundHandler } from './middleware/error.middleware';
import { globalRateLimiter } from './middleware/rateLimit.middleware';
import { authenticate } from './middleware/auth.middleware';

import authRoutes from './routes/auth.routes';
import farmersRoutes from './routes/farmers.routes';
import fieldsRoutes from './routes/fields.routes';
import equipmentRoutes from './routes/equipment.routes';
import operatorsRoutes from './routes/operators.routes';
import bookingsRoutes from './routes/bookings.routes';
import schedulingRoutes from './routes/scheduling.routes';
import jobsRoutes from './routes/jobs.routes';
import fuelRoutes from './routes/fuel.routes';
import toolRentalsRoutes from './routes/toolRentals.routes';
import invoicesRoutes from './routes/invoices.routes';
import paymentsRoutes from './routes/payments.routes';
import maintenanceRoutes from './routes/maintenance.routes';
import inventoryRoutes from './routes/inventory.routes';
import notificationsRoutes from './routes/notifications.routes';
import dashboardRoutes from './routes/dashboard.routes';
import reportsRoutes from './routes/reports.routes';
import subsidiesRoutes from './routes/subsidies.routes';
import chatRoutes from './routes/chat.routes';
import customerRoutes from './routes/customer.routes';

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || env.corsOriginList.includes(origin) || env.NODE_ENV === 'development') {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    credentials: true,
  }),
);
app.use(globalRateLimiter);
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
if (env.NODE_ENV !== 'test') {
  app.use(morgan('short'));
}

app.get('/health', async (_req, res) => {
  const connected = await checkDatabaseConnection();
  if (connected) {
    return res.json({
      success: true,
      service: env.APP_NAME,
      database: 'connected (local PostgreSQL via pg)',
      timestamp: new Date().toISOString(),
    });
  }
  return res.status(503).json({
    success: false,
    service: env.APP_NAME,
    database: 'disconnected',
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/docs.json', (_req, res) => res.json(openApiSpec));
app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

app.use(
  '/uploads',
  authenticate,
  express.static(path.resolve(env.UPLOAD_DIR), { dotfiles: 'deny', index: false }),
);

app.use('/api/auth', authRoutes);
app.use('/api/farmers', farmersRoutes);
app.use('/api/fields', fieldsRoutes);
app.use('/api/equipment', equipmentRoutes);
app.use('/api/operators', operatorsRoutes);
app.use('/api/bookings', bookingsRoutes);
app.use('/api/scheduling', schedulingRoutes);
app.use('/api/jobs', jobsRoutes);
app.use('/api/fuel', fuelRoutes);
app.use('/api/tool-rentals', toolRentalsRoutes);
app.use('/api/invoices', invoicesRoutes);
app.use('/api/payments', paymentsRoutes);
app.use('/api/maintenance', maintenanceRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/subsidies', subsidiesRoutes);
app.use('/api/customer/chat', chatRoutes);
app.use('/api/customer', customerRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
