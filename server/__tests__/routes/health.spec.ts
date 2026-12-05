// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';

vi.mock('../../db', () => ({
  default: {
    $queryRaw: vi.fn(),
  },
}));

import prisma from '../../db';
import { app } from '../../app';

const queryRaw = vi.mocked(prisma.$queryRaw);

describe('GET /health', () => {
  beforeEach(() => {
    queryRaw.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('資料庫可連線時回 200 與 status ok', async () => {
    queryRaw.mockResolvedValue([{ 1: 1 }]);

    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it('資料庫無法連線時回 503，且回應不含錯誤細節', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    queryRaw.mockRejectedValue(new Error("Can't reach database server at db.internal:3306"));

    const res = await request(app).get('/health');

    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: 'error' });
    expect(res.text).not.toContain('db.internal');
    expect(errorSpy).toHaveBeenCalledWith('[health] database check failed', expect.any(Error));
  });
});
