import { DiscoveryCardType, ResourceObjectType } from './types.js';

export const RESOURCE_STRING =
  'img[alt="grain"], img[alt="wool"], img[alt="lumber"], img[alt="brick"], img[alt="ore"], img[alt="Grain"], img[alt="Wool"], img[alt="Lumber"], img[alt="Brick"], img[alt="Ore"]';
export const DEVELOPMENT_CARD_IMAGE_SELECTOR = 'img[class^="cardImage-"]';

export function findChatContainer(): HTMLElement | null {
  // Colonist renders the chat log as a virtual scroller whose children are the
  // individual message rows, each tagged with a `data-index`. Find any rendered
  // row and return its parent (the scroller) so callers can iterate its children
  // and observe it for newly added messages.
  //
  // We intentionally do NOT key off the "Learn how to play in the rulebook"
  // (a[href="#open-rulebook"]) welcome message: it only lives at the top of the
  // log and scrolls out of the virtualized DOM as the game progresses, so relying
  // on it left the overlay unable to attach after a mid-game page refresh.
  const firstMessageRow = document.querySelector('[data-index]');
  return firstMessageRow ? firstMessageRow.parentElement : null;
}

/**
 * Read each player's current resource-card count from colonist's player panel
 * (`[data-player-information-container]` -> one `[data-player-color]` block per
 * player, each containing a `[data-resource-card]` count). Returns a map of
 * player name -> card count for the requested players only.
 *
 * These counts are the signal the chat alone can't provide: combined with the
 * variant engine they let `pruneByHandCounts` resolve steals (e.g. after a
 * monopoly). Block-to-name matching uses the known player names (longest match
 * first) to avoid partial-name collisions.
 */
export function getPlayerCardCounts(playerNames: string[]): {
  [playerName: string]: number;
} {
  const counts: { [playerName: string]: number } = {};
  const container = document.querySelector(
    '[data-player-information-container]'
  );
  if (!container) return counts;

  const blocks = container.querySelectorAll<HTMLElement>('[data-player-color]');
  blocks.forEach(block => {
    const text = block.textContent || '';
    const name = playerNames
      .filter(n => text.includes(n))
      .sort((a, b) => b.length - a.length)[0];
    if (!name) return;

    const cardEl = block.querySelector('[data-resource-card]');
    const count = parseInt(cardEl?.textContent?.trim() ?? '', 10);
    if (!Number.isNaN(count)) {
      counts[name] = count;
    }
  });

  return counts;
}

export function getPlayerDevelopmentCardCounts(playerNames: string[]): {
  [playerName: string]: number;
} {
  const counts: { [playerName: string]: number } = {};
  const container = document.querySelector(
    '[data-player-information-container]'
  );
  if (!container) return counts;

  const blocks = container.querySelectorAll<HTMLElement>('[data-player-color]');
  blocks.forEach(block => {
    const text = block.textContent || '';
    const name = playerNames
      .filter(playerName => text.includes(playerName))
      .sort((a, b) => b.length - a.length)[0];
    if (!name) return;

    const cardElement = block.querySelector('[data-development-card]');
    const count = parseInt(cardElement?.textContent?.trim() ?? '', 10);
    if (!Number.isNaN(count)) {
      counts[name] = count;
    }
  });

  return counts;
}

export function getDevelopmentCardCountsInHand(
  playerName: string
): DiscoveryCardType {
  const inventory = document.getElementById('player-card-inventory');
  if (inventory) {
    return getDevelopmentCardCountsFromImages(
      inventory.querySelectorAll<HTMLImageElement>(
        DEVELOPMENT_CARD_IMAGE_SELECTOR
      )
    );
  }

  const playerBlock = Array.from(
    document.querySelectorAll<HTMLElement>(
      '[data-player-information-container] [data-player-color]'
    )
  ).find(block => (block.textContent || '').includes(playerName));

  return getDevelopmentCardCountsFromImages(
    playerBlock?.querySelectorAll<HTMLImageElement>(
      DEVELOPMENT_CARD_IMAGE_SELECTOR
    ) ?? []
  );
}

