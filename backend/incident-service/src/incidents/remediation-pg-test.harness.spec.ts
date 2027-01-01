import {
  createConcurrencyBarrier,
  createRemediationPgTestDataSource,
  createSyntheticEvidence,
  loadRemediationPgTestConfig,
} from '../../test/remediation-pg-test.harness';

describe('Remediation PostgreSQL Test Harness Safety', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('rejects missing REMEDIATION_PG_TEST_ENABLED opt-in', () => {
    delete process.env.REMEDIATION_PG_TEST_ENABLED;
    expect(() => loadRemediationPgTestConfig()).toThrow(
      'REMEDIATION_PG_TEST_ENABLED=true',
    );
  });

  it('rejects explicit config bypass when opt-in is missing', () => {
    delete process.env.REMEDIATION_PG_TEST_ENABLED;
    expect(() =>
      createRemediationPgTestDataSource({
        host: '127.0.0.1',
        port: 5439,
        username: 'remediation_test',
        password: 'pw',
        database: 'incident_remediation_test',
      }),
    ).toThrow('REMEDIATION_PG_TEST_ENABLED=true');
  });

  it('rejects invalid host, database, username, and port', () => {
    process.env.REMEDIATION_PG_TEST_ENABLED = 'true';
    const base = {
      host: '127.0.0.1',
      port: 5439,
      username: 'remediation_test',
      password: 'pw',
      database: 'incident_remediation_test',
    };

    expect(() =>
      createRemediationPgTestDataSource({ ...base, host: '10.0.0.1' }),
    ).toThrow("host must be '127.0.0.1'");
    expect(() =>
      createRemediationPgTestDataSource({
        ...base,
        database: 'incident_management_db',
      }),
    ).toThrow("database must be 'incident_remediation_test'");
    expect(() =>
      createRemediationPgTestDataSource({ ...base, username: 'postgres' }),
    ).toThrow("username must be 'remediation_test'");
    expect(() =>
      createRemediationPgTestDataSource({ ...base, port: 0 }),
    ).toThrow('Invalid REMEDIATION_TEST_DB_PORT');
  });

  it('generates complete healthy peer evidence for non-target services', () => {
    const orderEvidence = createSyntheticEvidence({
      targetService: 'order-service',
    });
    expect(orderEvidence.deploymentName).toBe('order-service');
    expect(Object.keys(orderEvidence.peerServices).sort()).toEqual([
      'auth-service',
      'incident-service',
      'payment-service',
    ]);

    const authEvidence = createSyntheticEvidence({
      targetService: 'auth-service',
    });
    expect(authEvidence.deploymentName).toBe('auth-service');
    expect(Object.keys(authEvidence.peerServices).sort()).toEqual([
      'incident-service',
      'order-service',
      'payment-service',
    ]);
  });

  it('releases concurrency barrier when all participants arrive and times out otherwise', async () => {
    const barrier = createConcurrencyBarrier(2, 500);
    await expect(Promise.all([barrier(), barrier()])).resolves.toEqual([
      undefined,
      undefined,
    ]);

    const timedOutBarrier = createConcurrencyBarrier(2, 20);
    await expect(timedOutBarrier()).rejects.toThrow(
      'Concurrency barrier timed out',
    );
  });
});
