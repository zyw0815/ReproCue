const { realpathSync } = require('node:fs');
const { join } = require('node:path');
const { stripVTControlCharacters } = require('node:util');
const { pngAttachment, readPng } = require('./checkpoint.cjs');

const stepLimit = 12;
const imageLimit = 768 * 1024;
const attachmentName = 'reprocue-step';
const stepId = /^\d{1,8}-\d{1,8}-\d{1,2}$/u;

function captureSteps(steps, scenario, artifacts) {
  const result = [];
  const occurrences = new Map();
  function visit(items) {
    for (const step of items) {
      if (result.length >= stepLimit) return;
      const { file, line, column } = step.location ?? {};
      if (step.category === 'test.step' && file === scenario
          && Number.isInteger(line) && Number.isInteger(column)) {
        const source = `${line}-${column}`;
        const occurrence = (occurrences.get(source) ?? 0) + 1;
        occurrences.set(source, occurrence);
        result.push({
          id: `${source}-${occurrence}`,
          title: stripVTControlCharacters(step.title).slice(0, 160),
          status: step.error ? 'failed' : 'passed',
          reason: step.error ? stripVTControlCharacters(step.error.message ?? step.error.value ?? '').slice(0, 1500) : '',
          image: pngAttachment(step.attachments, artifacts, attachmentName, imageLimit),
        });
      }
      visit(step.steps);
    }
  }
  visit(steps);
  return result;
}

function normalizeSteps(input) {
  if (!Array.isArray(input)) return [];
  const seen = new Set();
  const steps = [];
  for (const step of input.slice(0, stepLimit)) {
    if (!step || typeof step.id !== 'string' || !stepId.test(step.id) || seen.has(step.id)
        || typeof step.title !== 'string' || !['passed', 'failed'].includes(step.status)) {
      continue;
    }
    seen.add(step.id);
    steps.push({
      id: step.id,
      title: step.title.slice(0, 160),
      status: step.status,
      reason: typeof step.reason === 'string' ? step.reason.slice(0, 1500) : '',
      checkpoint: step.checkpoint === true,
    });
  }
  return steps;
}

const filename = id => `step-${id}.png`;

function loadStepImages(report, root) {
  const images = { base: new Map(), head: new Map() };
  if (typeof report.run !== 'string' || !/^run-[a-z0-9]+$/iu.test(report.run)) return images;
  const directory = realpathSync(root);
  for (const side of ['base', 'head']) {
    const steps = normalizeSteps(report[side]?.steps).filter(step => step.checkpoint);
    if (!steps.length) continue;
    const evidence = join(directory, report.run, side);
    try {
      if (realpathSync(evidence) !== evidence) continue;
    } catch {
      continue;
    }
    for (const step of steps) {
      const data = readPng(join(evidence, filename(step.id)), imageLimit);
      if (data) images[side].set(step.id, data);
    }
  }
  return images;
}

module.exports = { captureSteps, normalizeSteps, filename, loadStepImages };
