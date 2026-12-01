import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_RATING_BUCKETS,
  classifyRatingBucket,
  computeEffectiveRating,
  escapeCsvField,
  normalizeCertificationToBrAge,
} from './index';

test('MAX_RATING_BUCKETS deve ser 6', () => {
  assert.equal(MAX_RATING_BUCKETS, 6);
});

test('classifyRatingBucket deve mapear 1..3 para false e 4..6 para true', () => {
  for (const r of [1, 2, 3]) {
    assert.equal(classifyRatingBucket(r), false);
  }
  for (const r of [4, 5, 6]) {
    assert.equal(classifyRatingBucket(r), true);
  }
});

test('computeEffectiveRating deve aceitar escala 1..6 e ignorar valores fora da faixa', () => {
  assert.deepEqual(computeEffectiveRating(6, [4, 5]), {
    effectiveRating: 6,
    sessionAverageRating: 4.5,
  });

  assert.deepEqual(computeEffectiveRating(null, [2, 6, 7, 0, null]), {
    effectiveRating: 4,
    sessionAverageRating: 4,
  });

  assert.deepEqual(computeEffectiveRating(7, [5, 6]), {
    effectiveRating: 5.5,
    sessionAverageRating: 5.5,
  });

  assert.deepEqual(computeEffectiveRating(undefined, [null, undefined, 0, 7]), {
    effectiveRating: null,
    sessionAverageRating: null,
  });
});

test('normalizeCertificationToBrAge e escapeCsvField preservam comportamento esperado', () => {
  assert.equal(normalizeCertificationToBrAge('US', 'PG-13'), 14);
  assert.equal(escapeCsvField('=SUM(A1:A2)'), "'=SUM(A1:A2)");
});
