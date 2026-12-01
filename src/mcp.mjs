import { spawn } from 'node:child_process';
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync } from 'node:fs';
import { basename, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { z } from 'zod';
import { repository } from './repository.mjs';

const cli = fileURLToPath(new URL('../bin/reprocue.mjs', import.meta.url));
const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const runId = z.string().regex(/^check-[a-z0-9]{6}$/iu);
const argument = z.string().min(1).max(1024).regex(/^[^\u0000-\u001f\u007f]+$/u);
const verdicts = new Set(['verified', 'not-reproduced', 'still-failing', 'regressed', 'inconclusive']);
const statuses = new Set(['passed', 'assertion-failed', 'inconclusive']);

function directory(repo, segments, create = false) {
  let path = repo.root;
  for (const segment of segments) {
    path = join(path, segment);
    if (repo.metadata.some(metadata => path === metadata || path.startsWith(`${metadata}${sep}`))) {
      throw new Error('The evidence directory must be outside Git metadata.');
    }
    const entry = lstatSync(path, { throwIfNoEntry: false });
    if (!entry && create) {
      mkdirSync(path, { recursive: true, mode: 0o700 });
    } else if (!entry?.isDirectory()) {
      throw new Error('Expected an evidence directory inside this repository.');
    }
  }
  return path;
}

function readEvidence(path) {
  const fd = openSync(join(path, 'report.json'), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const file = fstatSync(fd);
    if (!file.isFile() || file.size > 1024 * 1024) {
      throw new Error('The report must be a regular JSON file of up to 1 MiB.');
    }
    const data = Buffer.alloc(file.size);
    if (readSync(fd, data, 0, data.length, 0) !== data.length) {
      throw new Error('The report changed while it was being read.');
    }
    return JSON.parse(data.toString('utf8'));
  } finally {
    closeSync(fd);
  }
}

function clean(value, limit) {
  return typeof value === 'string' ? stripVTControlCharacters(value).slice(0, limit) : '';
}

function revision(side) {
  const commit = typeof side?.commit === 'string' && /^[a-f0-9]{40}$/u.test(side.commit) ? side.commit : null;
  const steps = Array.isArray(side?.steps) ? side.steps.slice(0, 12).map(step => ({
    title: clean(step?.title, 160),
    status: ['passed', 'failed'].includes(step?.status) ? step.status : 'unknown',
    reason: clean(step?.reason, 1500),
  })) : [];
  return {
    commit,
    status: statuses.has(side?.status) ? side.status : 'inconclusive',
    reason: clean(side?.reason, 3000),
    steps,
  };
}

function result(data, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(data) }],
    structuredContent: data,
    ...(isError ? { isError: true } : {}),
  };
}

export function serveRepository(path, allowRun) {
  const repo = repository(path, '--repo must point to a local Git repository.');
  return serveStdio(() => {
    const server = new McpServer({ name: 'reprocue', version });
    let active;
    let failure;

    server.registerTool('reprocue_read_report', {
      description: 'Read the verdict and step results of a saved ReproCue run, or the latest report from the CLI.',
      inputSchema: z.strictObject({ run_id: runId.optional() }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    }, ({ run_id: id }) => {
      if (id && active === id) return result({ state: 'running', run_id: id });
      if (id && failure === id) {
        return result({ state: 'error', run_id: id, message: 'The verifier stopped without a report.' }, true);
      }
      try {
        const segments = id ? ['.reprocue', 'mcp', id] : ['.reprocue'];
        const report = readEvidence(directory(repo, segments));
        if (report?.version !== 1 || !verdicts.has(report.verdict)) {
          return result({ state: 'error', message: 'Expected a version 1 ReproCue report.' }, true);
        }
        return result({
          state: 'complete', run_id: id ?? null,
          verdict: report.verdict, summary: clean(report.summary, 1000), spec: clean(report.spec, 1024),
          base: revision(report.base), head: revision(report.head),
          report_path: [...segments, 'report.html'].join('/'),
        });
      } catch {
        return result({ state: 'error', message: 'No readable ReproCue report exists for this run.' }, true);
      }
    });

    if (allowRun) {
      server.registerTool('reprocue_start_verification', {
        description: 'Start one trusted Playwright comparison in the configured local repository. Poll reprocue_read_report with the returned run_id.',
        inputSchema: z.strictObject({ base: argument, head: argument, spec: argument, project: argument.optional() }),
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
      }, ({ base, head, spec, project }) => {
        if (active) {
          return result({ state: 'busy', run_id: active, message: 'A comparison is already running.' }, true);
        }
        try {
          const output = mkdtempSync(join(directory(repo, ['.reprocue', 'mcp'], true), 'check-'));
          const id = basename(output);
          const args = [cli, 'verify', `--base=${base}`, `--head=${head}`, `--spec=${spec}`, `--output=${output}`];
          if (project) args.push(`--project=${project}`);
          const child = spawn(process.execPath, args, { cwd: repo.root, stdio: 'ignore' });
          active = id;
          child.once('error', () => { failure = id; });
          child.once('close', code => {
            active = undefined;
            if (code === null || code > 2) failure = id;
          });
          return result({ state: 'running', run_id: id });
        } catch {
          return result({ state: 'error', message: 'Could not start verification in the local evidence directory.' }, true);
        }
      });
    }
    return server;
  });
}
