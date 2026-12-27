import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import {
  showGameStateOverlay,
  setHistoryLoading,
  showYouPlayerDialog,
  updateGameStateDisplay,
} from '../overlay';
import { applyDevelopmentCardHandResolution } from '../chatParser';
import { ensurePlayerExists, game, resetGameState } from '../gameState';

describe('overlay history loader', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    resetGameState();
    // overlay.ts uses chrome.runtime.getURL for resource icons; stub it.
    (globalThis as any).chrome = { runtime: { getURL: (p: string) => p } };
  });

  it('shows a loader while history is loading and removes it when done (reload scenario)', () => {
    showGameStateOverlay();
    const overlay = document.getElementById('catan-game-state-overlay');
    expect(overlay).toBeTruthy();

    // content.ts flips this on right after a refresh while it scrolls the chat
    // and rebuilds resource counts.
    setHistoryLoading(true);
    expect(overlay!.textContent).toContain('Loading game history');
    expect(overlay!.querySelector('.catan-spinner')).toBeTruthy();

    // When the calculations finish the loader is replaced by the normal content.
    setHistoryLoading(false);
    expect(overlay!.textContent).not.toContain('Loading game history');
    expect(overlay!.querySelector('.catan-spinner')).toBeNull();
  });

  it('renders malicious player names as text, never HTML', () => {
    const maliciousName = '<img src=x onerror="window.injected=true">';
    ensurePlayerExists(maliciousName, '#3498db');

    showYouPlayerDialog();

    const button = document.querySelector<HTMLButtonElement>(
      '#player-buttons button'
    );
    expect(button).toBeTruthy();
    expect(button!.textContent).toBe(maliciousName);
    expect(button!.querySelector('img')).toBeNull();
    expect(button!.dataset.player).toBe(maliciousName);
  });

  it('collapses the information sections independently and preserves state on refresh', () => {
    game.hasRolledFirstDice = true;
    game.blockedDiceRolls = { 8: { wheat: 1 } };
    jest
      .spyOn(game.probableGameState, 'getUnknownTransactions')
      .mockReturnValue([
        {
          id: 'unknown-1',
          timestamp: Date.now(),
          thief: 'Alice',
          victim: 'Bob',
          isResolved: false,
        },
      ]);
    showGameStateOverlay();

    const overlay = document.getElementById('catan-game-state-overlay')!;
    const devCards = overlay.querySelector<HTMLDetailsElement>(
      '[data-collapsible-section="dev-cards"]'
    )!;
    const diceFrequency = overlay.querySelector<HTMLDetailsElement>(
      '[data-collapsible-section="dice-frequency"]'
    )!;
    const blockedRobber = overlay.querySelector<HTMLDetailsElement>(
      '[data-collapsible-section="blocked-robber"]'
    )!;
    const unknownTransactions = overlay.querySelector<HTMLDetailsElement>(
      '[data-collapsible-section="unknown-transactions"]'
    )!;

    devCards.open = false;
    blockedRobber.open = false;
    unknownTransactions.open = false;
    expect(diceFrequency.open).toBe(true);

    updateGameStateDisplay();

    expect(
      overlay.querySelector<HTMLDetailsElement>(
        '[data-collapsible-section="dev-cards"]'
      )!.open
    ).toBe(false);
    expect(
      overlay.querySelector<HTMLDetailsElement>(
        '[data-collapsible-section="dice-frequency"]'
      )!.open
    ).toBe(true);
    expect(
      overlay.querySelector<HTMLDetailsElement>(
        '[data-collapsible-section="blocked-robber"]'
      )!.open
    ).toBe(false);
    expect(
      overlay.querySelector<HTMLDetailsElement>(
        '[data-collapsible-section="unknown-transactions"]'
      )!.open
    ).toBe(false);
  });

  it('keeps new unknown transactions inside the collapsed section on refresh', () => {
    game.hasRolledFirstDice = true;
    const unresolvedTransactions = [
      {
        id: 'unknown-1',
        timestamp: Date.now(),
        thief: 'Alice',
        victim: 'Bob',
        isResolved: false,
      },
    ];
    jest
      .spyOn(game.probableGameState, 'getUnknownTransactions')
      .mockImplementation(() => unresolvedTransactions);

    showGameStateOverlay();
    const overlay = document.getElementById('catan-game-state-overlay')!;
    const section = overlay.querySelector<HTMLDetailsElement>(
      '[data-collapsible-section="unknown-transactions"]'
    )!;
    section.open = false;
    unresolvedTransactions.push({
      id: 'unknown-2',
      timestamp: Date.now(),
      thief: 'Carol',
      victim: 'Alice',
      isResolved: false,
    });

    updateGameStateDisplay();

    const refreshedSection = overlay.querySelector<HTMLDetailsElement>(
      '[data-collapsible-section="unknown-transactions"]'
    )!;
    const items = overlay.querySelectorAll('.unknown-transaction-item');
    expect(refreshedSection.open).toBe(false);
    expect(items).toHaveLength(2);
    items.forEach(item => expect(refreshedSection.contains(item)).toBe(true));
  });

  it('omits the development-card hand count text', () => {
    ensurePlayerExists('Alice');
    game.youPlayerName = 'Alice';
    game.hasRolledFirstDice = true;

    showGameStateOverlay();

    const overlay = document.getElementById('catan-game-state-overlay')!;
    expect(overlay.querySelector('[data-development-cards-held]')).toBeNull();
    expect(overlay.textContent).not.toContain(
      'You have 0 development cards in hand'
    );
    expect(overlay.textContent).not.toContain(
      'Cards in your hand are currently not counted'
    );
  });

  it('subtracts known cards in the current player hand from deck counts', () => {
    ensurePlayerExists('Alice');
    game.youPlayerName = 'Alice';
    game.hasRolledFirstDice = true;
    game.developmentCardBeliefs.recordPurchase('Alice');
    document.body.insertAdjacentHTML(
      'beforeend',
      '<img class="cardImage-xOi_TXOs" src="https://cdn.colonist.io/dist/assets/card_knight.a58573f2154fa93a6319.svg">'
    );

    showGameStateOverlay();

    const overlay = document.getElementById('catan-game-state-overlay')!;
    expect(
      overlay
        .querySelector('[data-development-card-count="knights"]')
        ?.textContent?.trim()
    ).toBe('13 of 14');
  });

  it('shows remaining-card and draw-probability ranges after a hidden purchase', () => {
    ensurePlayerExists('Alice');
    game.youPlayerName = 'Alice';
    game.hasRolledFirstDice = true;
    game.developmentCardBeliefs.recordPurchase('Alice');

    showGameStateOverlay();

    const overlay = document.getElementById('catan-game-state-overlay')!;
    expect(
      overlay
        .querySelector('[data-development-card-count="knights"]')
        ?.textContent?.trim()
    ).toBe('13 - 14 of 14');
    const total = overlay.querySelector<HTMLSpanElement>(
      '[data-development-card-count="knights"] span'
    )!;
    expect(total.textContent?.trim()).toBe('of 14');
    expect(total.style.color).toBe('rgb(136, 136, 136)');
    expect(total.style.fontWeight).toBe('normal');
    expect(
      overlay
        .querySelector('[data-development-card-probability="knights"]')
        ?.textContent?.trim()
    ).toBe('54.2 - 58.3%');
    expect(overlay.textContent?.match(/Next draw/g)).toHaveLength(1);
    expect(overlay.textContent).not.toContain('Draw:');
    const knightName = overlay.querySelector(
      '[data-development-card-name="knights"]'
    )!;
    const knightIcon = overlay.querySelector('img[alt="Knight"]')!;
    expect(
      knightName.compareDocumentPosition(knightIcon) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('reconciles hidden hands with Colonist development-card counts', () => {
    ensurePlayerExists('Alice');
    ensurePlayerExists('Bob');
    game.youPlayerName = 'Alice';
    game.hasRolledFirstDice = true;
    game.devCards = 22;
    game.developmentCardBeliefs.recordPurchase('Alice');
    game.developmentCardBeliefs.recordPurchase('Alice');
    game.developmentCardBeliefs.recordPurchase('Alice');
    game.developmentCardBeliefs.recordPlay('Alice', 'knights');
    document.body.insertAdjacentHTML(
      'beforeend',
      `<div data-player-information-container>
        <div data-player-color="1"><span>Alice</span>
          <div data-development-card><div>1</div></div></div>
        <div data-player-color="2"><span>Bob</span>
          <div data-development-card><div>0</div></div></div>
      </div>
      <img class="cardImage-xOi_TXOs" src="https://cdn.colonist.io/dist/assets/card_knight.a58573f2154fa93a6319.svg">`
    );

    applyDevelopmentCardHandResolution();
    showGameStateOverlay();

    const overlay = document.getElementById('catan-game-state-overlay')!;
    expect(
      game.players.find(player => player.name === 'Alice')?.developmentCardsHeld
    ).toBe(1);
    expect(
      overlay
        .querySelector('[data-development-card-count="knights"]')
        ?.textContent?.trim()
    ).toBe('11 - 12 of 14');
  });
});
