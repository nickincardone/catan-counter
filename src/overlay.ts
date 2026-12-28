import { game, setYouPlayer, markYouPlayerAsked } from './gameState.js';
import { downloadCurrentGameLog } from './messageLogger.js';
import type { DevelopmentCardType } from './developmentCardBeliefs.js';
import { ResourceObjectType } from './types.js';

// Chrome extension API type declaration
declare const chrome: {
  runtime: {
    getURL: (path: string) => string;
  };
};

// =============================================================================
// UTILITY FUNCTIONS
// =============================================================================

const RESOURCE_ICONS = {
  tree: 'tree.svg',
  brick: 'brick.svg',
  sheep: 'sheep.svg',
  wheat: 'wheat.svg',
  ore: 'ore.svg',
} as const;

const STYLES = {
  modalBackdrop: `
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: rgba(0, 0, 0, 0.5);
    z-index: 10002;
    display: flex;
    justify-content: center;
    align-items: center;
  `,
  modalDialog: `
    background: white;
    border-radius: 8px;
    padding: 20px;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
    max-width: 400px;
    width: 90%;
    font-family: Arial, sans-serif;
  `,
  primaryButton: `
    padding: 12px;
    border: 2px solid #3498db;
    background: #ecf0f1;
    border-radius: 6px;
    cursor: pointer;
    font-weight: bold;
    transition: all 0.2s;
  `,
  secondaryButton: `
    padding: 8px 16px;
    border: 1px solid #ccc;
    background: #f8f9fa;
    border-radius: 4px;
    cursor: pointer;
    color: #666;
  `,
  resolveButton: `
    position: absolute;
    top: 6px;
    right: 8px;
    background: #007bff;
    color: white;
    border: none;
    border-radius: 4px;
    padding: 4px 8px;
    font-size: 10px;
    cursor: pointer;
    opacity: 0.8;
  `,
};

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    character =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character]!
  );
}

/**
 * Format resource name with proper capitalization
 */
function formatResourceName(resource: string): string {
  return String(resource).charAt(0).toUpperCase() + String(resource).slice(1);
}

/**
 * Get resource icon URL
 */
function getResourceIconUrl(resource: keyof typeof RESOURCE_ICONS): string {
  return chrome.runtime.getURL(`assets/${RESOURCE_ICONS[resource]}`);
}

/**
 * Create a modal backdrop element
 */
function createModalBackdrop(): HTMLDivElement {
  const backdrop = document.createElement('div');
  backdrop.style.cssText = STYLES.modalBackdrop;
  return backdrop;
}

/**
 * Create a modal dialog element
 */
function createModalDialog(): HTMLDivElement {
  const dialog = document.createElement('div');
  dialog.style.cssText = STYLES.modalDialog;
  return dialog;
}

/**
 * Create a button element with hover effects
 */
function createButton(
  text: string,
  style: string,
  hoverStyle?: { background: string; color: string }
): HTMLButtonElement {
  const button = document.createElement('button');
  button.textContent = text;
  button.style.cssText = style;

  if (hoverStyle) {
    button.addEventListener('mouseover', () => {
      button.style.background = hoverStyle.background;
      button.style.color = hoverStyle.color;
    });
    button.addEventListener('mouseout', () => {
      button.style.background = '#ecf0f1';
      button.style.color = 'black';
    });
  }

  return button;
}

/**
 * Create a resource button with icon and probability
 */
function createResourceButton(
  resource: string,
  probability: number,
  onClick: () => void
): HTMLButtonElement {
  const button = document.createElement('button');
  button.setAttribute('data-resource', resource);
  button.style.cssText = `
    ${STYLES.primaryButton}
    display: flex;
    align-items: center;
    gap: 10px;
  `;

  const iconUrl = getResourceIconUrl(resource as keyof typeof RESOURCE_ICONS);
  button.innerHTML = `
    <img src="${iconUrl}" 
         style="width: 20px; height: 20px;" 
         alt="${resource}" />
    <span>${formatResourceName(resource)}</span>
    <span style="margin-left: auto; font-size: 12px; opacity: 0.7;">${(probability * 100).toFixed(1)}%</span>
  `;

  // Add hover effects
  button.addEventListener('mouseover', () => {
    button.style.background = '#3498db';
    button.style.color = 'white';
  });
  button.addEventListener('mouseout', () => {
    button.style.background = '#ecf0f1';
    button.style.color = 'black';
  });

  button.addEventListener('click', onClick);
  return button;
}

/**
 * Format probability text from resource probabilities
 */
function formatProbabilityText(
  resourceProbabilities: ResourceObjectType
): string {
  return Object.entries(resourceProbabilities)
    .filter(([_, probability]) => probability > 0)
    .sort(([_, a], [__, b]) => b - a)
    .map(([resource, probability]) => `${resource}: ${probability.toFixed(2)}`)
    .join(', ');
}

// =============================================================================
// MAIN OVERLAY FUNCTIONALITY
// =============================================================================

