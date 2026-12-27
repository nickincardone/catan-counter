import { describe, expect, it } from '@jest/globals';
import { DevelopmentCardBeliefs } from '../developmentCardBeliefs';

describe('development-card beliefs', () => {
  it('updates remaining-count and draw-probability ranges after a hidden purchase', () => {
    const beliefs = new DevelopmentCardBeliefs();
    beliefs.recordPurchase('Alice');

    const ranges = beliefs.getDrawRanges();

    expect(ranges.knights).toEqual({
      minCount: 13,
      maxCount: 14,
      minProbability: 13 / 24,
      maxProbability: 14 / 24,
    });
  });

  it('conditions other hidden cards when a player reveals a played type', () => {
    const beliefs = new DevelopmentCardBeliefs();
    beliefs.recordPurchase('Alice');
    beliefs.recordPurchase('Bob');

    beliefs.recordPlay('Bob', 'knights');

    const ranges = beliefs.getDrawRanges();
    expect(ranges.knights.minCount).toBe(12);
    expect(ranges.knights.maxCount).toBe(13);
    expect(ranges.victoryPoints.minCount).toBe(4);
    expect(ranges.victoryPoints.maxCount).toBe(5);
    expect(ranges.knights.minProbability).toBe(12 / 23);
    expect(ranges.knights.maxProbability).toBe(13 / 23);
  });

  it('uses known private-hand card images to narrow the hidden-card possibilities', () => {
    const beliefs = new DevelopmentCardBeliefs();
    beliefs.recordPurchase('Alice');
    beliefs.recordPurchase('Bob');

    beliefs.getDrawRanges('Alice', {
      knights: 1,
      victoryPoints: 0,
      yearOfPlenties: 0,
      roadBuilders: 0,
      monopolies: 0,
    });

    const ranges = beliefs.getDrawRanges();
    expect(ranges.knights.minCount).toBe(12);
    expect(ranges.knights.maxCount).toBe(13);
  });

  it('reconciles missed plays using the live player hand total', () => {
    const beliefs = new DevelopmentCardBeliefs();
    beliefs.recordPurchase('Alice');
    beliefs.recordPurchase('Alice');
    beliefs.recordPurchase('Alice');
    beliefs.recordPlay('Alice', 'knights');

    beliefs.reconcileHandCounts({ Alice: 1 });
    const ranges = beliefs.getDrawRanges('Alice', {
      knights: 1,
      victoryPoints: 0,
      yearOfPlenties: 0,
      roadBuilders: 0,
      monopolies: 0,
    });

    expect(ranges.knights.minCount).toBe(11);
    expect(ranges.knights.maxCount).toBe(12);
  });
});
