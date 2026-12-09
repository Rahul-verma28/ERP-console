import { describe, expect, it, vi } from 'vitest';
import { runTracked, JobTally } from '../kernel/jobs';

// The hourly worker must never take the server down: with the database away, a job reports why.
vi.mock('../kernel/db', () => ({
  prisma: {
    jobRun: { createMany: vi.fn().mockRejectedValue(new Error("Can't reach database server at `localhost:5432`")) },
    $executeRaw: vi.fn(),
  },
}));

describe('scheduled jobs', () => {
  it('report a missing database instead of throwing', async () => {
    const run = vi.fn(async () => new JobTally());
    await expect(runTracked('billing', run)).resolves.toMatch(/database/);
    expect(run).not.toHaveBeenCalled();
  });
});