// Create draggable overlay for game state display
let gameStateOverlay: HTMLDivElement | null = null;
let isDragging = false;
let dragOffset = { x: 0, y: 0 };
let isMinimized = false;
let isResizing = false;
let currentScale = 1;
let resizeStartData = { x: 0, y: 0, scale: 1 };
let youPlayerSelectedCallback: (() => void) | null = null;
// True while content.ts is scrolling the chat to rebuild history after a page
// load/refresh. The overlay shows a loader instead of (stale/partial) counts.
let isLoadingHistory = false;

function createGameStateOverlay(): HTMLDivElement {
  const overlay = document.createElement('div');
  overlay.id = 'catan-game-state-overlay';
  overlay.style.cssText = `
    position: fixed;
    top: 20px;
    right: 20px;
    width: 450px;
    max-height: 1000px;
    background: white;
    border: 2px solid #333;
    border-radius: 8px;
    font-family: Arial, sans-serif;
    font-size: 12px;
    overflow: visible;
    z-index: 10000;
    box-shadow: 0 4px 8px rgba(0,0,0,0.3);
    color: black;
    transform-origin: top left;
    transform: scale(${currentScale});
  `;

  // Add drag and resize functionality
  overlay.addEventListener('mousedown', startDrag);
  document.addEventListener('mousemove', handleMouseMove);
  document.addEventListener('mouseup', stopDragAndResize);

  // Initial content
  updateOverlayContent(overlay);

  return overlay;
}

function startDrag(e: MouseEvent): void {
  if (!gameStateOverlay) return;

  const target = e.target as HTMLElement;

  // Check if clicking on resize handle
  if (target.classList.contains('resize-handle')) {
    isResizing = true;
    resizeStartData = {
      x: e.clientX,
      y: e.clientY,
      scale: currentScale,
    };
    e.preventDefault();
    return;
  }

  // Only allow dragging from the header
  const header = gameStateOverlay.querySelector('#overlay-header');
  if (
    !header?.contains(target) ||
    target.id === 'minimize-btn' ||
    target.id === 'save-log-btn'
  )
    return;

  isDragging = true;
  const rect = gameStateOverlay.getBoundingClientRect();
  dragOffset.x = e.clientX - rect.left;
  dragOffset.y = e.clientY - rect.top;

  // Prevent text selection while dragging
  e.preventDefault();
}

function handleMouseMove(e: MouseEvent): void {
  if (isResizing && gameStateOverlay) {
    const deltaX = e.clientX - resizeStartData.x;
    const deltaY = e.clientY - resizeStartData.y;
    const avgDelta = (deltaX + deltaY) / 2;

    // Calculate new scale (minimum 0.5, maximum 2.0)
    const scaleFactor = avgDelta / 300; // Adjust sensitivity
    currentScale = Math.max(
      0.5,
      Math.min(2.0, resizeStartData.scale + scaleFactor)
    );

    // Apply the new scale
    gameStateOverlay.style.transform = `scale(${currentScale})`;
    e.preventDefault();
    return;
  }

  if (!isDragging || !gameStateOverlay) return;

  const x = e.clientX - dragOffset.x;
  const y = e.clientY - dragOffset.y;

  // Keep overlay within viewport (accounting for scale)
  const scaledWidth = gameStateOverlay.offsetWidth * currentScale;
  const scaledHeight = gameStateOverlay.offsetHeight * currentScale;
  const maxX = window.innerWidth - scaledWidth;
  const maxY = window.innerHeight - scaledHeight;

  gameStateOverlay.style.left = Math.max(0, Math.min(x, maxX)) + 'px';
  gameStateOverlay.style.top = Math.max(0, Math.min(y, maxY)) + 'px';
  gameStateOverlay.style.right = 'auto'; // Remove right positioning when dragging
}

function stopDragAndResize(): void {
  isDragging = false;
  isResizing = false;
}

function getOrderedPlayers() {
  if (!game.youPlayerName) {
    return game.players;
  }

  const youPlayerIndex = game.players.findIndex(
    player => player.name === game.youPlayerName
  );

  if (youPlayerIndex === -1) {
    return game.players;
  }

  // Create ordered array: players after youPlayer, then players before youPlayer, then youPlayer
  const playersAfter = game.players.slice(youPlayerIndex + 1);
  const playersBefore = game.players.slice(0, youPlayerIndex);
  const youPlayer = game.players[youPlayerIndex];

  return [...playersAfter, ...playersBefore, youPlayer];
}

