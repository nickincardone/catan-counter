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

const CARD_INDEX: Record<DevelopmentCardType, number> = {
  knights: 0,
  victoryPoints: 1,
  yearOfPlenties: 2,
  roadBuilders: 3,
  monopolies: 4,
};

export class DevelopmentCardBeliefs {
  private readonly playerNames: string[] = [];
  private worlds = new Map<string, number>([['\0\0\0\0\0', 1]]);

  addPlayer(playerName: string): void {
    if (this.playerNames.includes(playerName)) return;

    const previousPlayerCount = this.playerNames.length;
    this.playerNames.push(playerName);
    const expandedWorlds = new Map<string, number>();
    for (const [key, probability] of this.worlds) {
      expandedWorlds.set(
        `${key.slice(0, previousPlayerCount * CARD_TYPES.length)}\0\0\0\0\0${key.slice(previousPlayerCount * CARD_TYPES.length)}`,
        probability
      );
    }
    this.worlds = expandedWorlds;
  }

  recordPurchase(playerName: string): void {
    this.addPlayer(playerName);
    const playerIndex = this.playerNames.indexOf(playerName);
    const nextWorlds = new Map<string, number>();

    for (const [key, probability] of this.worlds) {
      const remaining = {} as Record<DevelopmentCardType, number>;
      for (const type of CARD_TYPES) {
        remaining[type] = this.remainingCount(key, type);
      }
      const remainingTotal = CARD_TYPES.reduce(
        (total, type) => total + remaining[type],
        0
      );
      if (remainingTotal === 0) {
        console.warn(
          `Development card purchase by ${playerName} could not be modeled: deck is empty`
        );
        continue;
      }

      for (const type of CARD_TYPES) {
        if (remaining[type] === 0) continue;

        const nextKey = this.adjustHandCount(key, playerIndex, type, 1);
        this.addProbability(
          nextWorlds,
          nextKey,
          probability * (remaining[type] / remainingTotal)
        );
      }
    }

    if (nextWorlds.size > 0) this.worlds = nextWorlds;
  }

  recordPlay(playerName: string, type: DevelopmentCardType): void {
    const playerIndex = this.playerNames.indexOf(playerName);
    if (playerIndex === -1) {
      console.warn(
        `Played ${type} for ${playerName}, but the player has no tracked development-card hand`
      );
      return;
    }

    const nextWorlds = new Map<string, number>();
    for (const [key, probability] of this.worlds) {
      // The public play proves this player's hand contained the type; it
      // doesn't imply they chose randomly among the cards they held.
      if (this.handCount(key, playerIndex, type) === 0) continue;

      const nextKey = this.adjustPlayedCount(
        this.adjustHandCount(key, playerIndex, type, -1),
        type,
        1
      );
      this.addProbability(nextWorlds, nextKey, probability);
    }

    if (nextWorlds.size === 0) {
      console.warn(
        `Played ${type} for ${playerName}, but no matching hidden-card assignment was possible`
      );
      return;
    }

    this.worlds = nextWorlds;
    this.normalizeWorlds();
  }

  reconcileHandCounts(handCounts: Record<string, number>): void {
    for (const [playerName, targetCount] of Object.entries(handCounts)) {
      this.addPlayer(playerName);
      const playerIndex = this.playerNames.indexOf(playerName);
      const handTotals = Array.from(this.worlds.keys(), key =>
        this.playerHandTotal(key, playerIndex)
      );

      if (handTotals.some(count => count < targetCount)) {
        console.warn(
          `Development card hand count for ${playerName} exceeds the tracked purchases; keeping current card possibilities`
        );
        continue;
      }

      const reconciledWorlds = new Map<string, number>();
      for (const [key, probability] of this.worlds) {
        const cardsToRemove =
          this.playerHandTotal(key, playerIndex) - targetCount;
        if (cardsToRemove === 0) {
          this.addProbability(reconciledWorlds, key, probability);
          continue;
        }

        let removalWorlds = new Map([[key, probability]]);
        for (let removed = 0; removed < cardsToRemove; removed++) {
          const nextRemovalWorlds = new Map<string, number>();
          for (const [removalKey, removalProbability] of removalWorlds) {
            const handTotal = this.playerHandTotal(removalKey, playerIndex);
            for (const type of CARD_TYPES) {
              const count = this.handCount(removalKey, playerIndex, type);
              if (count === 0) continue;

              const nextKey = this.adjustPlayedCount(
                this.adjustHandCount(removalKey, playerIndex, type, -1),
                type,
                1
              );
              this.addProbability(
                nextRemovalWorlds,
                nextKey,
                removalProbability * (count / handTotal)
              );
            }
          }
          removalWorlds = nextRemovalWorlds;
        }

        for (const [removalKey, removalProbability] of removalWorlds) {
          this.addProbability(reconciledWorlds, removalKey, removalProbability);
        }
      }

      if (reconciledWorlds.size > 0) {
        this.worlds = reconciledWorlds;
        this.normalizeWorlds();
      }
    }
  }

