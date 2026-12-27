import {
  getDiceRollTotal,
  getPlayerColor,
  getPlayerName,
  getResourcesFromImages,
  getResourceType,
  getStealVictim,
  getTradePartner,
  parseBankTrade,
  parseCounterOfferResources,
  parseTradeResources,
  getBlockedDiceNumber,
  getBlockedResourceType,
  getDevelopmentCardCountsInHand,
  getPlayerCardCounts,
  getPlayerDevelopmentCardCounts,
} from './domUtils.js';
import {
  bankTrade,
  buildCity,
  buildRoad,
  buildSettlement,
  buyDevCard,
  knownSteal,
  monopolySteal,
  moveRobber,
  placeInitialRoad,
  placeSettlement,
  playerDiscard,
  playerGetResources,
  playerOffer,
  playerTrade,
  receiveStartingResources,
  rollDice,
  stealFromYou,
  unknownSteal,
  useKnight,
  useMonopoly,
  useRoadBuilding,
  useYearOfPlenty,
  yearOfPlentyTake,
  blockedDiceRoll,
} from './gameActions.js';
import { game, isWaitingForYouPlayerSelection } from './gameState.js';
import { updateGameStateDisplay } from './overlay.js';
import { ResourceObjectType } from './types.js';

/**
 * Check if an element should be ignored (not processed)
 */
function ignoreElement(element: HTMLElement, messageText: string): boolean {
  return (
    // Disconnection messages
    messageText.includes('has disconnected') ||
    messageText.includes('will take over') ||
    messageText.includes('left the game') ||
    // Reconnection messages
    messageText.includes('has reconnected') ||
    // HR elements
    element.querySelector('hr') !== null ||
    // Learn how to play messages
    messageText.includes('Learn how to play')
  );
}