function generateResourceProbabilityTable(): string {
  if (!game.probableGameState || game.players.length === 0) {
    return '';
  }

  const resourceNames = ['tree', 'brick', 'sheep', 'wheat', 'ore'] as const;
  const resourceColors = [
    '#38c61b22',
    '#cc7b6422',
    '#8fb50e22',
    '#f4bb2522',
    '#9fa4a122',
  ];
  const resourceLabels = {
    tree: 'Wood',
    brick: 'Brick',
    sheep: 'Sheep',
    wheat: 'Wheat',
    ore: 'Ore',
  } as const;
  const possibleStates = game.probableGameState.getAllPossibleGameStates();
  const expectedColumnTotals: ResourceObjectType = {
    tree: 0,
    brick: 0,
    sheep: 0,
    wheat: 0,
    ore: 0,
  };
  const formatCount = (count: number): string =>
    Number(count.toFixed(2)).toString();

  let table =
    '<div style="margin-top: 15px;"><h4 style="margin: 0 0 10px 0; text-align: center;">Resource Probabilities</h4>';
  table +=
    '<p style="margin: 0 0 8px; text-align: center; font-size: 11px; color: #666;">Counts are guaranteed; + values are expected extra cards. Expand a player to see possible hands.</p>';
  table +=
    '<table style="width: 100%; border-collapse: collapse; margin: 10px 0;">';

  // Header row
  table += '<thead><tr style="background: #f5f5f5;">';
  table +=
    '<th style="padding: 8px; border: 1px solid #ddd; text-align: left;">Player</th>';

  resourceNames.forEach((resource, index) => {
    const cardsInPlay = game.gameResources[resource];
    const totalPossible = 19;

    table += `<th style="padding: 8px; border: 1px solid #ddd; text-align: center; background: ${resourceColors[index]};">
      <img src="${getResourceIconUrl(resource)}" 
           style="width: 14.5px; height: 20px;" 
           alt="${resource}" 
           title="${resource}" /><br>
      <small style="font-size: 9px; color: #666;">${cardsInPlay}/${totalPossible}</small>
    </th>`;
  });
  table +=
    '<th data-total-heading style="padding: 5px; border: 1px solid #e5e5e5; text-align: center; background: #fafafa; color: #888; font-size: 10px; font-weight: normal;">Total</th>';

  table += '</tr></thead><tbody>';

  // Player rows - using ordered players with youPlayer last
  const orderedPlayers = getOrderedPlayers();
  orderedPlayers.forEach(player => {
    const probabilities =
      game.probableGameState!.getPlayerResourceProbabilities(player.name);
    const outcomeMap = new Map<
      string,
      { additionalResources: ResourceObjectType; probability: number }
    >();

    possibleStates.forEach(({ gameState, probability }) => {
      const resources = gameState[player.name]?.resources;
      if (!resources) return;

      const additionalResources: ResourceObjectType = {
        tree: resources.tree - probabilities.minimumResources.tree,
        brick: resources.brick - probabilities.minimumResources.brick,
        sheep: resources.sheep - probabilities.minimumResources.sheep,
        wheat: resources.wheat - probabilities.minimumResources.wheat,
        ore: resources.ore - probabilities.minimumResources.ore,
      };
      const outcomeKey = resourceNames
        .map(resource => additionalResources[resource])
        .join(',');
      const existingOutcome = outcomeMap.get(outcomeKey);

      if (existingOutcome) {
        existingOutcome.probability += probability;
      } else {
        outcomeMap.set(outcomeKey, { additionalResources, probability });
      }
    });

    const outcomes = Array.from(outcomeMap.values()).sort(
      (a, b) => b.probability - a.probability
    );
    const expectedResourceCounts: ResourceObjectType = {
      tree: probabilities.minimumResources.tree,
      brick: probabilities.minimumResources.brick,
      sheep: probabilities.minimumResources.sheep,
      wheat: probabilities.minimumResources.wheat,
      ore: probabilities.minimumResources.ore,
    };
    outcomes.forEach(outcome => {
      resourceNames.forEach(resource => {
        expectedResourceCounts[resource] +=
          outcome.probability * outcome.additionalResources[resource];
      });
    });
    const playerTotal = resourceNames.reduce(
      (total, resource) => total + expectedResourceCounts[resource],
      0
    );
    resourceNames.forEach(resource => {
      expectedColumnTotals[resource] += expectedResourceCounts[resource];
    });

    table += `<tr data-player-row="${escapeHtml(player.name)}">`;
    table += `<td style="padding: 8px; border: 1px solid #ddd; font-weight: bold; color: ${escapeHtml(player.color)};">
      ${escapeHtml(player.name)}
      ${
        outcomes.length > 1
          ? `<details data-player-outcomes="${escapeHtml(player.name)}">
              <summary style="cursor: pointer; color: #555; font-size: 10px; font-weight: normal;">${outcomes.length} hands</summary>
            </details>`
          : ''
      }
    </td>`;

    resourceNames.forEach((resource, index) => {
      const resourceKey =
        resource as keyof typeof probabilities.minimumResources;
      const minCount = probabilities.minimumResources[resourceKey];
      const expectedAdditionalCards =
        expectedResourceCounts[resourceKey] - minCount;
      const displayText = `${minCount}${
        expectedAdditionalCards > 0
          ? ` <span style="color:rgb(47, 120, 23); font-size: 10px;">+${expectedAdditionalCards.toFixed(2)}</span>`
          : ''
      }`;

      table += `<td data-resource-minimum="${resource}" style="padding: 8px; border: 1px solid #ddd; text-align: center; width: 65px;background: ${resourceColors[index]}; font-weight: bold;">
        ${displayText}
      </td>`;
    });
    table += `<td data-player-resource-total style="padding: 5px; border: 1px solid #e5e5e5; text-align: center; background: #fafafa; color: #777; font-size: 11px;">${formatCount(playerTotal)}</td>`;

    table += '</tr>';

    if (outcomes.length > 1) {
      outcomes.forEach((outcome, outcomeIndex) => {
        table += `<tr data-hand-outcome="${outcomeIndex}" data-player-outcome-row="${escapeHtml(player.name)}" hidden>
          <td style="padding: 4px 8px; border: 1px solid #ddd; text-align: left; font-size: 11px;">${Number((outcome.probability * 100).toFixed(1))}%</td>
          ${resourceNames
            .map(
              (resource, index) =>
                `<td data-resource-outcome="${resource}" style="width: 65px; padding: 4px 8px; border: 1px solid #ddd; text-align: center; background: ${resourceColors[index]};">${probabilities.minimumResources[resource] + outcome.additionalResources[resource]}</td>`
            )
            .join('')}
          <td data-hand-resource-total style="padding: 4px 8px; border: 1px solid #e5e5e5; text-align: center; background: #fafafa; color: #777;">${resourceNames.reduce((total, resource) => total + probabilities.minimumResources[resource] + outcome.additionalResources[resource], 0)}</td>
        </tr>`;
      });
    }
  });

  const totalResourcesInPlay = resourceNames.reduce(
    (total, resource) => total + expectedColumnTotals[resource],
    0
  );
  table += '</tbody><tfoot>';
  table +=
    '<tr data-resource-totals style="background: #fafafa; color: #777; font-size: 11px;">';
  table +=
    '<th style="padding: 5px 8px; border: 1px solid #e5e5e5; text-align: left; font-weight: normal;">In play</th>';
  resourceNames.forEach(resource => {
    table += `<td data-resource-total="${resource}" style="padding: 5px; border: 1px solid #e5e5e5; text-align: center; background: #f7f7f7;">${formatCount(expectedColumnTotals[resource])}</td>`;
  });
  table += `<td data-total-resources-in-play style="padding: 5px; border: 1px solid #e5e5e5; text-align: center; background: #f3f3f3;">${formatCount(totalResourcesInPlay)}</td>`;
  table += '</tr></tfoot></table></div>';
  return table;
}

