import type {
  AssistantActionInput,
  AssistantActionPreview,
  AssistantConsent,
  AssistantConversation,
  AssistantResponse,
  AssistantResponseFeedback
} from '@/domain/assistant';
import type { AssistantUserTurn } from '@/domain/assistant';
import type {
  NotificationActionKind,
  NotificationEvent,
  NotificationListQuery,
  NotificationPermissionState,
  NotificationPreferences,
  NotificationPreferencesInput,
  NotificationTarget,
  NotificationTargetResolution,
  Page
} from '@/domain/notifications';
import type {
  LocalDataDeletionResult,
  ProfileSetupInput,
  ProfileSetupSnapshot,
  PrivacyRequest,
  RepresentativeSession,
  SecurityEvent,
  UserProfile,
  UserProfileInput
} from '@/domain/settings';
import type {
  SubscriptionOfferCatalog,
  SubscriptionOperation,
  SubscriptionOperationInput,
  SubscriptionState
} from '@/domain/subscriptions';
import type {
  SupportArticle,
  SupportDraft,
  SupportDraftInput,
  SupportFeedback,
  SupportOperation,
  SupportReplyInput,
  SupportTicket
} from '@/domain/support';
import type { MutationResult } from './core-finance-service';
import type { ReadContext } from './read-context';
import type { CapabilityContractMetadata } from './capability-contract';

export const notificationServiceCapability: CapabilityContractMetadata = {
  capability: 'assistant-notifications.notifications',
  majorVersion: 1,
  owner: 'assistant-notifications',
  providerKinds: ['mock', 'live'],
  unavailableOutcome: 'notifications.state.unavailable'
};

export const phoneNotificationServiceCapability: CapabilityContractMetadata = {
  capability: 'assistant-notifications.phone',
  majorVersion: 1,
  owner: 'assistant-notifications',
  providerKinds: ['platform'],
  unavailableOutcome: 'notifications.permission.unavailable'
};

export const assistantServiceCapability: CapabilityContractMetadata = {
  capability: 'assistant.conversations',
  majorVersion: 1,
  owner: 'assistant',
  providerKinds: ['mock', 'live'],
  unavailableOutcome: 'assistant.state.unavailable'
};

export const subscriptionServiceCapability: CapabilityContractMetadata = {
  capability: 'subscriptions.billing',
  majorVersion: 1,
  owner: 'subscriptions',
  providerKinds: ['mock', 'live'],
  unavailableOutcome: 'subscriptions.state.unavailable'
};

export const settingsServiceCapability: CapabilityContractMetadata = {
  capability: 'settings.profile',
  majorVersion: 1,
  owner: 'settings',
  providerKinds: ['mock', 'live'],
  unavailableOutcome: 'settings.state.unavailable'
};

export const supportServiceCapability: CapabilityContractMetadata = {
  capability: 'support.tickets',
  majorVersion: 1,
  owner: 'support',
  providerKinds: ['mock', 'live'],
  unavailableOutcome: 'support.state.unavailable'
};

export type NotificationSourceEvent = Omit<
  NotificationEvent,
  'id' | 'readAt' | 'deletedAt' | 'phoneStatus' | 'syncStatus' | 'safeFailure'
>;

export type NotificationActionResult = {
  id: string;
  target: NotificationTarget | null;
};

export type PhoneNotificationPresentation = {
  notificationId: string;
  title: string;
  body: string;
  categoryId?: string;
};

export type PhonePresentationResult = {
  status: 'presented' | 'suppressed' | 'failed';
  identifier: string | null;
};

export type PhoneNotificationResponse =
  | {
      kind?: never;
      notificationId: string;
      action: NotificationActionKind;
    }
  | { kind: 'onboarding_resume'; cycleId: string; action: 'view' }
  | { kind: 'app_update'; notificationId: string; action: 'view' }
  | { kind: 'bank_sms_review'; notificationId: string; action: 'view' };

