import { describe, expect, it } from 'vitest';
import { HscApiError } from '../api/contract';

describe('HscApiError', () => {
  it('sets Error name, message, and structured metadata flags', () => {
    const err = new HscApiError({
      message: 'Revision conflict',
      status: 409,
      code: 'REVISION_CONFLICT',
      endpoint: '/api/v1/chips',
      isConflict: true,
    });

    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(HscApiError);
    expect(err.name).toBe('HscApiError');
    expect(err.message).toBe('Revision conflict');
    expect(err.status).toBe(409);
    expect(err.code).toBe('REVISION_CONFLICT');
    expect(err.endpoint).toBe('/api/v1/chips');
    expect(err.isConflict).toBe(true);
    expect(err.isOffline).toBe(false);
  });
});