function normalizeCardLabel(value: string): string {
  return value.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function hasDevelopmentCardName(
  element: HTMLElement,
  messageText: string,
  cardName: string
): boolean {
  const normalizedName = normalizeCardLabel(cardName);
  const assetAliases: Record<string, string[]> = {
    Knight: ['knight'],
    'Year of Plenty': ['year of plenty', 'yearofplenty', 'yop'],
    'Road Building': ['road building', 'roadbuilding', 'road builder', 'rb'],
    Monopoly: ['monopoly', 'mono'],
  };
  const aliases = assetAliases[cardName] ?? [normalizedName];
  return (
    normalizeCardLabel(messageText).includes(normalizedName) ||
    Array.from(element.querySelectorAll<HTMLImageElement>('img')).some(
      image => {
        const imageLabels = [
          image.alt,
          image.getAttribute('src') ?? '',
          image.getAttribute('title') ?? '',
          image.getAttribute('aria-label') ?? '',
        ].map(normalizeCardLabel);
        return imageLabels.some(label =>
          aliases.some(alias =>
            alias === 'rb'
              ? /(?:^|\s)rb(?:$|[\s.])/.test(label)
              : label.includes(alias)
          )
        );
      }
    )
  );
}

function hasDevelopmentCardPurchaseImage(element: HTMLElement): boolean {
  return Array.from(
    element.querySelectorAll<HTMLImageElement>('img[alt]')
  ).some(image => normalizeCardLabel(image.alt).includes('development card'));
}

/**
 * Checks if an element represents a duplicate chat message
 * This can be solved in a greedy fashion by checking the chat number (data-index attribute) against the last processed chat number in game state
 */
function checkDuplicateElement(element: HTMLElement): boolean {
  // Get ID from the element
  const dataIndexAttr = element.attributes.getNamedItem('data-index');

  // If no data-index attribute, treat as duplicate to be safe
  if (!dataIndexAttr) return true;
  const chatNumber = parseInt(dataIndexAttr.value);

  // Skip if this chat number has already been processed. Uses <= (not <) so the
  // boundary message isn't re-counted when the virtual scroller re-renders it in
  // an overlapping window during history loading. game.chatsProcessed starts at
  // -1 so the first message (data-index 0) is still processed.
  if (chatNumber <= game.chatsProcessed) {
    console.log(`⏭️ Skipping already processed chat #${chatNumber}`);
    return true;
  }

  // Update the last processed chat number
  game.chatsProcessed = chatNumber;
  return false;
}

/**
 * Refine the variant tree using the live per-player hand counts shown in
 * colonist's player-information panel (see domUtils.getPlayerCardCounts). This
 * resolves steals the chat alone can't — e.g. after a monopoly. Call it only for
 * live messages, NOT during history replay (the panel reflects the present, not
 * the replayed past). Safe to call anytime: pruneByHandCounts no-ops unless the
 * counts strictly discriminate between current variants.
 */
export function applyHandCountResolution(): void {
  const names = game.players.map(p => p.name);
  if (names.length === 0) return;

  const counts = getPlayerCardCounts(names);
  if (Object.keys(counts).length > 0) {
    game.probableGameState.pruneByHandCounts(counts);
    debugHandCountMismatches(counts);
  }
}

/**
 * Log players whose panel hand count matches none of the tracked states, which
 * usually means a chat message was missed or misread.
 */
function debugHandCountMismatches(counts: {
  [playerName: string]: number;
}): void {
  const states = game.probableGameState.getAllPossibleGameStates();
  const sum = (resources: ResourceObjectType): number =>
    Object.values(resources).reduce((total, count) => total + count, 0);

  for (const [playerName, actualCards] of Object.entries(counts)) {
    const tracked = states.flatMap(({ gameState, probability }) => {
      const resources = gameState[playerName]?.resources;
      return resources ? [{ total: sum(resources), probability }] : [];
    });
    // Nothing tracked yet (e.g. during setup), so there is nothing to compare.
    if (tracked.length === 0) continue;
    if (tracked.some(({ total }) => total === actualCards)) continue;

    const { minimumResources, additionalResourceProbabilities } =
      game.probableGameState.getPlayerResourceProbabilities(playerName);
    // Expected hand size, as shown in the overlay's Total column.
    const displayedSummaryTotal = tracked.reduce(
      (expected, { total, probability }) => expected + total * probability,
      0
    );

    console.debug(
      '[Catan Counter] No tracked resource state matches the hand count',
      {
        playerName,
        displayedSummaryTotal,
        displayedCardEstimate:
          sum(minimumResources) + sum(additionalResourceProbabilities),
        actualCards,
        possibleTrackedTotals: [...new Set(tracked.map(({ total }) => total))],
        actualCountMatchesPossibleState: false,
        summaryDiffersFromActual:
          Math.abs(displayedSummaryTotal - actualCards) > 1e-9,
      }
    );
  }
}

export function applyDevelopmentCardHandResolution(): void {
  const panelCounts = getPlayerDevelopmentCardCounts(
    game.players.map(player => player.name)
  );
  for (const [playerName, count] of Object.entries(panelCounts)) {
    const player = game.players.find(
      candidate => candidate.name === playerName
    );
    if (player && (count > 0 || player.developmentCardsHeld === 0)) {
      player.developmentCardsHeld = count;
    }
  }

  if (game.youPlayerName) {
    const inferredKnownPurchases =
      game.developmentCardBeliefs.reconcileKnownHand(
        game.youPlayerName,
        getDevelopmentCardCountsInHand(game.youPlayerName)
      );
    if (inferredKnownPurchases > 0) {
      game.devCards = Math.max(0, game.devCards - inferredKnownPurchases);
    }
  }
}

export function updateGameFromChat(element: HTMLElement): void {
  // If we're waiting for "you" player selection, don't process new messages
  if (isWaitingForYouPlayerSelection) return;

  const messageText = element.textContent?.replace(/\s+/g, ' ').trim() || '';

  if (ignoreElement(element, messageText)) return;

  if (checkDuplicateElement(element)) return;

  let playerName = getPlayerName(element);

  // "You stole X from Y" names the victim but not the thief, and the thief is
  // always the current player. This previously read the name off the previous
  // chat row, assuming it was that player's "moved Robber" message — but any
  // message can land in between (another player building, buying a dev card),
  // in which case the steal was credited to the wrong player entirely.
  if (messageText.includes('You stole') && messageText.includes('from')) {
    playerName = game.youPlayerName ?? playerName;
  }

  // Scenario 0: Handle "[Player] stole [resource] from you" scenario
  if (messageText.includes('stole') && messageText.includes('from you')) {
    const stolenResource = getResourceType(element);
    if (stolenResource) {
      stealFromYou(playerName, game.youPlayerName, stolenResource);
    }
  }
  // Scenario 1: Place settlement (keyword: "placed a")
  else if (
    messageText.includes('placed a') &&
    element.querySelector('img[alt="settlement"], img[alt="Settlement"]')
  ) {
    placeSettlement(playerName, getPlayerColor(element));
  }
  // Scenario 2: Roll dice (keyword: "rolled")
  else if (messageText.includes('rolled')) {
    const diceTotal = getDiceRollTotal(element);
    if (diceTotal) {
      rollDice(diceTotal);
    }
  }
  // Scenario 2.5: Blocked dice (keyword: "is blocked by the Robber")
  else if (messageText.includes('blocked by the Robber')) {
    const diceNumber = getBlockedDiceNumber(element);
    const resourceType = getBlockedResourceType(element);

    if (diceNumber !== null && resourceType) {
      blockedDiceRoll(diceNumber, resourceType);
    }
  }
  // Scenario 3: Place road (keyword: "placed a" + road image)
  else if (
    messageText.includes('placed a') &&
    element.querySelector('img[alt="road"], img[alt="Road"]')
  ) {
    placeInitialRoad(playerName);
  }
  // Scenario 4: Known trade (keyword: "gave" and "got" and "from")
  else if (
    messageText.includes('gave') &&
    messageText.includes('got') &&
    messageText.includes('from')
  ) {
    const tradePartner = getTradePartner(element);
    const tradeData = parseTradeResources(element);

    if (tradeData) {
      // Calculate net resource changes for the 1stplayer (negative for gave, positive for got)
      const resourceChanges: Partial<ResourceObjectType> = {};

      // Add what they gave (negative values)
      Object.entries(tradeData.gave).forEach(([resource, count]) => {
        if (count && count > 0) {
          resourceChanges[resource as keyof ResourceObjectType] = -count;
        }
      });

      // Add what they got (positive values)
      Object.entries(tradeData.got).forEach(([resource, count]) => {
        if (count && count > 0) {
          resourceChanges[resource as keyof ResourceObjectType] =
            (resourceChanges[resource as keyof ResourceObjectType] || 0) +
            count;
        }
      });

      playerTrade(playerName, tradePartner, resourceChanges);
    }
  }
  // Scenario 5: Get resources (keyword: "got")
  else if (messageText.includes('got')) {
    const gotResources = getResourcesFromImages(element);
    playerGetResources(playerName, gotResources);
  }
  // Scenario 6: Steal (keyword: "stole" and "from")
  else if (messageText.includes('stole') && messageText.includes('from')) {
    const victim = getStealVictim(element);
    const stolenResource = getResourceType(element);

    stolenResource
      ? knownSteal(playerName, victim, stolenResource)
      : unknownSteal(playerName, victim);
  }
  // Scenario 7: Buy dev card (keyword: "bought" + development card image)
  else if (
    normalizeCardLabel(messageText).includes('bought') &&
    hasDevelopmentCardPurchaseImage(element)
  ) {
    buyDevCard(playerName);
  }
  // Scenario 8: Bank trade (keyword: "gave bank" and "took")
  else if (messageText.includes('gave bank') && messageText.includes('took')) {
    const resourceChanges = parseBankTrade(element);
    if (resourceChanges) {
      bankTrade(playerName, resourceChanges);
    }
  }
  // Scenario 9: Used knight (keyword: "used" + "Knight")
  else if (
    normalizeCardLabel(messageText).includes('used') &&
    hasDevelopmentCardName(element, messageText, 'Knight')
  ) {
    useKnight(playerName);
  }
  // Scenario 10: Build settlement (keyword: "built a" + settlement image)
  else if (
    messageText.includes('built a') &&
    element.querySelector('img[alt="settlement"], img[alt="Settlement"]')
  ) {
    buildSettlement(playerName);
  }
  // Scenario 11: Build city (keyword: "built a" + city image)
  else if (
    messageText.includes('built a') &&
    element.querySelector('img[alt="city"], img[alt="City"]')
  ) {
    buildCity(playerName);
  }
  // Scenario 12: Build road (keyword: "built a" + road image)
  else if (
    messageText.includes('built a') &&
    element.querySelector('img[alt="road"], img[alt="Road"]')
  ) {
    buildRoad(playerName);
  }
  // Scenario 13: Move robber (keyword: "moved Robber")
  else if (messageText.includes('moved Robber')) {
    moveRobber(playerName);
  }
  // Scenario 14: Use Year of Plenty (keyword: "used" + "Year of Plenty")
  else if (
    normalizeCardLabel(messageText).includes('used') &&
    hasDevelopmentCardName(element, messageText, 'Year of Plenty')
  ) {
    useYearOfPlenty(playerName);
  }
  // Scenario 15: Year of Plenty take (keyword: "took from bank")
  else if (messageText.includes('took from bank')) {
    const takenResources = getResourcesFromImages(element);
    yearOfPlentyTake(playerName, takenResources);
  }
  // Scenario 16: Use Road Building (keyword: "used" + "Road Building")
  else if (
    normalizeCardLabel(messageText).includes('used') &&
    hasDevelopmentCardName(element, messageText, 'Road Building')
  ) {
    useRoadBuilding(playerName);
  }
  // Scenario 17: Use Monopoly (keyword: "used" + "Monopoly")
  else if (
    normalizeCardLabel(messageText).includes('used') &&
    hasDevelopmentCardName(element, messageText, 'Monopoly')
  ) {
    useMonopoly(playerName);
  }
  // Scenario 18: Monopoly steal (keyword: "stole" + number)
  else if (messageText.includes('stole') && /stole \d+/.test(messageText)) {
    const resourceType = getResourceType(element);
    const match = messageText.match(/stole (\d+)/);
    const stolenCount = match ? parseInt(match[1]) : 0;

    if (resourceType && stolenCount > 0) {
      monopolySteal(playerName, resourceType, stolenCount);
    }
  }
  // Scenario 19: Starting resources (keyword: "received starting resources")
  else if (messageText.includes('received starting resources')) {
    const startingResources = getResourcesFromImages(element);
    receiveStartingResources(playerName, startingResources);
  }

  // Scenario 20: Wants to give (can resolve unknown transactions)
  else if (messageText.includes('wants to give')) {
    const offeredResources = getResourcesFromImages(element, ' for ');
    playerOffer(playerName, offeredResources);
  }
  // Scenario 21: Discards (keyword: "discarded")
  else if (messageText.includes('discarded')) {
    const discardedResources = getResourcesFromImages(element);
    playerDiscard(playerName, discardedResources);
  }
  // Scenario 22: Proposed counter offer
  else if (messageText.includes('proposed counter offer to')) {
    const offeredResources = parseCounterOfferResources(element);
    playerOffer(playerName, offeredResources);
  }
  // Scenario 23: log game history when game is over
  else if (messageText.includes('won the game!')) {
    console.log(game.probableGameState.getTransactionHistory());
  }
  // Log any unknown messages
  else {
    console.log('💬💬💬  New unknown message:', element);
  }
  updateGameStateDisplay();
}
