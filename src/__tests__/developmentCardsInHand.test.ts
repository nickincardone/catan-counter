import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import {
  buyDevCard,
  useKnight,
  useMonopoly,
  useRoadBuilding,
  useYearOfPlenty,
} from '../gameActions';
import { ensurePlayerExists, game, resetGameState } from '../gameState';
import { PropbableGameState } from '../probableGameState';

describe('development cards held', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  beforeEach(() => {
    resetGameState();
    ensurePlayerExists('Alice');
    const alice = game.players[0];
    alice.resources = { tree: 10, brick: 10, sheep: 10, wheat: 10, ore: 10 };
    game.probableGameState = new PropbableGameState(game.players);
  });

  it('counts purchases in hand and removes played cards from the hand', () => {
    buyDevCard('Alice');
    buyDevCard('Alice');
    buyDevCard('Alice');
    buyDevCard('Alice');

    expect(game.players[0].developmentCardsHeld).toBe(4);
    expect(game.devCards).toBe(21);

    useKnight('Alice');
    useMonopoly('Alice');
    useRoadBuilding('Alice');
    useYearOfPlenty('Alice');

    expect(game.players[0].developmentCardsHeld).toBe(0);
  });

  it('does not make the hand count negative when history omits a purchase', () => {
    const warning = jest.spyOn(console, 'warn').mockImplementation(() => {});

    useKnight('Alice');

    expect(game.players[0].developmentCardsHeld).toBe(0);
    expect(warning).toHaveBeenCalledWith(
      'Played Knight for Alice, but no development cards were recorded in hand'
    );
  });

  it('uses the revealed card type even when the held-card counter is stale', () => {
    buyDevCard('Alice');
    buyDevCard('Alice');
    game.players[0].developmentCardsHeld = 0;

    useMonopoly('Alice');

    expect(
      game.developmentCardBeliefs.getDrawRanges().monopolies.maxCount
    ).toBe(1);
  });
});
