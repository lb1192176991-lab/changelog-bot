// @ts-nocheck
import { describe, test, expect, jest, beforeEach } from '@jest/globals';

// With ESM + ts-jest, mock modules before importing the SUT using unstable_mockModule.
await jest.unstable_mockModule('@/lib/git.js', () => ({
  commitsFromMerge: jest.fn(() => ['c2', 'c3']),
}));

const { buildPrMapBySha, buildTitleToPr } =
  await import('@/utils/pr-mapping.js');

describe('pr-mapping utils', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('buildPrMapBySha uses API pull requests and expands them via merges', () => {
    const commitList = [
      { sha: 'm1', subject: 'merge commit' },
      { sha: 'c1', subject: 'feat: add feature #10' },
      { sha: 'c2', subject: 'fix: bug' },
      { sha: 'c3', subject: 'docs: update' },
    ];
    const prsLog = 'm1 Merge pull request 10 Some title';
    const apiPrMap = {
      // associate the merge commit with PR 10 so expansion can happen
      m1: [{ number: 10 }],
      c2: [{ number: 10 }],
      c3: [{ number: 11 }],
    };

    const out = buildPrMapBySha({
      commitList,
      prsLog,
      repoPath: '.',
      apiPrMap,
    });

    // #10 in the subject is not a confirmed pull request
    expect(out.c1).toBeUndefined();
    // c2 already has 10; expand from merge keeps 10
    expect(out.c2).toContain(10);
    // c3 had 11 from API, gets 10 from merge expansion too
    expect(new Set(out.c3)).toEqual(new Set([11, 10]));
  });

  test('deduplicates repeated PR numbers within a single API entry', () => {
    const commitList = [{ sha: 'c1', subject: 'feat: add feature (#10)' }];

    const out = buildPrMapBySha({
      commitList,
      prsLog: '',
      repoPath: '.',
      apiPrMap: { c1: [{ number: 10 }, { number: 10 }, { number: 11 }] },
    });

    // duplicates collapse, first-seen order wins
    expect(out.c1).toEqual([10, 11]);
  });

  test('expansion keeps merge source numbers before previously mapped numbers', () => {
    const commitList = [
      { sha: 'm1', subject: 'merge commit' },
      { sha: 'c2', subject: 'fix: bug' },
      { sha: 'c3', subject: 'docs: update' },
    ];
    const prsLog = 'm1 Merge pull request 20 Some title';

    const out = buildPrMapBySha({
      commitList,
      prsLog,
      repoPath: '.',
      apiPrMap: {
        m1: [{ number: 20 }],
        c2: [{ number: 21 }],
      },
    });

    // merge numbers come first; previously mapped numbers follow, deduped
    expect(out.c2).toEqual([20, 21]);
    expect(out.c3).toEqual([20]);
  });

  test('multiple merge sources expand onto the same commit in deterministic order', () => {
    const commitList = [
      { sha: 'm1', subject: 'merge commit one' },
      { sha: 'm2', subject: 'merge commit two' },
      { sha: 'c2', subject: 'fix: bug' },
      { sha: 'c3', subject: 'docs: update' },
      { sha: 'c4', subject: 'feat: issue in subject only (#123)' },
    ];
    const prsLog = 'm1 Merge pull request 20 T1\nm2 Merge pull request 21 T2';

    const out = buildPrMapBySha({
      commitList,
      prsLog,
      repoPath: '.',
      apiPrMap: {
        m1: [{ number: 20 }],
        m2: [{ number: 21 }],
        c2: [{ number: 22 }],
      },
    });

    // c2 is reached by both merges: the second merge's numbers land first,
    // then earlier ones, with API numbers deduped
    expect(out.c2).toEqual([21, 20, 22]);
    expect(out.c3).toEqual([21, 20]);
    // a subject-only #123 is not an authoritative association
    expect(out.c4).toBeUndefined();
  });

  test('does not treat an issue number in the commit subject as a pull request', () => {
    const commitList = [
      {
        sha: 'c1',
        subject: 'feat(providers): add xAI Grok provider support (#225)',
      },
    ];

    const withoutPullRequest = buildPrMapBySha({
      commitList,
      prsLog: '',
      repoPath: '.',
    });
    const withPullRequest = buildPrMapBySha({
      commitList,
      prsLog: '',
      repoPath: '.',
      apiPrMap: { c1: [{ number: 226 }] },
    });

    expect(withoutPullRequest.c1).toBeUndefined();
    expect(withPullRequest.c1).toEqual([226]);
  });

  test('buildTitleToPr maps normalized titles from commits and merges', () => {
    const commitList = [{ sha: 'a1', subject: 'feat(scope): Add Login' }];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const prMapBySha = { a1: [42], m2: [100] } as any;
    const prsLog = 'm2 Merge pull request 100 Add Login with tweaks';

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const map = buildTitleToPr(commitList as any, prsLog, prMapBySha);

    expect(map['add login']).toBe(42);
    expect(map['merge pull request 100 add login with tweaks']).toBe(100);
  });
});
