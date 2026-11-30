import assert from 'node:assert/strict';
import test from 'node:test';
import { acceptanceEdits, canAccept, lockedFragments, preservesLocks, selectPrompts, textDiff } from '../src/enhancement.ts';

test('independent acceptance never changes an unselected prompt or the originals', () => {
  const original = Object.freeze({ positive: 'Original positive', negative: 'Original negative' });
  const edited = { positive: 'Enhanced positive', negative: 'Enhanced negative' };
  for (const p of [false, true]) for (const n of [false, true]) {
    assert.deepEqual(selectPrompts(original, edited, p, n), {
      positive: p ? edited.positive : original.positive, negative: n ? edited.negative : original.negative,
    });
  }
  assert.equal(original.positive, 'Original positive');
});

test('validate and non-targeted sides cannot be accepted', () => {
  for (const mode of ['refine', 'expand', 'creative', 'validate']) for (const target of ['both', 'positive', 'negative'])
    for (const side of ['positive', 'negative']) assert.equal(canAccept(mode, target, side), mode !== 'validate' && (target === 'both' || target === side));
});

test('locks keep exact whitespace, unicode and repeated occurrences', () => {
  assert.deepEqual(lockedFragments('  red fox\n中文\n'), ['  red fox', '中文']);
  assert.equal(preservesLocks('fox fox', 'fox', ['fox']), false);
  assert.equal(preservesLocks('fox fox', 'fox with fox', ['fox']), true);
  assert.equal(preservesLocks('  red fox', 'red fox', ['  red fox']), false);
  assert.equal(preservesLocks('中文', '中文 beside a tree', ['中文']), true);
});

test('diff highlights additions and removals and reconstructs both inputs', () => {
  for (const [a, b] of [['red fox', 'blue fox in snow'], ['', 'added'], ['removed', ''], ['same', 'same']]) {
    const parts = textDiff(a, b);
    assert.equal(parts.filter(p => p.kind !== 'add').map(p => p.text).join(''), a);
    assert.equal(parts.filter(p => p.kind !== 'remove').map(p => p.text).join(''), b);
  }
  assert.ok(textDiff('red fox', 'blue fox').some(p => p.kind === 'add' && p.text === 'blue'));
  assert.ok(textDiff('red fox', 'blue fox').some(p => p.kind === 'remove' && p.text === 'red'));
});

test('accepting the second side does not silently reapply unaccepted edits to the first side', () => {
  const first = acceptanceEdits('positive', { positive: 'Accepted positive', negative: 'Candidate negative' },
    { positive: 'Original positive', negative: 'Original negative' });
  assert.deepEqual(first, { positive: 'Accepted positive', negative: 'Original negative' });
  const second = acceptanceEdits('negative', { positive: 'New unaccepted positive edit', negative: 'Accepted negative' }, first);
  assert.deepEqual(second, { positive: 'Accepted positive', negative: 'Accepted negative' });
});
