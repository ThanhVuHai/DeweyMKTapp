/**
 * Channel (conversion location) classification — DEW-302.
 * Pure functions; safe to import from server and client code.
 *
 * Priority:
 *  1. AdSet.destinationType (Meta `destination_type`, synced from the Graph API).
 *  2. Legacy rows (destinationType null): the insight's actionsJson.
 *  3. Campaign.objective, only when it is unambiguous.
 *  Otherwise the channel is unknown (null) — never guessed from campaign names.
 */

export type Channel = 'Messenger' | 'LeadAds' | 'Conversion';

export const CHANNELS: readonly Channel[] = ['LeadAds', 'Messenger', 'Conversion'];

export const UNKNOWN_CHANNEL_LABEL = 'Chưa xác định';

const DESTINATION_CHANNEL: Record<string, Channel> = {
  MESSENGER: 'Messenger',
  INSTAGRAM_DIRECT: 'Messenger',
  WHATSAPP: 'Messenger',
  ON_AD: 'LeadAds',
  WEBSITE: 'Conversion',
};

/** Meta destination_type -> channel. Unlisted values (APP, PHONE_CALL, ...) return null. */
export function channelFromDestinationType(destinationType: string | null | undefined): Channel | null {
  if (!destinationType) return null;
  return DESTINATION_CHANNEL[destinationType.trim().toUpperCase()] ?? null;
}

interface ActionEntry {
  action_type?: string;
  value?: string | number;
}

function actionValue(actions: ActionEntry[], predicate: (type: string) => boolean): number {
  return actions.reduce((sum, a) => {
    if (!a.action_type || !predicate(a.action_type)) return sum;
    const v = typeof a.value === 'number' ? a.value : parseFloat(a.value ?? '0');
    return sum + (Number.isFinite(v) ? v : 0);
  }, 0);
}

/**
 * Fallback from the insight's `actions`.
 * Order matters: Meta's aggregate `lead` action also counts website pixel leads,
 * so a row with any `offsite_conversion.*` result is classified as Conversion
 * before the generic `lead` check (which then means an on-Facebook instant form).
 */
export function channelFromActionsJson(actionsJson: string | null | undefined): Channel | null {
  if (!actionsJson) return null;
  let actions: unknown;
  try {
    actions = JSON.parse(actionsJson);
  } catch {
    return null;
  }
  if (!Array.isArray(actions)) return null;
  const list = actions as ActionEntry[];

  if (actionValue(list, t => t === 'onsite_conversion.messaging_conversation_started_7d') > 0) return 'Messenger';
  if (actionValue(list, t => t.startsWith('offsite_conversion')) > 0) return 'Conversion';
  if (actionValue(list, t => t === 'lead' || t === 'onsite_conversion.lead_grouped') > 0) return 'LeadAds';
  return null;
}

/**
 * Campaign objective fallback. OUTCOME_LEADS is deliberately NOT mapped: it can
 * deliver to instant forms, Messenger or a website, so it says nothing about the channel.
 */
const OBJECTIVE_CHANNEL: Record<string, Channel> = {
  MESSAGES: 'Messenger',
  LEAD_GENERATION: 'LeadAds',
  CONVERSIONS: 'Conversion',
  OUTCOME_SALES: 'Conversion',
};

export function channelFromObjective(objective: string | null | undefined): Channel | null {
  if (!objective) return null;
  return OBJECTIVE_CHANNEL[objective.trim().toUpperCase()] ?? null;
}

export type ChannelSource = 'DESTINATION_TYPE' | 'ACTIONS' | 'OBJECTIVE' | 'UNKNOWN';

export function resolveChannel(input: {
  destinationType?: string | null;
  actionsJson?: string | null;
  campaignObjective?: string | null;
}): { channel: Channel | null; source: ChannelSource } {
  const byDestination = channelFromDestinationType(input.destinationType);
  if (byDestination) return { channel: byDestination, source: 'DESTINATION_TYPE' };
  // A known-but-unmapped destination (e.g. PHONE_CALL) is not overridden by guesses.
  if (input.destinationType) return { channel: null, source: 'UNKNOWN' };

  const byActions = channelFromActionsJson(input.actionsJson);
  if (byActions) return { channel: byActions, source: 'ACTIONS' };

  const byObjective = channelFromObjective(input.campaignObjective);
  if (byObjective) return { channel: byObjective, source: 'OBJECTIVE' };

  return { channel: null, source: 'UNKNOWN' };
}
