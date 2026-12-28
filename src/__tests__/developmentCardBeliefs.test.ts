import { describe, expect, it } from '@jest/globals';
import { DevelopmentCardBeliefs } from '../developmentCardBeliefs';

describe('development-card interval tracking', () => {
  it('starts with exact counts and probabilities', () => {
    const beliefs = new DevelopmentCardBeliefs();
    const ranges = beliefs.getDrawRanges();

    expect(ranges.knights).toEqual({
      minCount: 14,
      maxCount: 14,
      minProbability: 14 / 25,
      maxProbability: 14 / 25,
    });
  });

  it('lowers every card minimum after an unknown purchase', () => {
    const beliefs = new DevelopmentCardBeliefs();
    beliefs.recordPurchase('Bob');

    const ranges = beliefs.getDrawRanges();
    expect(ranges.knights).toMatchObject({ minCount: 13, maxCount: 14 });
    expect(ranges.victoryPoints).toMatchObject({ minCount: 4, maxCount: 5 });
    expect(ranges.yearOfPlenties).toMatchObject({
      minCount: 1,
      maxCount: 2,
    });
    expect(ranges.knights.minProbability).toBe(13 / 24);
    expect(ranges.knights.maxProbability).toBe(14 / 24);
  });

  it('resolves an opponent play against an unknown purchase', () => {
    const beliefs = new DevelopmentCardBeliefs();
    beliefs.recordPurchase('Alice');
    beliefs.recordPurchase('Bob');

    beliefs.recordPlay('Bob', 'knights');

    const ranges = beliefs.getDrawRanges();
    expect(ranges.knights).toMatchObject({ minCount: 12, maxCount: 13 });
    expect(ranges.victoryPoints).toMatchObject({ minCount: 4, maxCount: 5 });
    expect(ranges.yearOfPlenties).toMatchObject({
      minCount: 1,
      maxCount: 2,
    });
    expect(ranges.knights.minProbability).toBe(12 / 23);
    expect(ranges.knights.maxProbability).toBe(13 / 23);
  });

  it('subtracts a known current-player hand card once and ignores its later play', () => {
    const beliefs = new DevelopmentCardBeliefs();
    beliefs.recordPurchase('Alice');

    expect(
      beliefs.reconcileKnownHand('Alice', {
        knights: 1,
        victoryPoints: 0,
        yearOfPlenties: 0,
        roadBuilders: 0,
        monopolies: 0,
      })
    ).toBe(0);

    const beforePlay = beliefs.getDrawRanges();
    expect(beforePlay.knights).toMatchObject({ minCount: 13, maxCount: 13 });
    expect(beforePlay.victoryPoints).toMatchObject({
      minCount: 5,
      maxCount: 5,
    });

    beliefs.recordPlay('Alice', 'knights');

    expect(beliefs.getDrawRanges()).toEqual(beforePlay);
  });

  it('matches purchases and visible hand cards across name formatting differences', () => {
    const beliefs = new DevelopmentCardBeliefs();
    beliefs.recordPurchase(' Alice\u200B ');

    beliefs.reconcileKnownHand('Alice', {
      knights: 0,
      victoryPoints: 1,
      yearOfPlenties: 0,
      roadBuilders: 0,
      monopolies: 0,
    });

    expect(beliefs.getDrawRanges().victoryPoints).toMatchObject({
      minCount: 4,
      maxCount: 4,
    });
  });

  it('resolves all visible known card types from the current hand', () => {
    const beliefs = new DevelopmentCardBeliefs();
    for (let card = 0; card < 5; card++) beliefs.recordPurchase('Alice');

    beliefs.reconcileKnownHand('Alice', {
      knights: 1,
      victoryPoints: 1,
      yearOfPlenties: 1,
      roadBuilders: 1,
      monopolies: 1,
    });

    const ranges = beliefs.getDrawRanges();
    expect(ranges.knights).toMatchObject({ minCount: 13, maxCount: 13 });
    expect(ranges.victoryPoints).toMatchObject({ minCount: 4, maxCount: 4 });
    expect(ranges.yearOfPlenties).toMatchObject({ minCount: 1, maxCount: 1 });
    expect(ranges.roadBuilders).toMatchObject({ minCount: 1, maxCount: 1 });
    expect(ranges.monopolies).toMatchObject({ minCount: 1, maxCount: 1 });
  });

  it('infers a known hand card even when its purchase was not observed', () => {
    const beliefs = new DevelopmentCardBeliefs();

    expect(
      beliefs.reconcileKnownHand('Alice', {
        knights: 0,
        victoryPoints: 0,
        yearOfPlenties: 0,
        roadBuilders: 0,
        monopolies: 1,
      })
    ).toBe(1);

    const ranges = beliefs.getDrawRanges();
    expect(ranges.monopolies).toMatchObject({ minCount: 1, maxCount: 1 });
    expect(ranges.knights).toMatchObject({ minCount: 14, maxCount: 14 });
  });

  it('reports no remaining cards or draw probability when the deck is exhausted', () => {
    const beliefs = new DevelopmentCardBeliefs();
    for (let purchase = 0; purchase < 25; purchase++) {
      beliefs.recordPurchase('Alice');
    }

    for (const range of Object.values(beliefs.getDrawRanges())) {
      expect(range).toMatchObject({
        minCount: 0,
        maxCount: 0,
        minProbability: 0,
        maxProbability: 0,
      });
    }
  });

  it('accounts for a revealed play even when the purchase was missed', () => {
    const beliefs = new DevelopmentCardBeliefs();

    expect(beliefs.recordPlay('Alice', 'roadBuilders')).toBe(true);

    const ranges = beliefs.getDrawRanges();
    expect(ranges.roadBuilders).toMatchObject({ minCount: 1, maxCount: 1 });
    expect(ranges.knights).toMatchObject({ minCount: 14, maxCount: 14 });
  });
});
