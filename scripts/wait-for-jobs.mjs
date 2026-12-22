// Waits for the browser test jobs that run beside the test job in CI, and
// exits 0 only when every one of them passed.
//
//   node scripts/wait-for-jobs.mjs
//
// The required check is the job named test, so it must not pass while another
// part is red, missing or unfinished. It waits here rather than through
// `needs`, because a job with `needs` shows no check until the others finish.
// Runs in GitHub Actions only: it reads GITHUB_TOKEN and the GITHUB_*
// variables of the run.

import process from 'node:process';
import { pathToFileURL } from 'node:url';

// Must match the matrix of the browser job in .github/workflows/test.yml.
export const EXPECTED_JOBS = ['browser (2)', 'browser (3)'];

export const POLL_MS = 5000;
export const WAIT_LIMIT_MS = 10 * 60 * 1000;
export const MAX_FAILED_CALLS = 5;
const CALL_TIMEOUT_MS = 10000;

function describeJob(job, outcome) {
  return `${job.name}: ${outcome} ${job.html_url ?? '(no address)'}`;
}

/**
 * Decide from the run's jobs whether the browser tests passed.
 *
 * Anything other than exactly the expected jobs, each ended in success, is a
 * failure. Jobs that are not browser jobs are ignored: the test job itself is
 * in the list, still running.
 *
 * @param {Array<object>} jobs - Jobs as GitHub's API returns them
 * @param {object} [options]
 * @param {boolean} [options.timedOut] - The wait ran out, so unfinished is a failure
 * @returns {{ state: 'waiting'|'success'|'failure', problems: string[] }}
 */
export function decide(jobs, { timedOut = false } = {}) {
  const browserJobs = jobs.filter(({ name }) => name === 'browser' || name?.startsWith('browser ('));

  const wrongJobs = [];
  for (const name of EXPECTED_JOBS) {
    const count = browserJobs.filter((job) => job.name === name).length;
    if (count === 0) wrongJobs.push(`${name}: missing from this run`);
    if (count > 1) wrongJobs.push(`${name}: listed ${count} times`);
  }
  for (const job of browserJobs) {
    if (!EXPECTED_JOBS.includes(job.name)) wrongJobs.push(describeJob(job, 'not an expected job'));
  }
  if (wrongJobs.length > 0) return { state: 'failure', problems: wrongJobs };

  const unfinished = browserJobs.filter((job) => job.status !== 'completed');
  if (unfinished.length > 0 && !timedOut) return { state: 'waiting', problems: [] };

  const problems = browserJobs
    .filter((job) => job.status !== 'completed' || job.conclusion !== 'success')
    .map((job) => describeJob(
      job,
      job.status === 'completed' ? `ended in ${job.conclusion}` : `not finished in time (${job.status})`
    ));
  return { state: problems.length > 0 ? 'failure' : 'success', problems };
}

async function fetchJobs({ url, token, fetch }) {
  const response = await fetch(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
    },
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`status ${response.status}`);
  const { jobs } = await response.json();
  if (!Array.isArray(jobs)) throw new Error('the reply has no list of jobs');
  return jobs;
}

/**
 * Poll the run's jobs until the browser jobs are decided.
 *
 * @param {object} options
 * @param {string} options.url - Address of the run's jobs in GitHub's API
 * @param {string} options.token - Token that may read the run
 * @param {Function} [options.fetch]
 * @param {Function} [options.sleep] - Takes milliseconds
 * @param {Function} [options.now] - Current time in milliseconds
 * @param {Function} [options.log] - Where lines are printed
 * @returns {Promise<boolean>} True only when every browser job passed
 */
export async function waitForJobs({
  url,
  token,
  fetch = globalThis.fetch,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = Date.now,
  log = console.log,
}) {
  const deadline = now() + WAIT_LIMIT_MS;
  let failedCalls = 0;

  log(`Waiting for ${EXPECTED_JOBS.join(' and ')}`);
  for (;;) {
    try {
      const jobs = await fetchJobs({ url, token, fetch });
      failedCalls = 0;
      const { state, problems } = decide(jobs, { timedOut: now() >= deadline });
      if (state === 'success') {
        log('Every browser job passed.');
        return true;
      }
      if (state === 'failure') {
        log('The browser tests did not all pass:');
        for (const problem of problems) log(`  ${problem}`);
        return false;
      }
    } catch (error) {
      failedCalls += 1;
      log(`Could not read the jobs of this run (${failedCalls} of ${MAX_FAILED_CALLS}): ${error.message}`);
      if (failedCalls >= MAX_FAILED_CALLS) return false;
    }
    await sleep(POLL_MS);
  }
}

/**
 * The address of the run's jobs, from the variables GitHub Actions sets.
 *
 * @param {object} env - process.env
 * @returns {string}
 */
export function jobsUrl(env) {
  const names = ['GITHUB_API_URL', 'GITHUB_REPOSITORY', 'GITHUB_RUN_ID', 'GITHUB_TOKEN'];
  const missing = names.filter((name) => !env[name]);
  if (missing.length > 0) throw new Error(`not set: ${missing.join(', ')}`);
  return `${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}/jobs?filter=latest&per_page=100`;
}

async function main() {
  try {
    const passed = await waitForJobs({ url: jobsUrl(process.env), token: process.env.GITHUB_TOKEN });
    process.exitCode = passed ? 0 : 1;
  } catch (error) {
    console.error(`wait-for-jobs failed: ${error?.message ?? error}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