function generateDevCardsDisplay(): string {
  const devCardTypes = [
    { key: 'knights', name: 'Knight', icon: 'knight.svg' },
    { key: 'monopolies', name: 'Monopoly', icon: 'mono.svg' },
    { key: 'roadBuilders', name: 'Road Building', icon: 'rb.svg' },
    { key: 'yearOfPlenties', name: 'Year of Plenty', icon: 'yop.svg' },
    { key: 'victoryPoints', name: 'Victory Point', icon: 'vp.svg' },
  ];

  /**
   * Get dev card icon URL
   */
  const getDevCardIconUrl = (icon: string): string =>
    chrome.runtime.getURL(`assets/${icon}`);
  const drawRanges = game.developmentCardBeliefs.getDrawRanges();

  let display =
    '<details data-collapsible-section="dev-cards" open style="margin: 4px 0 15px;">';
  display += `<summary style="margin: 0 0 10px 0; text-align: center; cursor: pointer; font-weight: bold;">Development Cards Remaining: ${game.devCards}</summary>`;
  display +=
    '<div style="padding: 8px; background: #f8f9fa; border-radius: 6px; border: 1px solid #e9ecef;">';
  display +=
    '<table style="width: 100%; table-layout: fixed; border-collapse: collapse; text-align: center;"><thead><tr><th style="width: 58px;"></th>';

  devCardTypes.forEach(cardType => {
    display += `
      <th data-development-card-name="${cardType.key}" style="padding: 2px; vertical-align: top; font-size: 8px; font-weight: normal; color: #666;">
        <div>${cardType.name}</div>
        <img src="${getDevCardIconUrl(cardType.icon)}"
             style="width: 24px; height: 32px; margin-top: 3px;"
             alt="${cardType.name}"
             title="${cardType.name}" />
      </th>
    `;
  });
  display += '</tr></thead><tbody>';

  display +=
    '<tr><th scope="row" style="padding: 5px 2px; text-align: left; font-size: 8px; font-weight: normal; color: #666;">Remaining</th>';
  devCardTypes.forEach(cardType => {
    const total =
      cardType.key === 'knights'
        ? 14
        : cardType.key === 'victoryPoints'
          ? 5
          : 2;
    const range = drawRanges[cardType.key as DevelopmentCardType];
    const countText =
      range.minCount === range.maxCount
        ? `${range.minCount}`
        : `${range.minCount} - ${range.maxCount}`;

    display += `
      <td data-development-card-count="${cardType.key}" style="padding: 5px 2px; font-size: 9px; font-weight: bold; color: #2c3e50;">
        ${countText}<span style="font-size: 8px; font-weight: normal; color: #888;"> of ${total}</span>
      </td>
    `;
  });
  display += '</tr><tr>';
  display +=
    '<th scope="row" style="padding: 5px 2px; text-align: left; font-size: 8px; font-weight: normal; color: #666;">Next draw</th>';

  devCardTypes.forEach(cardType => {
    const range = drawRanges[cardType.key as DevelopmentCardType];
    const probabilityText =
      range.minProbability === range.maxProbability
        ? `${(range.minProbability * 100).toFixed(1)}%`
        : `${(range.minProbability * 100).toFixed(1)} - ${(range.maxProbability * 100).toFixed(1)}%`;

    display += `
      <td data-development-card-probability="${cardType.key}" style="padding: 5px 2px; font-size: 8px; color: #666; white-space: nowrap;">
        ${probabilityText}
      </td>
    `;
  });

  display += '</tr></tbody></table></div></details>';
  return display;
}

