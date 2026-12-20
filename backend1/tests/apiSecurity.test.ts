import request from 'supertest';
import { describe, expect, it } from 'vitest';
import app from '../src/app';

describe('API Security & Contract Tests', () => {
  it('exposes OpenAPI JSON spec at /api/docs.json', async () => {
    const res = await request(app).get('/api/docs.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.0.3');
    expect(res.body.paths['/api/bookings']).toBeDefined();
    expect(res.body.paths['/api/scheduling/allocate']).toBeDefined();
    expect(res.body.paths['/api/subsidies']).toBeDefined();
  });

  it('returns structured 404 JSON for unknown routes', async () => {
    const res = await request(app).get('/api/non-existent-endpoint');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });

  it('checks chat messages before calling the AI', async () => {
    const res = await request(app).post('/api/customer/chat').send({ messages: [] });
    expect(res.status).toBe(400);
  });

  it('rejects unauthenticated requests to protected APIs with 401', async () => {
    const protectedEndpoints = [
      '/api/farmers',
      '/api/equipment',
      '/api/bookings',
      '/api/scheduling/calendar',
      '/api/jobs',
      '/api/invoices',
      '/api/payments',
      '/api/dashboard/stats',
      '/api/subsidies',
    ];

    for (const endpoint of protectedEndpoints) {
      const res = await request(app).get(endpoint);
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    }
  });

  it('rejects unauthenticated deletes with 401', async () => {
    for (const path of ['farmers', 'fields', 'equipment', 'operators', 'inventory']) {
      const res = await request(app).delete(`/api/${path}/00000000-0000-0000-0000-000000000000`);
      expect(res.status).toBe(401);
    }
  });

  it('validates login request payload and returns 400 for missing fields', async () => {
    const res = await request(app).post('/api/auth/login').send({ username: '' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toBe('Validation failed');
  });

  it('protects local /uploads files behind authentication', async () => {
    const res = await request(app).get('/uploads/invoices/INV-2026-0001.pdf');
    expect(res.status).toBe(401);
  });
});
