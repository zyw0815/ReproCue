import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const cli = fileURLToPath(new URL('../bin/reprocue.mjs', import.meta.url));

async function connect(t, repo, ...flags) {
  const client = new Client({ name: 'reprocue-test', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [cli, 'mcp', '--repo', repo, ...flags],
    env: process.env.PLAYWRIGHT_BROWSERS_PATH
      ? { PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH }
      : undefined,
  });
  t.after(() => client.close());
  await client.connect(transport);
  return client;
}

test('reads a saved verdict over stdio in read-only mode', async t => {
  const repo = mkdtempSync(join(tmpdir(), 'reprocue-mcp-'));
  t.after(() => rmSync(repo, { force: true, recursive: true }));
  execFileSync('git', ['init', '-q'], { cwd: repo });
  const output = join(repo, '.reprocue');
  mkdirSync(output);
  const path = join(output, 'report.json');
  writeFileSync(path, JSON.stringify({
    version: 1, verdict: 'verified', spec: 'tests/retry.spec.mjs',
    base: { status: 'assertion-failed', commit: 'a'.repeat(40), steps: [{ title: 'Retry', status: 'failed', reason: 'Expected retry button' }] },
    head: { status: 'passed', commit: 'b'.repeat(40) },
  }));
  const client = await connect(t, repo);
  assert.deepEqual((await client.listTools()).tools.map(tool => tool.name), ['reprocue_read_report']);
  const saved = await client.callTool({ name: 'reprocue_read_report', arguments: {} });
  assert.equal(saved.structuredContent.verdict, 'verified');
  assert.equal(saved.structuredContent.base.steps[0].reason, 'Expected retry button');
  assert.equal(saved.structuredContent.report_path, '.reprocue/report.html');

  rmSync(path);
  const outside = join(repo, 'outside.json');
  writeFileSync(outside, '{"version":1,"verdict":"verified"}');
  symlinkSync(outside, path);
  const linked = await client.callTool({ name: 'reprocue_read_report', arguments: {} });
  assert.equal(linked.isError, true);
});

test('starts and reads a real browser comparison over stdio', { skip: !process.env.REPROCUE_MCP_DEMO, timeout: 120_000 }, async t => {
  const client = await connect(t, process.env.REPROCUE_MCP_DEMO, '--allow-run');
  assert.ok((await client.listTools()).tools.some(tool => tool.name === 'reprocue_start_verification'));
  const request = {
    name: 'reprocue_start_verification',
    arguments: { base: 'before-fix', head: 'after-fix', spec: 'tests/retry.spec.mjs' },
  };
  const started = await client.callTool(request);
  assert.equal(started.structuredContent.state, 'running');
  const { run_id } = started.structuredContent;
  const busy = await client.callTool(request);
  assert.equal(busy.structuredContent.state, 'busy');
  assert.equal(busy.structuredContent.run_id, run_id);
  const deadline = Date.now() + 110_000;
  let snapshot;
  do {
    snapshot = (await client.callTool({ name: 'reprocue_read_report', arguments: { run_id } })).structuredContent;
    if (snapshot.state !== 'running') break;
    await setTimeout(200);
  } while (Date.now() < deadline);
  assert.equal(snapshot.state, 'complete', JSON.stringify(snapshot));
  assert.equal(snapshot.verdict, 'verified', JSON.stringify(snapshot));
  assert.equal(snapshot.base.status, 'assertion-failed');
  assert.equal(snapshot.head.status, 'passed');
  assert.match(snapshot.base.reason, /Upload failed\. Try again/u);
  assert.ok(snapshot.base.steps.some(step => step.status === 'failed'));
  assert.ok(snapshot.head.steps.some(step => step.title === 'Retry the upload' && step.status === 'passed'));
});