function generateDiceChart(): string {
  const maxRolls = Math.max(...Object.values(game.diceRolls), 1);
  const chartHeight = 120;

  let chart =
    '<details data-collapsible-section="dice-frequency" open style="margin: 15px 0;"><summary style="margin: 0 0 10px 0; text-align: center; cursor: pointer; font-weight: bold;">Dice Roll Frequency</summary>';
  chart +=
    '<div style="display: flex; align-items: end; justify-content: space-between; height: ' +
    chartHeight +
    'px; border-bottom: 2px solid #333; padding: 0 5px;">';

  for (let i = 2; i <= 12; i++) {
    const rolls = game.diceRolls[i as keyof typeof game.diceRolls];
    const barHeight =
      maxRolls > 0 ? (rolls / maxRolls) * (chartHeight - 20) : 0;
    const barColor =
      i === 7 ? '#ff6b6b' : i === 6 || i === 8 ? '#4ecdc4' : '#45b7d1';

    chart += `
      <div style="display: flex; flex-direction: column; align-items: center; min-width: 25px;">
        <div style="font-size: 10px; font-weight: bold; margin-bottom: 2px;">${rolls}</div>
        <div style="
          width: 20px; 
          height: ${barHeight}px; 
          background: ${barColor}; 
          border-radius: 2px 2px 0 0;
          display: flex;
          align-items: end;
          justify-content: center;
          margin-bottom: 2px;
        "></div>
        <div style="font-size: 10px; font-weight: bold;">${i}</div>
      </div>
    `;
  }

  chart += '</div></details>';
  return chart;
}

function generateBlockedDiceDisplay(): string {
  const blockedEntries: Array<{
    number: number;
    resource: string;
    count: number;
  }> = [];

  Object.entries(game.blockedDiceRolls).forEach(([diceNumber, resources]) => {
    Object.entries(resources).forEach(([resource, count]) => {
      if (count > 0) {
        blockedEntries.push({
          number: parseInt(diceNumber),
          resource,
          count,
        });
      }
    });
  });

  if (blockedEntries.length === 0) return '';

  blockedEntries.sort((a, b) => {
    if (a.number !== b.number) {
      return a.number - b.number;
    }
    return a.resource.localeCompare(b.resource);
  });

  const totalBlocked = blockedEntries.reduce(
    (total, entry) => total + entry.count,
    0
  );
  const blockedByNumber = new Map<number, typeof blockedEntries>();
  blockedEntries.forEach(entry => {
    const entries = blockedByNumber.get(entry.number) ?? [];
    entries.push(entry);
    blockedByNumber.set(entry.number, entries);
  });

  let display = `
    <details data-collapsible-section="blocked-robber" open
      style="margin: 15px 0; overflow: hidden; border: 1px solid #ead2c4; border-radius: 8px; background: #fffaf7;">
      <summary style="display: flex; align-items: center; gap: 8px; padding: 10px 12px; cursor: pointer; color: #7f3024; background: linear-gradient(110deg, #fff4e8, #fff1f2); font-weight: bold;">
        <span aria-hidden="true" style="font-size: 15px;">🔒</span>
        <span style="flex: 1;">Blocked by Robber</span>
        <span style="padding: 3px 8px; border-radius: 12px; color: #8f3124; background: #ffe3d5; font-size: 10px; font-weight: bold;">
          ${totalBlocked} blocked
        </span>
      </summary>
      <div style="padding: 5px 12px 9px; color: #54443d; background: #fffaf7; font-size: 12px; line-height: 1.4;">
        <div style="padding: 3px 0 7px; color: #8a746b; font-size: 10px;">
          Blocked production, grouped by dice roll
        </div>`;

  Array.from(blockedByNumber.entries()).forEach(([number, entries], index) => {
    display += `
      <div data-blocked-dice-roll="${number}" style="display: flex; align-items: center; gap: 10px; padding: 8px 0; ${index < blockedByNumber.size - 1 ? 'border-bottom: 1px solid #f0e2da;' : ''}">
        <div style="display: flex; flex: 0 0 38px; flex-direction: column; align-items: center; justify-content: center; width: 38px; height: 38px; border: 1px solid #f0cbb9; border-radius: 8px; color: #8f3124; background: #fff1e9;">
          <strong style="font-size: 15px; line-height: 17px;">${number}</strong>
          <span style="font-size: 7px; letter-spacing: 0.6px;">ROLL</span>
        </div>
        <div style="display: flex; flex: 1; flex-wrap: wrap; gap: 6px;">
          ${entries
            .map(entry => {
              const hasIcon = Object.prototype.hasOwnProperty.call(
                RESOURCE_ICONS,
                entry.resource
              );
              const icon = hasIcon
                ? `<img src="${getResourceIconUrl(entry.resource as keyof typeof RESOURCE_ICONS)}" alt="" style="width: 18px; height: 18px; object-fit: contain;">`
                : '';
              return `
                <div data-blocked-resource="${escapeHtml(entry.resource)}" style="display: inline-flex; align-items: center; gap: 5px; min-height: 28px; padding: 4px 7px; border: 1px solid #f0e2da; border-radius: 6px; background: #fff;">
                  ${icon}
                  <span>${escapeHtml(formatResourceName(entry.resource))}</span>
                  <strong style="margin-left: 2px; color: #8f3124;">×${entry.count}</strong>
                </div>`;
            })
            .join('')}
        </div>
      </div>`;
  });

  display += '</div></details>';

  return display;
}

