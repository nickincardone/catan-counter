import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { showGameStateOverlay, updateGameStateDisplay } from '../overlay';
import { game, resetGameState } from '../gameState';
import { PropbableGameState } from '../probableGameState';
import { PlayerType, ResourceObjectType, TransactionTypeEnum } from '../types';

function player(
  name: string,
  resources: Partial<ResourceObjectType>
): PlayerType {
  return {
    name,
    color: '#000',
    resources: {
      tree: 0,
      brick: 0,
      sheep: 0,
      wheat: 0,
      ore: 0,
      ...resources,
    },
  } as PlayerType;
}

describe('resource outcome overlay', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    resetGameState();
    (globalThis as any).chrome = {
      runtime: { getURL: (path: string) => path },
    };
  });

  it('shows guaranteed counts, expected extras, and correlated hand outcomes', () => {
    const liddy = player('Liddy', { tree: 2, wheat: 1 });
    const aaren = player('Aaren', {});
    game.players = [liddy, aaren];
    game.youPlayerName = 'Aaren';
    game.hasRolledFirstDice = true;
    game.probableGameState = new PropbableGameState(game.players);
    game.probableGameState.processTransaction({
      type: TransactionTypeEnum.ROBBER_STEAL,
      stealerName: 'Aaren',
      victimName: 'Liddy',
      stolenResource: null,
    });
    jest
      .spyOn(game.probableGameState, 'getAllPossibleGameStates')
      .mockReturnValue(
        [
          { tree: 1, wheat: 1, probability: 0.2 },
          { tree: 2, wheat: 0, probability: 0.3 },
          { tree: 3, wheat: 0, probability: 0.5 },
        ].map(({ tree, wheat, probability }) => ({
          gameState: {
            Liddy: {
              resources: {
                tree,
                brick: 0,
                sheep: 0,
                wheat,
                ore: 0,
              },
            },
            Aaren: {
              resources: {
                tree: 0,
                brick: 0,
                sheep: 0,
                wheat: 0,
                ore: 0,
              },
            },
          },
          probability,
        }))
      );

    showGameStateOverlay();

    const overlay = document.getElementById('catan-game-state-overlay')!;
    const liddyRow = overlay.querySelector('tr[data-player-row="Liddy"]')!;
    expect(
      liddyRow
        .querySelector('[data-resource-minimum="tree"]')
        ?.textContent?.replace(/\s+/g, ' ')
        .trim()
    ).toBe('1 +1.30');
    expect(
      liddyRow.querySelector('[data-player-resource-total]')?.textContent
    ).toBe('2.5');

    let outcomes = overlay.querySelector<HTMLDetailsElement>(
      'details[data-player-outcomes="Liddy"]'
    )!;
    expect(outcomes.querySelector('summary')?.textContent).toBe('3 hands');
    let outcomeRows = Array.from(
      overlay.querySelectorAll<HTMLTableRowElement>(
        'tr[data-player-outcome-row="Liddy"]'
      )
    );
    expect(outcomeRows).toHaveLength(3);
    expect(outcomeRows.every(row => row.hidden)).toBe(true);
    outcomes.open = true;
    outcomes.dispatchEvent(new Event('toggle'));
    expect(outcomeRows.every(row => !row.hidden)).toBe(true);
    updateGameStateDisplay();
    outcomes = overlay.querySelector<HTMLDetailsElement>(
      'details[data-player-outcomes="Liddy"]'
    )!;
    expect(outcomes.open).toBe(true);

    outcomeRows = Array.from(
      overlay.querySelectorAll<HTMLTableRowElement>(
        'tr[data-player-outcome-row="Liddy"]'
      )
    );
    expect(outcomeRows.every(row => !row.hidden)).toBe(true);
    expect(outcomes.querySelector('table')).toBeNull();
    expect(outcomeRows[0].closest('table')).toBe(
      overlay.querySelector('table')
    );

    const hands = Array.from(
      overlay.querySelectorAll('tr[data-player-outcome-row="Liddy"]')
    ).map(row => ({
      columns: row.querySelectorAll('td').length,
      chance: row.querySelector('td')?.textContent,
      tree: row.querySelector('[data-resource-outcome="tree"]')?.textContent,
      wheat: row.querySelector('[data-resource-outcome="wheat"]')?.textContent,
      total: row.querySelector('[data-hand-resource-total]')?.textContent,
    }));
    expect(hands).toEqual([
      { columns: 7, chance: '50%', tree: '3', wheat: '0', total: '3' },
      { columns: 7, chance: '30%', tree: '2', wheat: '0', total: '2' },
      { columns: 7, chance: '20%', tree: '1', wheat: '1', total: '2' },
    ]);
    expect(
      overlay.querySelector('[data-resource-total="tree"]')?.textContent
    ).toBe('2.3');
    expect(
      overlay.querySelector('[data-resource-total="wheat"]')?.textContent
    ).toBe('0.2');
    expect(
      overlay.querySelector('[data-total-resources-in-play]')?.textContent
    ).toBe('2.5');
  });
});