  getDrawRanges(
    playerName?: string,
    knownHand?: DiscoveryCardType
  ): Record<DevelopmentCardType, DevelopmentCardRange> {
    if (playerName && knownHand) {
      this.conditionOnKnownHand(playerName, knownHand);
    }

    const ranges = {} as Record<DevelopmentCardType, DevelopmentCardRange>;
    const minCounts = Object.fromEntries(
      CARD_TYPES.map(type => [type, Number.POSITIVE_INFINITY])
    ) as Record<DevelopmentCardType, number>;
    const maxCounts = Object.fromEntries(
      CARD_TYPES.map(type => [type, 0])
    ) as Record<DevelopmentCardType, number>;
    const minProbabilities = Object.fromEntries(
      CARD_TYPES.map(type => [type, Number.POSITIVE_INFINITY])
    ) as Record<DevelopmentCardType, number>;
    const maxProbabilities = Object.fromEntries(
      CARD_TYPES.map(type => [type, 0])
    ) as Record<DevelopmentCardType, number>;

    for (const key of this.worlds.keys()) {
      const remaining = {} as Record<DevelopmentCardType, number>;
      for (const type of CARD_TYPES) {
        remaining[type] = this.remainingCount(key, type);
      }
      const total = CARD_TYPES.reduce((sum, type) => sum + remaining[type], 0);

      for (const type of CARD_TYPES) {
        const probability = total > 0 ? remaining[type] / total : 0;
        minCounts[type] = Math.min(minCounts[type], remaining[type]);
        maxCounts[type] = Math.max(maxCounts[type], remaining[type]);
        minProbabilities[type] = Math.min(minProbabilities[type], probability);
        maxProbabilities[type] = Math.max(maxProbabilities[type], probability);
      }
    }

    for (const type of CARD_TYPES) {
      ranges[type] = {
        minCount: Number.isFinite(minCounts[type]) ? minCounts[type] : 0,
        maxCount: maxCounts[type],
        minProbability: Number.isFinite(minProbabilities[type])
          ? minProbabilities[type]
          : 0,
        maxProbability: maxProbabilities[type],
      };
    }

    return ranges;
  }

  private conditionOnKnownHand(
    playerName: string,
    knownHand: DiscoveryCardType
  ): void {
    this.addPlayer(playerName);
    const playerIndex = this.playerNames.indexOf(playerName);
    const filtered = new Map<string, number>();

    for (const [key, probability] of this.worlds) {
      const matches = CARD_TYPES.every(
        type => this.handCount(key, playerIndex, type) >= knownHand[type]
      );
      if (matches) filtered.set(key, probability);
    }

    if (filtered.size === 0) return;
    this.worlds = filtered;
    this.normalizeWorlds();
  }

  private remainingCount(key: string, type: DevelopmentCardType): number {
    const heldCount = this.playerNames.reduce(
      (total, _name, index) => total + this.handCount(key, index, type),
      0
    );
    const playedCount = key.charCodeAt(
      this.playerNames.length * CARD_TYPES.length + CARD_INDEX[type]
    );
    return INITIAL_COUNTS[type] - playedCount - heldCount;
  }

  private playerHandTotal(key: string, playerIndex: number): number {
    return CARD_TYPES.reduce(
      (total, type) => total + this.handCount(key, playerIndex, type),
      0
    );
  }

  private handCount(
    key: string,
    playerIndex: number,
    type: DevelopmentCardType
  ): number {
    return key.charCodeAt(playerIndex * CARD_TYPES.length + CARD_INDEX[type]);
  }

  private adjustHandCount(
    key: string,
    playerIndex: number,
    type: DevelopmentCardType,
    adjustment: number
  ): string {
    const index = playerIndex * CARD_TYPES.length + CARD_INDEX[type];
    const counts = Array.from(key, character => character.charCodeAt(0));
    counts[index] += adjustment;
    return String.fromCharCode(...counts);
  }

  private adjustPlayedCount(
    key: string,
    type: DevelopmentCardType,
    adjustment: number
  ): string {
    const index =
      this.playerNames.length * CARD_TYPES.length + CARD_INDEX[type];
    const counts = Array.from(key, character => character.charCodeAt(0));
    counts[index] += adjustment;
    return String.fromCharCode(...counts);
  }

  private addProbability(
    worlds: Map<string, number>,
    key: string,
    probability: number
  ): void {
    worlds.set(key, (worlds.get(key) ?? 0) + probability);
  }

  private normalizeWorlds(): void {
    const total = Array.from(this.worlds.values()).reduce(
      (sum, probability) => sum + probability,
      0
    );
    if (total === 0) return;

    for (const [key, probability] of this.worlds) {
      this.worlds.set(key, probability / total);
    }
  }
}
