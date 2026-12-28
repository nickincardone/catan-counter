import type { DiscoveryCardType } from './types.js';

export type DevelopmentCardType = keyof DiscoveryCardType;

export interface DevelopmentCardRange {
  minCount: number;
  maxCount: number;
  minProbability: number;
  maxProbability: number;
}

const CARD_TYPES: DevelopmentCardType[] = [
  'knights',
  'victoryPoints',
  'yearOfPlenties',
  'roadBuilders',
  'monopolies',
];

const INITIAL_COUNTS: Record<DevelopmentCardType, number> = {
  knights: 14,
  victoryPoints: 5,
  yearOfPlenties: 2,
  roadBuilders: 2,
  monopolies: 2,
};

type CardCounts = Record<DevelopmentCardType, number>;

function emptyCardCounts(): CardCounts {
  return {
    knights: 0,
    victoryPoints: 0,
    yearOfPlenties: 0,
    roadBuilders: 0,
    monopolies: 0,
  };
}

export class DevelopmentCardBeliefs {
  private readonly knownCards = emptyCardCounts();
  private readonly unresolvedPurchases = new Map<string, number>();
  private readonly knownHandCounts = new Map<string, CardCounts>();
  private unknownPurchaseCount = 0;
  private remainingDeckCount = Object.values(INITIAL_COUNTS).reduce(
    (total, count) => total + count,
    0
  );

  addPlayer(playerName: string): void {
    const playerKey = this.normalizePlayerName(playerName);
    if (!this.unresolvedPurchases.has(playerKey)) {
      this.unresolvedPurchases.set(playerKey, 0);
    }
    this.getKnownHandCounts(playerKey);
  }

  recordPurchase(playerName: string): void {
    const playerKey = this.normalizePlayerName(playerName);
    this.unknownPurchaseCount++;
    this.remainingDeckCount = Math.max(0, this.remainingDeckCount - 1);
    this.unresolvedPurchases.set(
      playerKey,
      (this.unresolvedPurchases.get(playerKey) ?? 0) + 1
    );
  }

  recordPlay(playerName: string, type: DevelopmentCardType): boolean {
    const playerKey = this.normalizePlayerName(playerName);
    const knownHand = this.getKnownHandCounts(playerKey);
    if (knownHand[type] > 0) {
      knownHand[type]--;
      return false;
    }

    const unresolvedCount = this.unresolvedPurchases.get(playerKey) ?? 0;
    if (unresolvedCount > 0) {
      this.unresolvedPurchases.set(playerKey, unresolvedCount - 1);
    } else {
      this.recordPurchase(playerKey);
      this.unresolvedPurchases.set(playerKey, 0);
    }

    this.resolveUnknownPurchase(type);
    return unresolvedCount === 0;
  }

  reconcileKnownHand(playerName: string, knownHand: DiscoveryCardType): number {
    const playerKey = this.normalizePlayerName(playerName);
    const existing = this.getKnownHandCounts(playerKey);
    let inferredPurchases = 0;

    for (const type of CARD_TYPES) {
      const newlyKnown = Math.max(0, knownHand[type] - existing[type]);
      for (let count = 0; count < newlyKnown; count++) {
        const unresolvedCount = this.unresolvedPurchases.get(playerKey) ?? 0;
        if (unresolvedCount === 0) {
          this.recordPurchase(playerKey);
          inferredPurchases++;
        } else {
          this.unresolvedPurchases.set(playerKey, unresolvedCount - 1);
        }

        this.resolveUnknownPurchase(type);
        existing[type]++;
      }
    }

    return inferredPurchases;
  }

  getDrawRanges(): Record<DevelopmentCardType, DevelopmentCardRange> {
    const ranges = {} as Record<DevelopmentCardType, DevelopmentCardRange>;
    const deckCount = this.remainingDeckCount;

    for (const type of CARD_TYPES) {
      const maxCount = Math.min(
        deckCount,
        Math.max(0, INITIAL_COUNTS[type] - this.knownCards[type])
      );
      const minCount = Math.max(0, maxCount - this.unknownPurchaseCount);
      ranges[type] = {
        minCount,
        maxCount,
        minProbability: deckCount > 0 ? minCount / deckCount : 0,
        maxProbability: deckCount > 0 ? maxCount / deckCount : 0,
      };
    }

    return ranges;
  }

  private resolveUnknownPurchase(type: DevelopmentCardType): void {
    this.unknownPurchaseCount = Math.max(0, this.unknownPurchaseCount - 1);
    this.knownCards[type]++;
  }

  private normalizePlayerName(playerName: string): string {
    return playerName
      .normalize('NFKC')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .trim()
      .replace(/\s+/g, ' ');
  }

  private getKnownHandCounts(playerName: string): CardCounts {
    let counts = this.knownHandCounts.get(playerName);
    if (!counts) {
      counts = emptyCardCounts();
      this.knownHandCounts.set(playerName, counts);
    }
    return counts;
  }
}
