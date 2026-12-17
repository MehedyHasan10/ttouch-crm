import { Router } from 'express';
import { prisma } from '../config/prisma';
import { authenticate } from '../middlewares/authenticate';
import { authRoutes } from './auth.routes';
import { mainRoutes } from './main.routes';
import { customerRoutes } from './customer.routes';
import { saleRoutes } from './sale.routes';
import { issueRoutes } from './issue.routes';
import { importRoutes } from './import.routes';
import { dashboardRoutes, reportRoutes } from './report.routes';
import { auditRoutes, metaRoutes, roleRoutes, settingsRoutes, userRoutes } from './admin.routes';

/** Mounted at /api/v1. */
export function buildApiRouter(): Router {
  const api = Router();

  api.get('/health', async (_req, res) => {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  api.use('/auth', authRoutes);

  // Everything below requires a valid session.
  api.use(authenticate);
  api.use('/dashboard', dashboardRoutes);
  api.use('/main-records', mainRoutes);
  api.use('/customers', customerRoutes);
  api.use('/sales', saleRoutes);
  api.use('/issues', issueRoutes);
  api.use('/imports', importRoutes);
  api.use('/reports', reportRoutes);
  api.use('/users', userRoutes);
  api.use('/roles', roleRoutes);
  api.use('/audit-logs', auditRoutes);
  api.use('/settings', settingsRoutes);
  api.use('/meta', metaRoutes);

  return api;
}
