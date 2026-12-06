/**
 * Stable custom IDs shared by the builder (which posts panels) and the bot (which handles them).
 * Format: `<module>:<action>[:<arg>]`. Changing a value breaks already-posted panels: add new IDs instead.
 */
export const CID = {
  onboardingStart: 'onb:start',
  onboardingAccept: 'onb:accept',
  onboardingInterests: 'onb:interests',
  onboardingFinish: 'onb:finish',
  rolesInterests: 'roles:interests',
  rolesNotify: 'roles:notify',
  rolesToggle: 'roles:toggle', // + ':<roleKey>'
  ticketOpen: 'ticket:open', // select menu, value = ticket type
  ticketModal: 'ticket:modal', // + ':<type>'
  ticketClose: 'ticket:close',
  ticketCloseConfirm: 'ticket:closeconfirm',
  ticketClaim: 'ticket:claim',
  reportOpen: 'report:open',
  reportModal: 'report:modal',
  reportResolve: 'report:resolve', // + ':<id>:<status>'
  suggestVote: 'sug:vote', // + ':<id>:<up|down>'
  suggestModal: 'sug:modal',
  pollVote: 'poll:vote', // + ':<id>:<index>'
  amaAsk: 'ama:ask', // + ':<id>'
  amaModal: 'ama:modal', // + ':<id>'
  listingOpen: 'listing:open', // + ':<type>'
  listingModal: 'listing:modal', // + ':<type>:<category>'
  listingCategory: 'listing:category', // + ':<type>'
  showcaseModal: 'showcase:modal',
  cofounderModal: 'cofounder:modal',
  feedbackModal: 'feedback:modal',
  falsePositive: 'mod:fp', // + ':<warningId>'
  setupApply: 'setup:apply', // + ':<planHash>'
  announceModal: 'announce:modal',
  supportFaq: 'support:faq', // support panel: shows the FAQ privately
} as const;