function generateUnknownTransactionsDisplay(): string {
  const unresolvedTransactions = game.probableGameState
    .getUnknownTransactions()
    .filter(t => !t.isResolved);

  if (unresolvedTransactions.length === 0) {
    return '';
  }

  let display =
    '<details data-collapsible-section="unknown-transactions" open style="margin: 15px 0 4px; padding: 10px; background: #fff3cd; border: 1px solid #ffeaa7; border-radius: 6px;">';
  display +=
    '<summary style="margin: 0; color: #856404; cursor: pointer; font-weight: bold;">🔍 Unknown Transactions</summary>';
  display += '<div style="padding-top: 10px;">';

  unresolvedTransactions.forEach(transaction => {
    const timestamp = new Date(transaction.timestamp).toLocaleTimeString();
    display += `<div 
      class="unknown-transaction-item" 
      data-transaction-id="${transaction.id}"
      style="
        margin-bottom: 8px; 
        padding: 8px; 
        background: white; 
        border-radius: 4px; 
        font-size: 11px; 
        cursor: pointer;
        transition: background-color 0.2s ease;
        border: 1px solid transparent;
      "
      onmouseover="this.style.backgroundColor='#f8f9fa'; this.style.borderColor='#007bff';"
      onmouseout="this.style.backgroundColor='white'; this.style.borderColor='transparent';"
      title="Click to resolve this transaction"
    >`;
    display += `<strong>${transaction.thief}</strong> stole from <strong>${transaction.victim}</strong> `;
    display += `<span style="color: #666;">(${timestamp})</span><br>`;

    const transactionResourceProbabilities =
      game.probableGameState.getTransactionResourceProbabilities(
        transaction.id
      );

    if (transactionResourceProbabilities) {
      const probabilityText = formatProbabilityText(
        transactionResourceProbabilities
      );

      if (probabilityText) {
        display += `<small style="color: #666;">Could be: ${probabilityText}</small>`;
      }
    }

    display += '</div>';
  });

  display += '</div></details>';
  return display;
}

/**
 * Show modal for manually resolving an unknown transaction
 */
function showTransactionResolutionModal(transactionId: string): void {
  const transaction =
    game.probableGameState.getUnknownTransaction(transactionId);
  if (!transaction) {
    console.error(`Transaction ${transactionId} not found`);
    return;
  }

  const transactionResourceProbabilities =
    game.probableGameState.getTransactionResourceProbabilities(transactionId);

  if (!transactionResourceProbabilities) {
    console.error(
      `No resource probabilities found for transaction ${transactionId}`
    );
    return;
  }

  // Get only the resources that are possible (probability > 0)
  const possibleResources = Object.entries(transactionResourceProbabilities)
    .filter(([_, probability]) => probability > 0)
    .sort(([_, a], [__, b]) => b - a); // Sort by probability descending

  if (possibleResources.length === 0) {
    console.error(
      `No possible resources found for transaction ${transactionId}`
    );
    return;
  }

  const backdrop = createModalBackdrop();
  const dialog = createModalDialog();

  dialog.innerHTML = `
    <h3 style="margin: 0 0 15px 0; color: #2c3e50;">🔍 Resolve Unknown Transaction</h3>
    <p style="margin: 0 0 15px 0; color: #555;">
      <strong>${transaction.thief}</strong> stole from <strong>${transaction.victim}</strong><br>
      <small style="color: #666;">What resource was stolen?</small>
    </p>
    <div id="resource-buttons" style="display: flex; flex-direction: column; gap: 10px;">
    </div>
    <div style="margin-top: 15px; display: flex; justify-content: flex-end;">
      <button 
        id="cancel-resolve-btn"
        style="${STYLES.secondaryButton}"
      >Cancel</button>
    </div>
  `;

  const resourceButtonsContainer = dialog.querySelector('#resource-buttons');

  // Create resource buttons
  possibleResources.forEach(([resource, probability]) => {
    const button = createResourceButton(resource, probability, () => {
      resolveTransaction(transactionId, resource as keyof ResourceObjectType);
      document.body.removeChild(backdrop);
    });
    resourceButtonsContainer?.appendChild(button);
  });

  backdrop.appendChild(dialog);
  document.body.appendChild(backdrop);

  // Add cancel button handler
  const cancelBtn = dialog.querySelector('#cancel-resolve-btn');
  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => {
      document.body.removeChild(backdrop);
    });
  }

  // Close on backdrop click
  backdrop.addEventListener('click', e => {
    if (e.target === backdrop) {
      document.body.removeChild(backdrop);
    }
  });
}

/**
 * Resolve a transaction with the specified resource
 */
function resolveTransaction(
  transactionId: string,
  resource: keyof ResourceObjectType
): void {
  const success = game.probableGameState.resolveUnknownTransaction(
    transactionId,
    resource
  );

  if (success) {
    console.log(
      `✅ Manually resolved transaction ${transactionId} with resource: ${resource}`
    );
    // Update the display to reflect the resolution
    updateGameStateDisplay();
  } else {
    console.error(
      `❌ Failed to resolve transaction ${transactionId} with resource: ${resource}`
    );
  }
}