export interface NotificationService {
  readonly supportsDelete?: boolean;
  list(
    input: NotificationListQuery
  ): Promise<Page<NotificationEvent> & { unreadCount?: number }>;
  get(id: string): Promise<NotificationEvent>;
  createFromSource(input: NotificationSourceEvent): Promise<NotificationEvent>;
  markRead(
    id: string,
    read: boolean
  ): Promise<MutationResult<NotificationEvent>>;
  markAllRead(
    filter: NotificationListQuery,
    operationId: string
  ): Promise<MutationResult<number>>;
  delete(
    id: string,
    operationId: string
  ): Promise<MutationResult<{ id: string }>>;
  getPreferences(): Promise<NotificationPreferences>;
  savePreferences(
    input: NotificationPreferencesInput,
    expectedVersion: number,
    operationId: string
  ): Promise<MutationResult<NotificationPreferences>>;
  refreshPermission(): Promise<NotificationPermissionState>;
  requestPermissionAfterEducation(): Promise<NotificationPermissionState>;
  /**
   * Confirms this phone is registered for push on the signed-in account.
   * Returns 'granted' when registered, the OS permission when not granted,
   * and 'unavailable' when the permission is granted but registration failed.
   * Services without server push may omit it.
   */
  ensureDeviceRegistration?(): Promise<NotificationPermissionState>;
  resolveTarget(id: string): Promise<NotificationTargetResolution>;
  revalidateAction(
    id: string,
    action: NotificationActionKind
  ): Promise<{
    status: 'available' | 'expired' | 'unavailable' | 'unlock_required';
    target: NotificationTarget | null;
    action: NotificationActionKind;
  }>;
  executeAction(
    id: string,
    action: NotificationActionKind,
    operationId: string
  ): Promise<MutationResult<NotificationActionResult>>;
}

export interface PhoneNotificationService {
  getPermission(): Promise<NotificationPermissionState>;
  requestPermission(): Promise<NotificationPermissionState>;
  registerCategories(): Promise<void>;
  presentLocal(
    input: PhoneNotificationPresentation
  ): Promise<PhonePresentationResult>;
  getLastResponse(): Promise<PhoneNotificationResponse | null>;
  subscribeToResponses(
    listener: (response: PhoneNotificationResponse) => void
  ): () => void;
  openSystemSettings(): Promise<void>;
}

export interface AssistantConversationQuery {
  cursor?: string;
  pageSize?: number;
  status?: AssistantConversation['status'];
}

export type AssistantQuestionIntent =
  | 'spending_summary'
  | 'income_summary'
  | 'category_breakdown'
  | 'budget_status'
  | 'savings_status'
  | 'obligations_status'
  | 'upcoming_obligations'
  | 'salary_status'
  | 'recent_transactions';

export type AssistantFinancialInsight = {
  id: string;
  kind: 'budget_threshold';
  budgetName: string;
  currency: string;
  budgetMinor: number;
  spentMinor: number;
  remainingMinor: number;
  utilizationBps: number;
  createdAt: number;
  expiresAt: number;
};

export interface AssistantService {
  readFacts?(intent: 'budget_status' | 'recent_transactions', owner: string, period: string): Promise<unknown>;
  readQuestionOperation?(): Promise<{
    operationId: string;
    phase: string;
    conversationId: string | null;
    messageId: string | null;
    question: string | undefined;
    createdAt?: number;
  } | null>;
  resumeQuestion?(ownerId?: string | null): Promise<MutationResult<AssistantResponse>>;
  retryQuestionOperation?(ownerId?: string | null): Promise<
    MutationResult<{ conversationId: string }>
  >;
  getConsent(ownerId?: string): Promise<AssistantConsent>;
  getAvailability(): Promise<{
    status: 'available' | 'disabled' | 'limit_reached';
    remainingQuestions: number;
    capabilities?: {
      directRead: 'available' | 'disabled' | 'unknown';
      provider: 'available' | 'disabled' | 'limit_reached' | 'unknown';
      actions: 'available' | 'disabled' | 'unknown';
    };
    checkedAt?: string;
    reasons?: string[];
  }>;
  listInsights(): Promise<AssistantFinancialInsight[]>;
  setConsent(
    enabled: boolean,
    expectedVersion: number,
    operationId: string,
    ownerId?: string
  ): Promise<MutationResult<AssistantConsent>>;
  listConversations(
    input: AssistantConversationQuery
  ): Promise<Page<AssistantConversation>>;
  createConversation(
    input: { question: string; intent?: AssistantQuestionIntent },
    operationId: string,
    ownerId?: string | null
  ): Promise<MutationResult<AssistantConversation> & {
    completedReply?: Pick<AssistantResponse, 'id' | 'blocks'>;
  }>;
  getConversation(
    id: string,
    cursor?: string
  ): Promise<{
    conversation: AssistantConversation;
    responses: Page<AssistantResponse>;
    userTurns?: AssistantUserTurn[];
    pendingMessageIds?: string[];
    failureCode?: string | null;
  }>;
  getResponse(id: string): Promise<AssistantResponse>;
  ask(
    conversationId: string,
    question: string,
    operationId: string,
    intent?: AssistantQuestionIntent,
    ownerId?: string | null
  ): Promise<MutationResult<AssistantResponse>>;
  renameConversation(
    id: string,
    title: string,
    expectedVersion: number,
    operationId: string
  ): Promise<MutationResult<AssistantConversation>>;
  deleteConversation(
    id: string,
    expectedVersion: number,
    operationId: string
  ): Promise<MutationResult<{ id: string }>>;
  setResponseFeedback(
    responseId: string,
    feedback: AssistantResponseFeedback,
    operationId: string
  ): Promise<MutationResult<AssistantResponse>>;
  getActionPreview(id: string): Promise<AssistantActionPreview>;
  updateActionPreview(
    id: string,
    input: AssistantActionInput,
    expectedVersion: number
  ): Promise<AssistantActionPreview>;
  confirmAction(
    id: string,
    expectedVersion: number,
    operationId: string
  ): Promise<MutationResult<AssistantActionPreview>>;
  cancelAction(
    id: string,
    expectedVersion: number,
    operationId: string
  ): Promise<MutationResult<AssistantActionPreview>>;
}

