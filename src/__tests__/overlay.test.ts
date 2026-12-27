import { describe, it, expect, beforeEach } from '@jest/globals';
import {
  showGameStateOverlay,
  setHistoryLoading,
  showYouPlayerDialog,
  updateGameStateDisplay,
} from '../overlay';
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

    devCards.open = false;
    blockedRobber.open = false;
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
  });
});
