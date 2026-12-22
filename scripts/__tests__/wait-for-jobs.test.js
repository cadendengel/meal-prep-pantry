import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, vi } from 'vitest';
import {
  decide,
  jobsUrl,
  waitForJobs,
  EXPECTED_JOBS,
  MAX_FAILED_CALLS,
  POLL_MS,
  WAIT_LIMIT_MS,
} from '../wait-for-jobs.mjs';

const SCRIPT = fileURLToPath(new URL('../wait-for-jobs.mjs', import.meta.url));
const WORKFLOW = fileURLToPath(new URL('../../.github/workflows/test.yml', import.meta.url));

function job(name, conclusion = 'success', status = 'completed') {
  return { name, status, conclusion, html_url: `https://github.example/job/${encodeURIComponent(name)}` };
}

const running = (name) => job(name, null, 'in_progress');
// The job the script runs in: always listed, never finished.
const self = running('test');
const passed = [self, job('browser (2)'), job('browser (3)')];

describe('decide', () => {
  it('succeeds when both browser jobs ended in success', () => {
    expect(decide(passed)).toEqual({ state: 'success', problems: [] });
  });

  it('succeeds when the wait ran out just as both jobs ended in success', () => {
    expect(decide(passed, { timedOut: true }).state).toBe('success');
  });

  it.each(['failure', 'cancelled', 'timed_out', 'skipped', 'neutral', 'action_required', 'stale', null, undefined])(
    'fails when either job ended in %s, and names it with its address',
    (conclusion) => {
      for (const name of EXPECTED_JOBS) {
        const bad = { ...job(name), conclusion };
        const jobs = passed.map((other) => (other.name === name ? bad : other));
        expect(decide(jobs)).toEqual({
          state: 'failure',
          problems: [`${name}: ended in ${conclusion} ${bad.html_url}`],
        });
      }
    }
  );

  it('names both jobs when both failed', () => {
    const { state, problems } = decide([self, job('browser (2)', 'failure'), job('browser (3)', 'cancelled')]);
    expect(state).toBe('failure');
    expect(problems).toHaveLength(2);
  });

  it.each(['queued', 'in_progress', 'waiting', 'pending', undefined])('waits while a job is %s', (status) => {
    const jobs = [self, job('browser (2)'), { ...job('browser (3)', null), status }];
    expect(decide(jobs)).toEqual({ state: 'waiting', problems: [] });
  });

  it('waits for the other job when one has failed, so both results are printed', () => {
    expect(decide([self, job('browser (2)', 'failure'), running('browser (3)')]).state).toBe('waiting');
  });

  it('fails when the wait ran out with a job unfinished', () => {
    const { state, problems } = decide([self, job('browser (2)'), running('browser (3)')], { timedOut: true });
    expect(state).toBe('failure');
    expect(problems).toEqual([
      'browser (3): not finished in time (in_progress) https://github.example/job/browser%20(3)',
    ]);
  });

  it.each(EXPECTED_JOBS)('fails at once when %s is missing', (name) => {
    expect(decide(passed.filter((other) => other.name !== name))).toEqual({
      state: 'failure',
      problems: [`${name}: missing from this run`],
    });
  });

  it('fails for an empty list, and for a list with only the test job', () => {
    expect(decide([]).state).toBe('failure');
    expect(decide([self]).state).toBe('failure');
  });

  it('fails when a browser job is listed twice or is not an expected one', () => {
    expect(decide([...passed, job('browser (2)')]).state).toBe('failure');
    expect(decide([...passed, job('browser (4)')]).state).toBe('failure');
    expect(decide([...passed, job('browser', 'skipped')]).state).toBe('failure');
  });

  it('ignores jobs that are not browser jobs', () => {
    expect(decide([...passed, job('lint', 'failure')]).state).toBe('success');
  });
});

describe('waitForJobs', () => {
  const ok = (jobs) => ({ ok: true, status: 200, json: async () => ({ jobs }) });

  // Each answer is used once; the last one repeats. An Error is thrown.
  async function wait(answers) {
    let time = 0;
    let calls = 0;
    const lines = [];
    const fetch = vi.fn(async () => {
      const answer = answers[Math.min(calls, answers.length - 1)];
      calls += 1;
      if (answer instanceof Error) throw answer;
      return answer;
    });
    const result = await waitForJobs({
      url: 'https://api.example/jobs',
      token: 'secret-token',
      fetch,
      sleep: async (ms) => { time += ms; },
      now: () => time,
      log: (line) => lines.push(line),
    });
    return { result, fetch, time, output: lines.join('\n') };
  }

  it('polls until both jobs have passed', async () => {
    const { result, fetch, time } = await wait([
      ok([self, running('browser (2)'), running('browser (3)')]),
      ok([self, job('browser (2)'), running('browser (3)')]),
      ok(passed),
    ]);
    expect(result).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(time).toBe(2 * POLL_MS);
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer secret-token');
  });

  it('returns false and prints the part and its address when one failed', async () => {
    const { result, output } = await wait([ok([self, job('browser (2)', 'failure'), job('browser (3)')])]);
    expect(result).toBe(false);
    expect(output).toContain('browser (2): ended in failure https://github.example/job/browser%20(2)');
    expect(output).not.toContain('secret-token');
  });

  it('stops after the limit when a job never ends', async () => {
    const { result, time, output } = await wait([ok([self, job('browser (2)'), running('browser (3)')])]);
    expect(result).toBe(false);
    expect(time).toBe(WAIT_LIMIT_MS);
    expect(output).toContain('browser (3): not finished in time');
  });

  it.each([
    ['a network error', new Error('fetch failed')],
    ['an error status', { ok: false, status: 502 }],
    ['a reply without jobs', { ok: true, status: 200, json: async () => ({}) }],
  ])('tries again after %s', async (_, failure) => {
    const { result, fetch } = await wait([failure, ok(passed)]);
    expect(result).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('gives up when every call fails', async () => {
    const { result, fetch } = await wait([{ ok: false, status: 403 }]);
    expect(result).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(MAX_FAILED_CALLS);
  });

  it('counts only failed calls in a row', async () => {
    const failed = { ok: false, status: 502 };
    const waiting = ok([self, running('browser (2)'), running('browser (3)')]);
    const almost = Array(MAX_FAILED_CALLS - 1).fill(failed);
    const { result } = await wait([...almost, waiting, ...almost, ok(passed)]);
    expect(result).toBe(true);
  });
});

describe('the script', () => {
  const env = {
    GITHUB_API_URL: 'https://api.github.com',
    GITHUB_REPOSITORY: 'owner/repo',
    GITHUB_RUN_ID: '42',
    GITHUB_TOKEN: 'token',
  };

  it('asks for the latest jobs of this run', () => {
    expect(jobsUrl(env)).toBe(
      'https://api.github.com/repos/owner/repo/actions/runs/42/jobs?filter=latest&per_page=100'
    );
  });

  it('exits 1 when a variable is not set', () => {
    const { status, stderr } = spawnSync(process.execPath, [SCRIPT], {
      env: { ...process.env, ...env, GITHUB_TOKEN: '' },
      encoding: 'utf8',
    });
    expect(status).toBe(1);
    expect(stderr).toContain('not set: GITHUB_TOKEN');
  });

  it('expects the jobs the workflow has', () => {
    const shards = readFileSync(WORKFLOW, 'utf8').match(/shard: \[(.+)\]/)[1].split(', ');
    expect(shards.map((shard) => `browser (${shard})`)).toEqual(EXPECTED_JOBS);
  });
});