export interface SubscriptionService {
  getCatalog(): Promise<SubscriptionOfferCatalog>;
  getState(): Promise<SubscriptionState>;
  getOperation(id: string): Promise<SubscriptionOperation>;
  startOperation(
    input: SubscriptionOperationInput,
    expectedVersion: number,
    operationId: string
  ): Promise<MutationResult<SubscriptionOperation>>;
  completeMockOperation(
    operationId: string,
    outcome: 'success' | 'failure' | 'cancelled'
  ): Promise<MutationResult<SubscriptionOperation>>;
}

export interface SettingsService {
  getProfile(): Promise<UserProfile>;
  saveProfile(
    input: UserProfileInput,
    expectedVersion: number,
    operationId: string
  ): Promise<MutationResult<UserProfile>>;
  getProfileSetup(): Promise<ProfileSetupSnapshot>;
  saveProfileSetup(
    input: ProfileSetupInput,
    snapshot: ProfileSetupSnapshot,
    operationId: string
  ): Promise<MutationResult<ProfileSetupSnapshot>>;
  listSessions(): Promise<RepresentativeSession[]>;
  revokeSession(
    sessionId: string,
    operationId: string
  ): Promise<MutationResult<RepresentativeSession>>;
  revokeAllSessions(
    operationId: string
  ): Promise<MutationResult<RepresentativeSession[]>>;
  listSecurityEvents(cursor?: string): Promise<Page<SecurityEvent>>;
  requestPrivacyAction(
    kind: PrivacyRequest['kind'],
    operationId: string
  ): Promise<MutationResult<PrivacyRequest>>;
  getPrivacyExport(
    requestId: string
  ): Promise<import('@/domain/settings').PrivacyExportStatus>;
  getAccountDeletion(requestId: string): Promise<PrivacyRequest>;
  cancelAccountDeletion(
    requestId: string,
    operationId: string
  ): Promise<MutationResult<null>>;
  deleteLocalData(
    operationId: string
  ): Promise<MutationResult<LocalDataDeletionResult>>;
}

export interface SupportService {
  searchArticles(input: {
    query: string;
    category?: string;
  }): Promise<SupportArticle[]>;
  listTickets(cursor?: string): Promise<Page<SupportTicket>>;
  listFeedback(
    cursor?: string,
    context?: ReadContext
  ): Promise<Page<SupportFeedback>>;
  getTicket(id: string): Promise<SupportTicket>;
  saveDraft(input: SupportDraftInput): Promise<SupportDraft>;
  loadDraft(id: string): Promise<SupportDraft | null>;
  discardDraft(id: string): Promise<void>;
  submitDraft(
    id: string,
    operationId: string
  ): Promise<MutationResult<SupportOperation>>;
  reply(
    ticketId: string,
    input: SupportReplyInput,
    expectedVersion: number,
    operationId: string
  ): Promise<MutationResult<SupportOperation>>;
  rate(
    ticketId: string,
    rating: number,
    expectedVersion: number,
    operationId: string
  ): Promise<MutationResult<SupportOperation>>;
}