function generateMainContent(): string {
  return `
    ${generateResourceProbabilityTable()}
    ${generateUnknownTransactionsDisplay()}
    ${generateDevCardsDisplay()}
    ${generateDiceChart()}
    ${generateBlockedDiceDisplay()}
  `;
}

function generateLoadingContent(): string {
  return `
    <div style="
      text-align: center;
      padding: 40px 20px;
      color: #666;
      font-size: 14px;
      line-height: 1.5;
    ">
      <style>@keyframes catan-spin { to { transform: rotate(360deg); } }</style>
      <div class="catan-spinner" style="
        width: 40px;
        height: 40px;
        margin: 0 auto 18px;
        border: 4px solid #e0e0e0;
        border-top-color: #2c3e50;
        border-radius: 50%;
        animation: catan-spin 0.8s linear infinite;
      "></div>
      <div style="font-weight: bold; margin-bottom: 8px; color: #2c3e50;">
        Loading game history…
      </div>
      <div>
        Scrolling the chat and rebuilding resource counts.
      </div>
    </div>
  `;
}

function generateWaitingContent(): string {
  return `
    <div style="
      text-align: center; 
      padding: 40px 20px; 
      color: #666;
      font-size: 14px;
      line-height: 1.5;
    ">
      <div style="font-size: 48px; margin-bottom: 20px;">🎲</div>
      <div style="font-weight: bold; margin-bottom: 10px; color: #2c3e50;">
        Waiting for first dice roll...
      </div>
      <div>
        The counter will start tracking resources once the first dice is rolled in the game.
      </div>
    </div>
  `;
}

function updateOverlayContent(overlay: HTMLDivElement): void {
  const sectionOpenStates = new Map(
    Array.from(
      overlay.querySelectorAll<HTMLDetailsElement>(
        'details[data-collapsible-section]'
      )
    ).map(details => [details.dataset.collapsibleSection!, details.open])
  );
  const playerOutcomeOpenStates = new Map(
    Array.from(
      overlay.querySelectorAll<HTMLDetailsElement>(
        'details[data-player-outcomes]'
      )
    ).map(details => [details.dataset.playerOutcomes!, details.open])
  );
  const contentDisplay = isMinimized ? 'none' : 'block';
  const mainContent = isLoadingHistory
    ? generateLoadingContent()
    : game.hasRolledFirstDice
      ? generateMainContent()
      : generateWaitingContent();

  overlay.innerHTML = `
    <div id="overlay-header" style="
      background: #2c3e50; 
      color: white; 
      padding: 10px; 
      border-radius: 6px 6px ${isMinimized ? '6px 6px' : '0 0'}; 
      display: flex; 
      justify-content: space-between; 
      align-items: center;
      cursor: move;
      user-select: none;
    ">
      <div style="font-weight: bold;">🎲 Catan Counter</div>
      <div style="display: flex; align-items: center; gap: 2px;">
        <button id="save-log-btn" style="
          background: none;
          border: none;
          color: white;
          cursor: pointer;
          font-size: 14px;
          padding: 2px 6px;
          border-radius: 3px;
        " title="Download this game's chat log as JSON">💾</button>
        <button id="minimize-btn" style="
          background: none;
          border: none;
          color: white;
          cursor: pointer;
          font-size: 16px;
          padding: 2px 6px;
          border-radius: 3px;
        " title="${isMinimized ? 'Expand' : 'Minimize'}">${isMinimized ? '□' : '−'}</button>
      </div>
    </div>
    
    <div id="overlay-content" style="display: ${contentDisplay}; padding: 15px; max-height: 800px; overflow-y: auto; position: relative;">
      ${mainContent}
      <div class="resize-handle" style="
        position: absolute;
        bottom: 0;
        right: 0;
        width: 20px;
        height: 20px;
        cursor: nw-resize;
        background: linear-gradient(-45deg, transparent 0%, transparent 30%, #ccc 30%, #ccc 40%, transparent 40%, transparent 60%, #ccc 60%, #ccc 70%, transparent 70%);
        border-radius: 0 0 6px 0;
      " title="Drag to resize"></div>
    </div>
  `;

  overlay
    .querySelectorAll<HTMLDetailsElement>('details[data-collapsible-section]')
    .forEach(details => {
      const previousState = sectionOpenStates.get(
        details.dataset.collapsibleSection!
      );
      if (previousState !== undefined) details.open = previousState;
    });

  overlay
    .querySelectorAll<HTMLDetailsElement>('details[data-player-outcomes]')
    .forEach(details => {
      const previousState = playerOutcomeOpenStates.get(
        details.dataset.playerOutcomes!
      );
      if (previousState !== undefined) details.open = previousState;

      const updateOutcomeRows = (): void => {
        overlay
          .querySelectorAll<HTMLTableRowElement>('tr[data-player-outcome-row]')
          .forEach(row => {
            if (
              row.dataset.playerOutcomeRow === details.dataset.playerOutcomes
            ) {
              row.hidden = !details.open;
            }
          });
      };

      details.addEventListener('toggle', updateOutcomeRows);
      updateOutcomeRows();
    });

  // Add minimize button functionality
  const minimizeBtn = overlay.querySelector(
    '#minimize-btn'
  ) as HTMLButtonElement;
  if (minimizeBtn) {
    minimizeBtn.addEventListener('click', e => {
      e.stopPropagation(); // Prevent dragging when clicking minimize
      toggleMinimize();
    });
  }

  // Add save-log button functionality
  const saveLogBtn = overlay.querySelector(
    '#save-log-btn'
  ) as HTMLButtonElement;
  if (saveLogBtn) {
    saveLogBtn.addEventListener('click', e => {
      e.stopPropagation(); // Prevent dragging when clicking save
      downloadCurrentGameLog();
    });
  }

  // Add event listeners for transaction items
  const transactionItems = overlay.querySelectorAll(
    '.unknown-transaction-item'
  );
  transactionItems.forEach(item => {
    item.addEventListener('click', e => {
      const transactionId = item.getAttribute('data-transaction-id');
      if (transactionId) {
        showTransactionResolutionModal(transactionId);
      }
    });
  });
}

