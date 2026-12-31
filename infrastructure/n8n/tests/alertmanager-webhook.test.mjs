import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const wfPath = path.resolve(process.cwd(), 'infrastructure/n8n/workflows/alertmanager-webhook.json');
const wf = JSON.parse(fs.readFileSync(wfPath, 'utf8'));

const validateNode = wf.nodes.find((n) => n.name === 'Validate Alert Payload');
const normalizeNode = wf.nodes.find((n) => n.name === 'Normalize Alerts');
assert.ok(validateNode, 'Validate Alert Payload node must exist');
assert.ok(normalizeNode, 'Normalize Alerts node must exist');

function runCodeNode(jsCode, items) {
  const $input = {
    all: () => items.map((json) => ({ json })),
    first: () => ({ json: items[0] }),
  };
  const fn = new Function('$input', jsCode);
  return fn($input);
}

function runPipeline(payload) {
  const validated = runCodeNode(validateNode.parameters.jsCode, [{ body: payload }]);
  if (validated[0]?.json?.valid === false) {
    return { valid: false, errors: validated[0].json.errors };
  }
  return runCodeNode(normalizeNode.parameters.jsCode, validated.map((v) => v.json));
}

const baseAlert = (overrides = {}) => ({
  status: 'firing',
  fingerprint: 'fp-123456',
  startsAt: '2026-12-31T13:00:00Z',
  endsAt: '0001-01-01T00:00:00Z',
  labels: {
    alertname: 'ServiceDown',
    severity: 'critical',
    source_service: 'order-service',
    resource_type: 'service',
    resource_name: 'order-service',
    ...(overrides.labels || {}),
  },
  annotations: {
    summary: 'Backend service scrape target is down',
    description: 'Target order-service is down.',
    ...(overrides.annotations || {}),
  },
  ...overrides,
});

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

const tenAlerts = [
  ['ServiceDown', 'critical', 'order-service'],
  ['HighCPUUsage', 'high', 'order-service-588595c7c9-sc87s'],
  ['HighMemoryUsage', 'high', 'payment-service-7987bb8c5f-5gqjm'],
  ['HighHTTPErrorRate', 'high', 'payment-service'],
  ['HighResponseLatency', 'medium', 'auth-service'],
  ['PodRestartDetected', 'medium', 'incident-service'],
  ['DeploymentUnavailable', 'high', 'order-service'],
  ['NodeNotReady', 'critical', 'kubernetes-node'],
  ['NodePressure', 'high', 'kubernetes-node'],
  ['PersistentVolumeNotBound', 'high', 'postgres-data-postgres-0'],
];

for (const [alertname, severity, source_service] of tenAlerts) {
  test(`10-alerts: ${alertname} (${severity})`, () => {
    const res = runPipeline({ alerts: [baseAlert({ labels: { alertname, severity, source_service } })] });
    assert.equal(res.length, 1);
    assert.equal(res[0].json.alertName, alertname);
    assert.equal(res[0].json.severity, severity);
    assert.equal(res[0].json.sourceService, source_service);
    assert.equal(res[0].json.status, 'firing');
  });
}

test('valid resolved alert', () => {
  const res = runPipeline({
    alerts: [baseAlert({ status: 'resolved', endsAt: '2026-12-31T13:05:00Z' })],
  });
  assert.equal(res[0].json.status, 'resolved');
  assert.equal(res[0].json.endsAt, '2026-12-31T13:05:00.000Z');
});

test('multiple alerts in single payload', () => {
  const res = runPipeline({
    alerts: [
      baseAlert({ fingerprint: 'fp-1' }),
      baseAlert({ fingerprint: 'fp-2', labels: { alertname: 'HighHTTPErrorRate', severity: 'high', source_service: 'payment-service' } }),
    ],
  });
  assert.equal(res.length, 2);
});

test('legacy service label works', () => {
  const a = baseAlert();
  delete a.labels.source_service;
  a.labels.service = 'legacy-svc';
  const res = runPipeline({ alerts: [a] });
  assert.equal(res[0].json.sourceService, 'legacy-svc');
});

test('source_service takes precedence over legacy service', () => {
  const res = runPipeline({
    alerts: [baseAlert({ labels: { alertname: 'ServiceDown', severity: 'critical', source_service: 'preferred-svc', service: 'legacy-svc' } })],
  });
  assert.equal(res[0].json.sourceService, 'preferred-svc');
});

test('missing service labels is rejected', () => {
  const a = baseAlert();
  delete a.labels.source_service;
  const res = runPipeline({ alerts: [a] });
  assert.equal(res.valid, false);
});

test('missing fingerprint is rejected', () => {
  const res = runPipeline({ alerts: [baseAlert({ fingerprint: '' })] });
  assert.equal(res.valid, false);
});

test('missing required annotations is rejected', () => {
  const a = baseAlert();
  delete a.annotations.summary;
  const res = runPipeline({ alerts: [a] });
  assert.equal(res.valid, false);
});

test('invalid severity is rejected', () => {
  const res = runPipeline({ alerts: [baseAlert({ labels: { alertname: 'ServiceDown', severity: 'urgent', source_service: 'order-service' } })] });
  assert.equal(res.valid, false);
});

test('invalid status is rejected', () => {
  const res = runPipeline({ alerts: [baseAlert({ status: 'pending' })] });
  assert.equal(res.valid, false);
});

test('empty or malformed alerts array is rejected', () => {
  assert.equal(runPipeline({ alerts: [] }).valid, false);
  assert.equal(runPipeline({}).valid, false);
});

test('invalid timestamp is rejected', () => {
  const res = runPipeline({ alerts: [baseAlert({ startsAt: 'not-a-date' })] });
  assert.equal(res.valid, false);
});

test('resolved endsAt earlier than startsAt is rejected', () => {
  const res = runPipeline({ alerts: [baseAlert({ status: 'resolved', startsAt: '2026-12-31T13:10:00Z', endsAt: '2026-12-31T13:05:00Z' })] });
  assert.equal(res.valid, false);
});

test('field length boundaries (sourceService > 100 chars is rejected)', () => {
  const res = runPipeline({ alerts: [baseAlert({ labels: { alertname: 'ServiceDown', severity: 'critical', source_service: 'a'.repeat(101) } })] });
  assert.equal(res.valid, false);
});

let passed = 0;
let failed = 0;
for (const t of tests) {
  try {
    t.fn();
    passed++;
  } catch (err) {
    failed++;
    console.error(`FAIL: ${t.name} -> ${err.message}`);
  }
}

console.log(`TOTAL=${tests.length} PASSED=${passed} FAILED=${failed}`);
if (failed > 0) process.exit(1);