function getDevelopmentCardCountsFromImages(
  images: Iterable<HTMLImageElement>
): DiscoveryCardType {
  const counts: DiscoveryCardType = {
    knights: 0,
    victoryPoints: 0,
    yearOfPlenties: 0,
    roadBuilders: 0,
    monopolies: 0,
  };

  for (const image of images) {
    const source = [
      image.currentSrc,
      image.getAttribute('src'),
      image.getAttribute('alt'),
      image.getAttribute('title'),
      image.getAttribute('aria-label'),
      typeof image.className === 'string' ? image.className : '',
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_');
    const hasToken = (token: string) =>
      source.includes(`_${token}_`) ||
      source.startsWith(`${token}_`) ||
      source.endsWith(`_${token}`);

    if (source.includes('knight')) counts.knights++;
    else if (
      source.includes('victory_point') ||
      source.includes('victorypoint') ||
      hasToken('vp')
    ) {
      counts.victoryPoints++;
    } else if (
      source.includes('year_of_plenty') ||
      source.includes('yearofplenty') ||
      hasToken('yop')
    ) {
      counts.yearOfPlenties++;
    } else if (
      source.includes('road_building') ||
      source.includes('roadbuilding') ||
      source.includes('road_builder') ||
      source.includes('roadbuilder') ||
      hasToken('rb')
    ) {
      counts.roadBuilders++;
    } else if (source.includes('monopoly') || source.includes('mono')) {
      counts.monopolies++;
    }
  }

  return counts;
}

export function getPlayerName(element: HTMLElement): string | null {
  const playerSpan = element.querySelector(
    'span[style*="font-weight:600"], span[style*="font-weight: 600"]'
  );
  return playerSpan?.textContent?.trim() || null;
}

export function getPlayerColor(element: HTMLElement): string {
  const playerSpan = element.querySelector(
    'span[style*="font-weight:600"], span[style*="font-weight: 600"]'
  ) as HTMLElement;
  return playerSpan ? playerSpan.style.color || '#000' : '#000';
}

/** Detect the current player from the page header or the bottom player row. */
export function getCurrentPlayerFromPage(
  playerNames: string[] = []
): string | null {
  const headerElement = document.getElementsByClassName(
    'web-header-username'
  )[0];
  const currentPlayer = headerElement?.textContent?.trim() || null;
  if (currentPlayer && playerNames.includes(currentPlayer)) {
    console.log(`🎯 Auto-detected current player: ${currentPlayer}`);
    return currentPlayer;
  }

  const playerBlocks = document
    .querySelector('[data-player-information-container]')
    ?.querySelectorAll<HTMLElement>('[data-player-color]');
  const bottomPlayerBlock = playerBlocks?.item((playerBlocks.length ?? 0) - 1);
  const bottomPlayerText = bottomPlayerBlock?.textContent ?? '';
  const bottomPlayer = playerNames
    .filter(name => name && bottomPlayerText.includes(name))
    .sort((a, b) => b.length - a.length)[0];

  if (bottomPlayer) {
    console.log(
      `🎯 Auto-detected current player from bottom row: ${bottomPlayer}`
    );
    return bottomPlayer;
  }

  console.log('🔍 Could not detect the current player from the page');
  return null;
}

export function getDiceRollTotal(element: HTMLElement): number | null {
  const diceImages = element.querySelectorAll('img[alt^="dice_"]');
  if (diceImages.length === 2) {
    const dice1 = parseInt(
      diceImages[0].getAttribute('alt')?.replace('dice_', '') || '0'
    );
    const dice2 = parseInt(
      diceImages[1].getAttribute('alt')?.replace('dice_', '') || '0'
    );
    return dice1 + dice2;
  }
  return null;
}

export function getResourceType(
  element: HTMLElement
): keyof ResourceObjectType | null {
  const resourceImg = element.querySelector(RESOURCE_STRING);
  if (resourceImg) {
    const alt = resourceImg.getAttribute('alt');
    return getResourceTypeFromAlt(alt);
  }
  return null;
}

export function getResourceTypeFromAlt(
  alt: string | null
): keyof ResourceObjectType | null {
  if (!alt) return null;

  switch (alt.toLowerCase()) {
    case 'grain':
      return 'wheat';
    case 'wool':
      return 'sheep';
    case 'lumber':
      return 'tree';
    case 'brick':
      return 'brick';
    case 'ore':
      return 'ore';
    default:
      return null;
  }
}

export function getTradePartner(element: HTMLElement): string | null {
  const spans = element.querySelectorAll(
    'span[style*="font-weight:600"], span[style*="font-weight: 600"]'
  );
  return spans.length > 1 ? spans[1].textContent || null : null;
}

export function getResourcesFromImages(
  element: HTMLElement,
  stopAt?: string
): { [key in keyof ResourceObjectType]: number } {
  const resources = { sheep: 0, wheat: 0, brick: 0, tree: 0, ore: 0 };
  const selector = RESOURCE_STRING;

  let targetElement = element;

  // If stopAt is provided, create a truncated element
  if (stopAt) {
    const htmlContent = element.innerHTML;
    const stopIndex = htmlContent.indexOf(stopAt);
    if (stopIndex !== -1) {
      const tempDiv = document.createElement('div');
      tempDiv.innerHTML = htmlContent.substring(0, stopIndex);
      targetElement = tempDiv;
    }
  }

  const images = targetElement.querySelectorAll(selector);

  images.forEach(img => {
    const alt = img.getAttribute('alt')?.toLowerCase();
    switch (alt) {
      case 'grain':
        resources.wheat++;
        break;
      case 'wool':
        resources.sheep++;
        break;
      case 'lumber':
        resources.tree++;
        break;
      case 'brick':
        resources.brick++;
        break;
      case 'ore':
        resources.ore++;
        break;
    }
  });

  return resources;
}

/**
 * Parse trade resources from HTML element by splitting on text markers
 */
export function parseTradeResources(element: HTMLElement): {
  gave: Partial<ResourceObjectType>;
  got: Partial<ResourceObjectType>;
} | null {
  const elementHTML = element.innerHTML;

  const gaveEndIndex = elementHTML.indexOf(' and got ');
  const fromIndex = elementHTML.indexOf(' from ');

  if (gaveEndIndex === -1 || fromIndex === -1) return null;

  // Extract the "gave" section (before " and got ")
  const gaveDiv = document.createElement('div');
  gaveDiv.innerHTML = elementHTML.substring(0, gaveEndIndex);

  // Extract the "got" section (between " and got " and " from ")
  const gotDiv = document.createElement('div');
  const gotStartIndex = gaveEndIndex + ' and got '.length;
  gotDiv.innerHTML = elementHTML.substring(gotStartIndex, fromIndex);

  // Count resources in each section
  const gave: Partial<ResourceObjectType> = {};
  const got: Partial<ResourceObjectType> = {};

  // Count gave resources
  gaveDiv.querySelectorAll('img').forEach(img => {
    const resourceType = getResourceTypeFromAlt(img.getAttribute('alt'));
    if (resourceType) {
      gave[resourceType] = (gave[resourceType] || 0) + 1;
    }
  });

  // Count got resources
  gotDiv.querySelectorAll('img').forEach(img => {
    const resourceType = getResourceTypeFromAlt(img.getAttribute('alt'));
    if (resourceType) {
      got[resourceType] = (got[resourceType] || 0) + 1;
    }
  });

  return { gave, got };
}

/**
 * Get the victim name from a steal message
 */
export function getStealVictim(element: HTMLElement): string | null {
  // Get the victim (second span with font-weight:600, after "from")
  // Handle both "font-weight:600" and "font-weight: 600" formats
  const victimSpans = element.querySelectorAll(
    'span[style*="font-weight:600"], span[style*="font-weight: 600"]'
  );
  // if there are not two spans then the first user is "you"
  return victimSpans.length >= 2
    ? victimSpans[1].textContent || null
    : victimSpans[0].textContent || null;
}

/**
 * Parse bank trade resources from HTML element
 */
export function parseBankTrade(
  element: HTMLElement
): Partial<ResourceObjectType> | null {
  const elementHTML = element.innerHTML;

  const tookIndex = elementHTML.indexOf(' and took ');
  if (tookIndex === -1) return null;

  // Extract the "gave" section (before " and took ")
  const gaveDiv = document.createElement('div');
  gaveDiv.innerHTML = elementHTML.substring(0, tookIndex);

  // Extract the "took" section (after " and took ")
  const tookDiv = document.createElement('div');
  const tookStartIndex = tookIndex + ' and took '.length;
  tookDiv.innerHTML = elementHTML.substring(tookStartIndex);

  // Count resources in each section using the same approach as parseTradeResources
  const resourceChanges: Partial<ResourceObjectType> = {};

  // Count gave resources (subtract them)
  gaveDiv.querySelectorAll('img').forEach(img => {
    const resourceType = getResourceTypeFromAlt(img.getAttribute('alt'));
    if (resourceType) {
      resourceChanges[resourceType] = (resourceChanges[resourceType] || 0) - 1;
    }
  });

  // Count took resources (add them)
  tookDiv.querySelectorAll('img').forEach(img => {
    const resourceType = getResourceTypeFromAlt(img.getAttribute('alt'));
    if (resourceType) {
      resourceChanges[resourceType] = (resourceChanges[resourceType] || 0) + 1;
    }
  });

  return resourceChanges;
}

/**
 * Parse offered resources from counter offer HTML element
 */
export function parseCounterOfferResources(
  element: HTMLElement
): Partial<ResourceObjectType> {
  const resources: Partial<ResourceObjectType> = {};

  const innerHTML = element.innerHTML;
  const forIndex = innerHTML.indexOf(' for ');

  let htmlBeforeFor: string;
  if (forIndex === -1) {
    htmlBeforeFor = innerHTML;
  } else {
    htmlBeforeFor = innerHTML.substring(0, forIndex);
  }

  const tempDiv = document.createElement('div');
  tempDiv.innerHTML = htmlBeforeFor;

  // Find all resource images in the offering part only
  const resourceImages = tempDiv.querySelectorAll(RESOURCE_STRING);

  resourceImages.forEach(img => {
    const resourceType = getResourceTypeFromAlt(img.getAttribute('alt'));
    if (resourceType) {
      resources[resourceType] = (resources[resourceType] || 0) + 1;
    }
  });

  return resources;
}

/**
 * Extract dice number from blocked dice message
 * Example: <img alt="prob_6"> -> 6
 */
export function getBlockedDiceNumber(element: HTMLElement): number | null {
  const diceImg = element.querySelector('img[alt^="prob_"]');
  if (diceImg) {
    const alt = diceImg.getAttribute('alt');
    const match = alt?.match(/prob_(\d+)/);
    return match ? parseInt(match[1]) : null;
  }
  return null;
}

/**
 * Extract resource type from blocked dice message
 * Example: <img alt="wool tile"> -> sheep
 */
export function getBlockedResourceType(element: HTMLElement): string | null {
  const tileImg = element.querySelector('img[alt$=" tile"]');
  if (tileImg) {
    const alt = tileImg.getAttribute('alt');
    const match = alt?.match(/(\w+) tile/);
    if (match) {
      const resourceName = match[1];
      // Convert tile resource names to our internal names
      switch (resourceName) {
        case 'grain':
          return 'wheat';
        case 'wool':
          return 'sheep';
        case 'lumber':
          return 'tree';
        case 'brick':
          return 'brick';
        case 'ore':
          return 'ore';
        default:
          return resourceName;
      }
    }
  }
  return null;
}