function toggleMinimize(): void {
  isMinimized = !isMinimized;
  if (gameStateOverlay) {
    updateOverlayContent(gameStateOverlay);
  }
}

export function showGameStateOverlay(): void {
  if (!gameStateOverlay || !document.body.contains(gameStateOverlay)) {
    gameStateOverlay = createGameStateOverlay();
    document.body.appendChild(gameStateOverlay);
  } else {
    updateOverlayContent(gameStateOverlay);
    gameStateOverlay.style.display = 'block';
  }
}

export function hideGameStateOverlay(): void {
  if (gameStateOverlay) {
    gameStateOverlay.style.display = 'none';
  }
}

export function updateGameStateDisplay(): void {
  if (gameStateOverlay && gameStateOverlay.style.display !== 'none') {
    updateOverlayContent(gameStateOverlay);
    // Reapply the current scale after updating content
    gameStateOverlay.style.transform = `scale(${currentScale})`;
  }
}

export function setYouPlayerSelectedCallback(callback: () => void): void {
  youPlayerSelectedCallback = callback;
}

/**
 * Toggle the "loading game history" state. While true the overlay shows a
 * spinner instead of the resource tables, since the counts are still being
 * rebuilt by scrolling the chat (see content.ts loadChatHistory).
 */
export function setHistoryLoading(loading: boolean): void {
  isLoadingHistory = loading;
  if (gameStateOverlay) {
    updateOverlayContent(gameStateOverlay);
  }
}

export function showYouPlayerDialog(): void {
  if (game.players.length === 0) return;

  // Mark that we've asked to prevent multiple dialogs
  markYouPlayerAsked();

  // Create modal backdrop
  const backdrop = document.createElement('div');
  backdrop.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: rgba(0, 0, 0, 0.5);
    z-index: 10001;
    display: flex;
    justify-content: center;
    align-items: center;
  `;

  // Create dialog
  const dialog = document.createElement('div');
  dialog.style.cssText = `
    background: white;
    border-radius: 8px;
    padding: 20px;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
    max-width: 400px;
    width: 90%;
    font-family: Arial, sans-serif;
  `;

  dialog.innerHTML = `
    <h3 style="margin: 0 0 15px 0; color: #2c3e50;">🎲 Catan Counter Setup</h3>
    <p style="margin: 0 0 20px 0; color: #555;">
      Which player are you? This helps the extension track when resources are stolen "from you".
    </p>
    <div id="player-buttons" style="display: flex; flex-direction: column; gap: 10px;"></div>
  `;

  const playerButtons = dialog.querySelector('#player-buttons');
  if (playerButtons) {
    game.players.forEach(player => {
      const button = document.createElement('button');
      button.dataset.player = player.name;
      button.style.cssText = `
        padding: 12px;
        border: 2px solid #3498db;
        background: #ecf0f1;
        border-radius: 6px;
        cursor: pointer;
        font-weight: bold;
        transition: all 0.2s;
      `;
      button.textContent = player.name;
      button.addEventListener('mouseover', () => {
        button.style.background = '#3498db';
        button.style.color = 'white';
      });
      button.addEventListener('mouseout', () => {
        button.style.background = '#ecf0f1';
        button.style.color = 'black';
      });
      playerButtons.appendChild(button);
    });
  }

  backdrop.appendChild(dialog);
  document.body.appendChild(backdrop);

  // Add click handlers
  const buttons = dialog.querySelectorAll('[data-player]');
  buttons.forEach(button => {
    button.addEventListener('click', () => {
      const playerName = button.getAttribute('data-player');
      if (playerName) {
        setYouPlayer(playerName);
        console.log(`🎯 "You" player set to: ${playerName}`);
        document.body.removeChild(backdrop);

        // Trigger reprocessing callback if provided
        if (youPlayerSelectedCallback) {
          youPlayerSelectedCallback();
        }
      }
    });
  });

  // Close on backdrop click
  backdrop.addEventListener('click', e => {
    if (e.target === backdrop) {
      document.body.removeChild(backdrop);
    }
  });
}
