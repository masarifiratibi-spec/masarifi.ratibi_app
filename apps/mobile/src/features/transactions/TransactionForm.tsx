import { parseUserAmountToMinor as parseAmountToMinor } from '@/domain/user-amount';
import { iosTextLayoutStyle, layoutDirectionStyle, leadingTextStyle } from '@/design-system/direction';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  BackHandler,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { useQueryClient } from '@tanstack/react-query';

import { KeyboardAwareScrollView } from '@/design-system/components/KeyboardAwareScrollView';
import { useFooterKeyboardLift } from '@/design-system/useFooterKeyboardLift';
import { StyledText } from '@/components/StyledText';
import { CardAmount, cardCurrencyUnit } from '@/features/accounts/CardAmount';
import { CardActionRow } from '@/features/accounts/CreditCardStatementSection';
import { ActionButton } from '@/design-system/components/ActionButton';
import { StateView } from '@/design-system/components/feedback/StateView';
import { FormField } from '@/design-system/components/forms/FormField';
import { AppSheet } from '@/design-system/components/overlays/AppSheet';
import {
  GroupedList,
  NavigationRow
} from '@/design-system/components/navigation/GroupedList';
import { CategoryIcon } from '@/design-system/components/financial/FinancialPrimitives';
import { DesignIcon, type DesignIconName } from '@/design-system/icons';
import {
  colorTokens,
  elevation,
  minTouchTarget,
  radius,
  spacing,
  typography
} from '@/design-system/tokens';
import {
  isConfirmedTransaction,
  manualSubmissionSchema,
  transactionInputSchema,
  type ManualSubmission,
  type Account,
  type Category,
  type Transaction,
  type TransactionType
} from '@/domain/core-finance';
import { minorToMajorAmountText } from '@/domain/currencies';
import { validTimeZone } from '@/domain/effective-time-zone';
import {
  coreFinanceKeys,
  invalidateCoreFinanceScopes,
  useAccounts,
  useCategories,
  useRemainingRefundableMinor,
  useTransaction
} from '@/features/core-finance/core-finance-queries';
import { categoryIconName } from '@/features/categories/category-presentation';
import { openCategorySelection } from '@/features/categories/category-selection-session';
import {
  currentLocale,
  translate,
  translateDynamic
} from '@/localization/i18n';
import {
  CoreFinanceError,
  type MutationResult
} from '@/services/contracts/core-finance-service';
import { coreFinanceService } from '@/services/mocks/core-finance-service';
import { hasReadableSnapshot } from '@/services/read-snapshot';
import { usePreferenceStore } from '@/state/preferences';
import { useAppShellStore } from '@/state/app-shell';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import {
  sanitizeReturnRoute,
  type ShellDestination
} from '@/features/shell/navigation-context';
import { useTheme } from '@/state/theme-context';
import { formatDate, formatMinorAmount } from '@/utils/format-financial-value';
import { useTransactionDraftGuard } from './useTransactionDraftGuard';
import { AccountPicker } from './AccountPicker';
import { TransactionDateField } from './TransactionDateField';
import { TransactionActions } from './TransactionActions';
import { MANUAL_TRANSACTION_DRAFT_ID } from './manual-transaction-draft';
import {
  recordManualDiagnostic,
  type ManualDiagnosticStage
} from '@/services/platform/manual-diagnostics';
import {
  manualTitle,
  normalizeManualNote,
  parseManualAmount,
  validManualDate
} from './manual-transaction-input';

const editSupportedTypes: TransactionType[] = ['expense', 'income', 'transfer'];
const EMPTY_AMOUNT_PLACEHOLDER = '0';

type TransactionFormProps = {
  initialType?: TransactionType;
  reviewSalaryIncome?: boolean;
  initialAccountId?: string;
  initialDestinationAccountId?: string;
  initialRepaymentAmount?: string;
  statementClosingDate?: string;
  purchaseCardId?: string;
  originalTransactionId?: string;
  transaction?: Transaction;
  /** Prefill for a new expense (T47 "I bought it"); applied once. */
  initialAmount?: string;
  prefillId?: string;
  initialTitle?: string;
  initialCategoryId?: string;
  /** T30: a transfer into this goal's account; the goal links it once saved. */
  savingsGoal?: { goalId: string; accountId: string };
};

type TransactionFormContentProps = TransactionFormProps & {
  refundOriginal?: Transaction | null;
  refundOriginalError?: boolean;
  refundOriginalLoading?: boolean;
  onRefundOriginalRetry?: () => void;
};

type CardReceiptDestination = {
  cardId: string;
  transactionId: string;
  owner: string | null;
};

export function TransactionForm(props: TransactionFormProps) {
  const refundOriginalId =
    props.transaction?.type === 'refund'
      ? (props.transaction.originalTransactionId ?? '')
      : props.initialType === 'refund'
        ? (props.originalTransactionId ?? '')
        : '';

  if (refundOriginalId) {
    return (
      <RefundTransactionForm {...props} refundOriginalId={refundOriginalId} />
    );
  }

  return <TransactionFormContent {...props} />;
}

function RefundTransactionForm({
  refundOriginalId,
  ...props
}: TransactionFormProps & { refundOriginalId: string }) {
  const refundOriginal = useTransaction(refundOriginalId);
  return (
    <TransactionFormContent
      {...props}
      refundOriginal={refundOriginal.data ?? null}
      refundOriginalError={refundOriginal.isError}
      refundOriginalLoading={refundOriginal.isLoading}
      onRefundOriginalRetry={() => {
        void refundOriginal.refetch();
      }}
    />
  );
}

function TransactionFormContent({
  initialType = 'expense',
  reviewSalaryIncome = false,
  initialAccountId = '',
  initialDestinationAccountId = '',
  initialRepaymentAmount = '',
  statementClosingDate,
  purchaseCardId = '',
  originalTransactionId = '',
  transaction,
  initialAmount = '',
  prefillId,
  initialTitle = '',
  initialCategoryId = '',
  savingsGoal,
  refundOriginal = null,
  refundOriginalError = false,
  refundOriginalLoading = false,
  onRefundOriginalRetry
}: TransactionFormContentProps) {
  const accounts = useAccounts();
  const client = useQueryClient();
  const theme = useTheme();
  const { fontScale } = useWindowDimensions();
  const direction = usePreferenceStore((state) => state.direction);
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const preferredAccountId = usePreferenceStore((state) => state.defaultAccountId);
  const { revealed } = useSensitiveVisibility();
  const locale = currentLocale();
  const repaymentReturnTo =
    !transaction && initialType === 'transfer' &&
    /^[a-z\d_-]+$/i.test(initialDestinationAccountId)
      ? sanitizeReturnRoute(`/accounts/${initialDestinationAccountId}`)
      : null;
  const repaymentCardId = repaymentReturnTo ? initialDestinationAccountId : '';
  const cardEntryId = repaymentCardId || purchaseCardId;
  const cardReturnTo =
    repaymentReturnTo ?? (purchaseCardId ? sanitizeReturnRoute(`/accounts/${purchaseCardId}`) : null);
  const categories = useCategories(false, !repaymentCardId);
  const savedTimeZone = usePreferenceStore((state) => cardEntryId ? state.timeZone : undefined);
  const repaymentTimeZone = useMemo(
    () => validTimeZone(savedTimeZone) ? savedTimeZone : undefined,
    [savedTimeZone]
  );
  const [enteredType, setType] = useState<TransactionType>(
    transaction?.type ?? initialType
  );
  const type = repaymentCardId ? 'transfer' : purchaseCardId ? 'expense' : enteredType;
  const [amount, setAmount] = useState(
    transaction
      ? minorToMajorAmountText(
          transaction.amountMinor,
          transaction.currencyCode
        )
      : initialRepaymentAmount || initialAmount
  );
  const [title, setTitle] = useState(transaction?.title ?? initialTitle);
  const [accountId, setAccountId] = useState(
    transaction?.accountId ?? (repaymentCardId ? '' : initialAccountId)
  );
  const [enteredDestination, setDestination] = useState(
    transaction?.destinationAccountId ?? ''
  );
  const destinationAccountId = purchaseCardId ? '' : repaymentCardId || enteredDestination;
  const [categoryId, setCategoryId] = useState(
    transaction?.categoryId ?? initialCategoryId
  );
  const savingsGoalId = savingsGoal?.goalId ?? '';
  const savingsAccountId = savingsGoal?.accountId ?? '';
  const prefillKey = !transaction && (initialAmount || initialTitle || initialCategoryId || savingsGoal)
    ? prefillId ?? JSON.stringify([initialType, initialAmount, initialTitle, initialCategoryId, initialAccountId, savingsGoalId, savingsAccountId])
    : null;
  const appliedPrefill = useRef<string | null>(null);
  const [notes, setNotes] = useState(transaction?.notes ?? '');
  const [occurredAt, setOccurredAt] = useState(
    transaction?.occurredAt ?? Date.now()
  );
  const refundOriginalId =
    transaction?.type === 'refund'
      ? (transaction.originalTransactionId ?? '')
      : initialType === 'refund'
        ? originalTransactionId
        : '';
  const refundLocked = type === 'refund' && Boolean(refundOriginalId);
  const refundDraft = !transaction && refundLocked;
  const salaryDraft = !transaction && reviewSalaryIncome;
  const draftId = refundDraft
    ? `${MANUAL_TRANSACTION_DRAFT_ID}:refund:${refundOriginalId}`
    : repaymentCardId
      ? `${MANUAL_TRANSACTION_DRAFT_ID}:card-repayment:${repaymentCardId}${statementClosingDate ? ":" + statementClosingDate : ""}`
      : purchaseCardId
        ? `${MANUAL_TRANSACTION_DRAFT_ID}:card-purchase:${purchaseCardId}`
        : salaryDraft
          ? `${MANUAL_TRANSACTION_DRAFT_ID}:salary:${initialAccountId}`
          : MANUAL_TRANSACTION_DRAFT_ID;
  const refundable = useRemainingRefundableMinor(
    refundOriginalId,
    refundLocked,
    transaction?.type === 'refund' ? transaction.id : undefined
  );
  const lockedOriginal = refundLocked ? refundOriginal : null;
  const lockedAccountId = lockedOriginal?.accountId ?? '';
  const lockedCategoryId = lockedOriginal?.categoryId ?? '';
  const [error, setError] = useState<string>();
  const [paymentDetailsOpen, setPaymentDetailsOpen] = useState(Boolean(transaction));
  const keyboardLift = useFooterKeyboardLift(true);
  const [repaymentReview, setRepaymentReview] = useState<string | null>(null);
  const [savedFields, setSavedFields] = useState<string>();
  const fields = JSON.stringify([
    transaction?.id, type, amount, title, notes, accountId, destinationAccountId, categoryId, occurredAt
  ]);
  const editSaved = Boolean(transaction && savedFields === fields);
  const amountInput = useRef<TextInput>(null);
  const [amountFocused, setAmountFocused] = useState(false);
  const privateAmounts = hideBalances && !revealed;
  // Keep stored values out of native inputs and accessibility while idle.
  // Formatting a mask into the actual amount would also corrupt saved drafts.
  const maskAmount = privateAmounts && !amountFocused && amount !== '';
  useEffect(() => {
    if (!hideBalances) return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        amountInput.current?.blur();
        setAmountFocused(false);
      }
    });
    return () => subscription.remove();
  }, [hideBalances]);
  const titleInput = useRef<TextInput>(null);
  const noteInput = useRef<TextInput>(null);
  const pendingDetailFocus = useRef<'title' | 'note' | null>(null);
  useEffect(() => {
    if (!paymentDetailsOpen || !pendingDetailFocus.current) return;
    const input = pendingDetailFocus.current === 'title' ? titleInput : noteInput;
    pendingDetailFocus.current = null;
    input.current?.focus();
  }, [paymentDetailsOpen]);
  const [saving, setSaving] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const savingRef = useRef(false);
  const submission = useRef<ManualSubmission | null>(null);
  const savedEdit = useRef<MutationResult<Transaction> | null>(null);
  const transactionRef = useRef(transaction?.id);
  transactionRef.current = transaction?.id;
  useEffect(() => {
    savedEdit.current = null;
    setOperationPending(false);
    savingRef.current = false;
    setSaving(false);
    setError(undefined);
  }, [transaction?.id]);
  const [operationPending, setOperationPending] = useState(false);
  const [recoveryBlocked, setRecoveryBlocked] = useState(false);
  const draftWrites = useRef<Promise<unknown>>(Promise.resolve());
  const discardingDraft = useRef(false);
  const owner = useAppShellStore((state) => state.session?.userId ?? null);
  const ownerRef = useRef(owner);
  ownerRef.current = owner;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [deleted, setDeleted] = useState(transaction?.status === 'deleted');
  const [draftReady, setDraftReady] = useState(Boolean(transaction));
  const [draftCloseTarget, setDraftCloseTarget] =
    useState<ShellDestination | CardReceiptDestination | null>(null);
  const [restoredDraft, setRestoredDraft] = useState<{
    owner: string | null;
    id: string;
  } | null>(null);
  const showRestoredDraft =
    restoredDraft?.owner === owner && restoredDraft?.id === draftId;
  const [draftLoadFailed, setDraftLoadFailed] = useState(false);
  const [draftLoadAttempt, setDraftLoadAttempt] = useState(0);
  const skipNextDraftReload = useRef(false);
  const [picker, setPicker] = useState<'account' | 'destination' | null>(null);
  const defaultCategory =
    !transaction &&
    !refundDraft &&
    type === 'expense' &&
    !operationPending &&
    !recoveryBlocked
      ? categories.data?.find(
          (item: Category) =>
            item.id === 'shopping' &&
            item.kind === 'system' &&
            item.status === 'active' &&
            item.financialType === 'expense'
        )
      : undefined;
  const meaningful = Boolean(
    amount || title || accountId || enteredDestination || categoryId || notes
  );
  const persistManualDraft = useCallback(
    (clearSubmission = false) => {
      const expectedOwner = ownerRef.current;
      const draft = {
        id: draftId,
        transactionType: type,
        amountText: amount,
        accountId: purchaseCardId || accountId || null,
        destinationAccountId: destinationAccountId || null,
        categoryId: categoryId || defaultCategory?.id || null,
        merchant: title || null,
        notes: notes || null,
        occurredAt,
        status: 'editing' as const,
        updatedAt: Date.now(),
        submission: clearSubmission ? null : (submission.current ?? undefined)
      };
      const write = draftWrites.current
        .catch(() => undefined)
        .then(() => {
          if (
            expectedOwner !== ownerRef.current ||
            expectedOwner !==
              (useAppShellStore.getState().session?.userId ?? null)
          )
            throw new Error('stale draft owner');
          return coreFinanceService.saveDraft(draft);
        });
      draftWrites.current = write;
      return write;
    },
    [
      accountId,
      purchaseCardId,
      amount,
      categoryId,
      defaultCategory?.id,
      destinationAccountId,
      notes,
      occurredAt,
      draftId,
      title,
      type
    ]
  );
  const saveManualDraft = useCallback(
    () => persistManualDraft(),
    [persistManualDraft]
  );
  const discard = useCallback(async () => {
    if (!cardEntryId && draftId !== MANUAL_TRANSACTION_DRAFT_ID)
      return coreFinanceService.discardDraft(draftId);
    const expectedOwner = ownerRef.current;
    discardingDraft.current = true;
    setDiscarding(true);
    try {
      // Drain autosaves before deletion, including transfers opened by Quick Save.
      await draftWrites.current.catch(() => undefined);
      if (expectedOwner !== (useAppShellStore.getState().session?.userId ?? null))
        throw new Error('stale draft owner');
      await coreFinanceService.discardDraft(draftId);
      // A tab can remain mounted after closing. Its last prefill was consumed.
      // Successful submissions clear their own fields in the save path.
      if (draftId === MANUAL_TRANSACTION_DRAFT_ID && !submission.current &&
          !savingRef.current && mounted.current && ownerRef.current === expectedOwner) {
        setType('expense');
        setAmount('');
        setTitle('');
        setAccountId('');
        setDestination('');
        setCategoryId('');
        setNotes('');
        setError(undefined);
        setOccurredAt(Date.now());
      }
    } catch (caught) {
      discardingDraft.current = false;
      setDiscarding(false);
      throw caught;
    }
  }, [draftId, cardEntryId]);
  const refundReturnTo = refundDraft
    ? sanitizeReturnRoute(`/transactions/${refundOriginalId}`)
    : null;
  const draftReturnTo = refundReturnTo ?? cardReturnTo;
  const closeDraft = useCallback(() => {
    if (draftReturnTo) setDraftCloseTarget(draftReturnTo);
  }, [draftReturnTo]);
  const { requestClose, leaveAfterSave } = useTransactionDraftGuard({
    meaningful:
      (draftReady || showRestoredDraft) &&
      !transaction &&
      meaningful &&
      !operationPending &&
      !recoveryBlocked &&
      !draftCloseTarget,
    discard,
    close: draftReturnTo ? closeDraft : undefined
  });
  // Release the draft guard before returning across the tab/root navigator boundary.
  useEffect(() => {
    if (!draftCloseTarget) return;
    if (typeof draftCloseTarget === 'string') {
      router.dismissTo(draftCloseTarget);
    } else if (draftCloseTarget.owner === owner && draftCloseTarget.cardId === cardEntryId) {
      router.replace({
        pathname: '/accounts/[id]/receipt',
        params: { id: draftCloseTarget.cardId, transactionId: draftCloseTarget.transactionId }
      });
    }
  }, [draftCloseTarget, owner, cardEntryId]);
  useFocusEffect(
    useCallback(() => {
      discardingDraft.current = false;
      setDiscarding(false);
      setDraftCloseTarget(null);
    }, [])
  );
  useFocusEffect(
    useCallback(() => {
      if (!draftReturnTo) return;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        if (
          !savingRef.current &&
          !operationPending &&
          !recoveryBlocked &&
          !draftCloseTarget &&
          draftReady
        ) {
          requestClose();
        }
        return true;
      });
      return () => subscription.remove();
    }, [
      draftReturnTo,
      requestClose,
      operationPending,
      recoveryBlocked,
      draftCloseTarget,
      draftReady
    ])
  );
  const fallbackAccount = accounts.data?.find((account) => account.id === preferredAccountId) ??
    accounts.data?.find((account) => account.isDefault) ??
    accounts.data?.[0];
  const sourceAccountId = purchaseCardId || lockedAccountId || accountId ||
    (repaymentCardId ? undefined : fallbackAccount?.id);
  const resolvedCategoryId =
    type === 'transfer'
      ? ''
      : lockedCategoryId ||
        categoryId ||
        (draftReady || showRestoredDraft ? defaultCategory?.id : '') ||
        '';
  const selectedDestination = accounts.data?.find(
    (item: Account) => item.id === destinationAccountId
  );
  const repaymentCard =
    repaymentCardId && selectedDestination?.type === 'credit_card' &&
    selectedDestination.status === 'active' ? selectedDestination : undefined;
  const selectedAccount = accounts.data?.find((item: Account) =>
    item.id === sourceAccountId &&
    (!purchaseCardId || (item.type === 'credit_card' && item.status === 'active')) &&
    (!repaymentCardId || (
      item.id !== repaymentCardId && item.status === 'active' &&
      item.currencyCode === repaymentCard?.currencyCode
    ))
  );
  const entryCard = purchaseCardId ? selectedAccount : repaymentCard;
  const cardUnavailable = Boolean(cardEntryId && !entryCard);
  const cardLabel = translate(purchaseCardId ? 'coreFinance.cardPurchase.usingCard' : 'coreFinance.form.destination');
  const selectedCategory = categories.data?.find(
    (item: Category) => item.id === resolvedCategoryId
  );
  useEffect(() => {
    if (
      !draftReady ||
      !categories.data ||
      (type !== 'expense' && type !== 'income')
    )
      return;
    if (
      categoryId &&
      (!selectedCategory ||
        selectedCategory.status !== 'active' ||
        selectedCategory.financialType !== type)
    )
      setCategoryId('');
  }, [categories.data, categoryId, draftReady, selectedCategory, type]);
  const formOwner = useRef(owner);
  useEffect(() => {
    if (formOwner.current === owner) return;
    formOwner.current = owner;
    submission.current = null;
    savedEdit.current = null;
    setOperationPending(false);
    setRecoveryBlocked(false);
    setSaving(false);
    savingRef.current = false;
    setDraftReady(Boolean(transaction));
    setDraftLoadFailed(false);
    setPaymentDetailsOpen(Boolean(transaction));
    pendingDetailFocus.current = null;
    setRepaymentReview(null);
    skipNextDraftReload.current = false;
    setAmount('');
    setTitle('');
    setNotes('');
    setAccountId('');
    setDestination('');
    setCategoryId('');
    setError(undefined);
  }, [owner, transaction]);
  const selectedCurrencyCode = transaction
    ? (selectedAccount?.currencyCode ?? transaction.currencyCode)
    : (lockedOriginal?.currencyCode ?? repaymentCard?.currencyCode ??
      selectedAccount?.currencyCode ?? 'SAR');
  const repaymentReviewKey = repaymentCardId
    ? JSON.stringify([fields, selectedCurrencyCode, repaymentTimeZone])
    : null;
  const cardAccountsReadable = !cardEntryId || hasReadableSnapshot(accounts);
  const purchaseCategoriesReadable = !purchaseCardId || hasReadableSnapshot(categories);
  useEffect(() => {
    if (repaymentReview && (
      !cardAccountsReadable || !repaymentCard || !selectedAccount ||
      repaymentReview !== repaymentReviewKey
    )) setRepaymentReview(null);
  }, [repaymentReview, repaymentReviewKey, cardAccountsReadable, repaymentCard, selectedAccount]);
  const editDirty = Boolean(
    transaction &&
    (type !== transaction.type ||
      parseAmountToMinor(amount, selectedCurrencyCode) !==
        transaction.amountMinor ||
      title !== transaction.title ||
      sourceAccountId !== transaction.accountId ||
      (destinationAccountId || null) !== transaction.destinationAccountId ||
      (type === 'transfer' ? null : resolvedCategoryId || null) !==
        transaction.categoryId ||
      notes !== (transaction.notes ?? '') ||
      occurredAt !== transaction.occurredAt)
  );
  const closeEdit = () => {
    if (editSaved || !editDirty) {
      router.back();
      return;
    }
    Alert.alert(
      translate('coreFinance.transaction.leaveEditTitle'),
      translate('coreFinance.transaction.leaveEditMessage'),
      [
        { text: translate('coreFinance.cancel'), style: 'cancel' },
        {
          text: translate('coreFinance.transaction.discardChanges'),
          style: 'destructive',
          onPress: () => router.back()
        }
      ]
    );
  };

  useFocusEffect(
    useCallback(() => {
      if (transaction || savingRef.current || submission.current) return;
      const expectedOwner = owner;
      if (skipNextDraftReload.current && prefillKey === appliedPrefill.current) {
        skipNextDraftReload.current = false;
        return;
      }
      let current = true;
      setDraftReady(false);
      setDraftLoadFailed(false);
      setError(undefined);
      void coreFinanceService
        .loadDraft(draftId)
        .then((draft) => {
          if (
            !current ||
            expectedOwner !== ownerRef.current ||
            savingRef.current ||
            submission.current ||
            !mounted.current
          )
            return;
          if (draft) {
            setType(draft.transactionType ?? initialType);
            setAmount(draft.amountText);
            setTitle(draft.merchant ?? '');
            if ((repaymentCardId && draft.merchant?.trim()) || draft.notes?.trim()) {
              setPaymentDetailsOpen(true);
            }
            setAccountId(purchaseCardId ? '' : (draft.accountId ?? ''));
            setDestination(repaymentCardId ? '' : (draft.destinationAccountId ?? ''));
            setCategoryId(draft.categoryId ?? '');
            setNotes(draft.notes ?? '');
            setOccurredAt(draft.occurredAt ?? Date.now());
            if (draft.submission) {
              const restored = manualSubmissionSchema.safeParse(
                draft.submission
              );
              const now = Date.now();
              recordManualDiagnostic('restore', {
                operationId: draft.submission.operationId,
                firstAttemptAt: draft.submission.firstAttemptAt,
                phase: restored.success ? restored.data.phase : 'blocked'
              });
              if (
                !restored.success ||
                (purchaseCardId && (restored.data.input.type !== 'expense' ||
                  restored.data.input.accountId !== purchaseCardId)) ||
                (repaymentCardId && (
                  restored.data.input.type !== 'transfer' ||
                  restored.data.input.destinationAccountId !== repaymentCardId ||
                  restored.data.input.accountId === repaymentCardId
                )) ||
                draft.submission.firstAttemptAt > now ||
                draft.submission.firstAttemptAt > draft.updatedAt ||
                (draft.submission.phase !== 'saved' &&
                  now - draft.submission.firstAttemptAt > 86400000)
              ) {
                setRecoveryBlocked(true);
                setError(translate('coreFinance.manual.reconcile'));
              } else {
                submission.current =
                  restored.data.phase === 'submitting'
                    ? { ...restored.data, phase: 'unknown' }
                    : restored.data;
                setOperationPending(true);
                setError(
                  translate(
                    restored.data.phase === 'saved'
                      ? 'coreFinance.manual.savedRefresh'
                      : 'coreFinance.manual.uncertain'
                  )
                );
              }
            }
          }
          // The prefill wins over a saved draft, but never over a submission
          // being recovered.
          if (prefillKey && appliedPrefill.current !== prefillKey && !draft?.submission) {
            setType(initialType);
            setAmount(initialAmount);
            setTitle(initialTitle);
            setCategoryId(initialCategoryId);
            setAccountId(initialAccountId);
            setDestination(savingsAccountId);
            setNotes('');
            setOccurredAt(Date.now());
          }
          appliedPrefill.current = prefillKey;
          setRestoredDraft({ owner: expectedOwner, id: draftId });
          setDraftReady(true);
        })
        .catch(() => {
          if (
            current &&
            expectedOwner === ownerRef.current &&
            mounted.current
          ) {
            setDraftLoadFailed(true);
            setError(translate('coreFinance.state.error'));
          }
        });
      return () => {
        current = false;
      };
    }, [initialType, draftId, transaction, owner, draftLoadAttempt, repaymentCardId, purchaseCardId, initialAmount, initialTitle, initialCategoryId, savingsAccountId, initialAccountId, prefillKey])
  );

  useEffect(() => {
    if (
      !draftReady ||
      transaction ||
      !meaningful ||
      saving ||
      operationPending ||
      recoveryBlocked
    )
      return;
    const timeout = setTimeout(() => {
      if (discardingDraft.current) return;
      void saveManualDraft().catch(() =>
        setError(translate('coreFinance.state.error'))
      );
    }, 250);
    return () => clearTimeout(timeout);
  }, [
    draftReady,
    meaningful,
    refundDraft,
    saveManualDraft,
    saving,
    operationPending,
    recoveryBlocked,
    transaction
  ]);
  const save = async (confirmedRepayment?: string) => {
    if (discardingDraft.current || editSaved || savingRef.current || deleted || recoveryBlocked || !draftReady ||
      !cardAccountsReadable || !purchaseCategoriesReadable) return;
    savingRef.current = true;
    const expectedOwner = ownerRef.current;
    const expectedTransaction = transactionRef.current;
    const stillCurrent = () =>
      mounted.current &&
      expectedTransaction === transactionRef.current &&
      expectedOwner === ownerRef.current &&
      expectedOwner === (useAppShellStore.getState().session?.userId ?? null);
    const finishSaved = async (scopes: readonly string[]) => {
      if (submission.current) await persistManualDraft();
      if (!stillCurrent()) return;
      if (transaction && savedEdit.current) {
        client.setQueryData(coreFinanceKeys.transaction(transaction.id), savedEdit.current.value);
        void invalidateCoreFinanceScopes(client, scopes).catch(() =>
          recordManualDiagnostic('refresh', { failed: true })
        );
        savedEdit.current = null;
        setOperationPending(false);
        setError(undefined);
        setSavedFields(fields);
        return;
      }
      await invalidateCoreFinanceScopes(
        client,
        scopes,
        savedEdit.current?.value.syncStatus !== 'pending' &&
          !submission.current?.pendingSync
      );
      if (!stillCurrent()) return;
      const cardTransactionId = cardReturnTo ? submission.current?.transactionId : undefined;
      const salaryIncomeId = reviewSalaryIncome && type === 'income' && !submission.current?.pendingSync
        ? submission.current?.transactionId : undefined;
      const saved = submission.current;
      const savingsReview = saved?.savingsGoalId && saved.input.type === 'transfer' &&
        saved.transactionId && !saved.pendingSync
        ? { goalId: saved.savingsGoalId, transactionId: saved.transactionId }
        : null;
      if (!transaction) {
        await draftWrites.current;
        if (!stillCurrent()) return;
        await discard();
        if (!stillCurrent()) return;
        submission.current = null;
        setOperationPending(false);
        setType(initialType);
        setAmount('');
        setTitle('');
        setAccountId(refundDraft ? lockedAccountId : '');
        setDestination('');
        setCategoryId(refundDraft ? lockedCategoryId : '');
        setNotes('');
        setOccurredAt(Date.now());
      }
      if (transaction && router.canGoBack()) router.back();
      else if (transaction) router.replace('/(tabs)/transactions');
      else leaveAfterSave(() => {
        if (cardTransactionId) {
          setDraftCloseTarget({
            cardId: cardEntryId,
            transactionId: cardTransactionId,
            owner: expectedOwner
          });
        } else if (cardReturnTo) {
          setDraftCloseTarget(cardReturnTo);
        } else if (savingsReview) {
          router.replace({
            pathname: '/savings/[goalId]/movement',
            params: savingsReview
          });
        } else {
          router.replace(salaryIncomeId ? `/salary/receipt/${salaryIncomeId}` : '/(tabs)/transactions');
        }
      });
    };
    if (submission.current?.phase === 'saved' || savedEdit.current) {
      setSaving(true);
      try {
        await finishSaved(
          savedEdit.current?.affectedScopes ??
            submission.current?.affectedScopes ?? [
              'home.summary',
              'accounts.balances',
              'transactions.list',
              'reports.live'
            ]
        );
      } catch {
        if (stillCurrent())
          setError(translate('coreFinance.manual.savedRefresh'));
      } finally {
        if (stillCurrent()) {
          savingRef.current = false;
          setSaving(false);
        }
      }
      return;
    }
    const resolvedAccount = sourceAccountId;
    const currencyCode = selectedCurrencyCode;
    const amountMinor = parseManualAmount(amount, currencyCode);
    const normalizedTitle = manualTitle(
      title,
      type === 'expense' || type === 'income'
        ? ((locale === 'ar'
            ? selectedCategory?.labelAr
            : selectedCategory?.labelEn) ?? '')
        : type === 'transfer'
          ? translate('coreFinance.type.transfer')
          : ''
    );
    const normalizedNote = normalizeManualNote(notes);
    const linkedReasonInvalid =
      refundLocked &&
      normalizedNote !== null &&
      normalizedNote !== undefined &&
      normalizedNote.includes('\n');
    const resolvedOriginalTransactionId =
      refundLocked && lockedOriginal
        ? lockedOriginal.id
        : (transaction?.originalTransactionId ?? null);
    const categoryRequired =
      type !== 'transfer' && type !== 'refund' && !resolvedCategoryId;
    if (
      !submission.current &&
      (!amountMinor ||
        !resolvedAccount ||
        !normalizedTitle ||
        normalizedNote === undefined ||
        linkedReasonInvalid ||
        !validManualDate(occurredAt) ||
        (!transaction &&
          (!selectedAccount ||
            selectedAccount.status !== 'active' ||
            selectedAccount.currencyCode !== currencyCode)) ||
        categoryRequired ||
        cardUnavailable ||
        (type === 'transfer' &&
          (!selectedDestination ||
            destinationAccountId === resolvedAccount ||
            selectedDestination.currencyCode !== currencyCode ||
            (!transaction && selectedDestination.status !== 'active'))) ||
        ((type === 'expense' || type === 'income') &&
          (!selectedCategory ||
            selectedCategory.status !== 'active' ||
            selectedCategory.financialType !== type)) ||
        (type === 'refund' && !resolvedOriginalTransactionId))
    ) {
      const failedRules = {
        amount: !amountMinor,
        account_missing: !resolvedAccount,
        title: !normalizedTitle,
        note: normalizedNote === undefined,
        linked_note_multiline: linkedReasonInvalid,
        date: !validManualDate(occurredAt),
        account_reference: !transaction && !selectedAccount,
        account_status:
          !transaction &&
          Boolean(selectedAccount && selectedAccount.status !== 'active'),
        account_currency:
          !transaction &&
          Boolean(
            selectedAccount && selectedAccount.currencyCode !== currencyCode
          ),
        category_missing: categoryRequired,
        destination_reference: type === 'transfer' && !selectedDestination,
        destination_same:
          type === 'transfer' && destinationAccountId === resolvedAccount,
        destination_currency:
          type === 'transfer' &&
          Boolean(
            selectedDestination &&
            selectedDestination.currencyCode !== currencyCode
          ),
        destination_status:
          type === 'transfer' &&
          !transaction &&
          Boolean(
            selectedDestination && selectedDestination.status !== 'active'
          ),
        category_reference:
          (type === 'expense' || type === 'income') && !selectedCategory,
        category_status:
          (type === 'expense' || type === 'income') &&
          Boolean(selectedCategory && selectedCategory.status !== 'active'),
        category_type:
          (type === 'expense' || type === 'income') &&
          Boolean(selectedCategory && selectedCategory.financialType !== type),
        refund_reference: type === 'refund' && !resolvedOriginalTransactionId
      };
      recordManualDiagnostic('input', {
        failed: true,
        validationRules: Object.entries(failedRules)
          .filter(([, failed]) => failed)
          .map(([rule]) => rule)
      });
      const message =
        amount && !amountMinor
          ? 'coreFinance.validation.amount'
          : title.trim() && !normalizedTitle
            ? 'coreFinance.manual.title'
            : normalizedNote === undefined || linkedReasonInvalid
              ? 'coreFinance.manual.note'
              : !validManualDate(occurredAt)
                ? 'coreFinance.manual.date'
                : transaction && categoryRequired
                  ? 'coreFinance.manual.category'
                  : 'coreFinance.validation.required';
      setError(translate(message));
      if (!amountMinor) amountInput.current?.focus();
      else if (!normalizedTitle || normalizedNote === undefined) {
        const field = !normalizedTitle ? 'title' : 'note';
        if ((repaymentCardId || field === 'note') && !paymentDetailsOpen) {
          pendingDetailFocus.current = field;
          setPaymentDetailsOpen(true);
        } else {
          const input = field === 'title' ? titleInput : noteInput;
          input.current?.focus();
        }
      }
      savingRef.current = false;
      return;
    }
    if (
      !submission.current &&
      refundLocked &&
      (!lockedOriginal ||
        lockedOriginal.type !== 'expense' ||
        !isConfirmedTransaction(lockedOriginal) ||
        amountMinor! > (refundable.data ?? 0))
    ) {
      recordManualDiagnostic('input', {
        failed: true,
        validationRules: ['refund_eligibility']
      });
      setError(translate('coreFinance.validation.refund'));
      savingRef.current = false;
      return;
    }
    if (repaymentReviewKey && !submission.current && confirmedRepayment !== repaymentReviewKey) {
      setRepaymentReview(repaymentReviewKey);
      savingRef.current = false;
      return;
    }
    setSaving(true);
    let preparationPending = false;
    let financialDispatched = false;
    let diagnosticStage: ManualDiagnosticStage = 'input';
    try {
      const input =
        submission.current?.input ??
        transactionInputSchema.parse({
          type,
          amountMinor,
          currencyCode,
          accountId: resolvedAccount,
          destinationAccountId:
            type === 'transfer' ? destinationAccountId || null : null,
          feeMinor: transaction?.feeMinor ?? 0,
          categoryId: type === 'transfer' ? null : resolvedCategoryId || null,
          title: normalizedTitle,
          merchant: transaction?.merchant ?? null,
          occurredAt,
          notes: normalizedNote,
          originalTransactionId: resolvedOriginalTransactionId,
          obligationId: transaction?.obligationId ?? null
        });
      if (!transaction && !submission.current) {
        submission.current = {
          version: 1,
          operationId: randomUUID(),
          input,
          ...(savingsGoalId && input.type === 'transfer' && input.destinationAccountId === savingsAccountId
            ? { savingsGoalId }
            : {}),
          firstAttemptAt: Date.now(),
          phase: 'submitting',
          ...(refundLocked && lockedOriginal
            ? { expectedVersion: lockedOriginal.version }
            : {})
        };
        setOperationPending(true);
      }
      // Durable identity and immutable payload precede any financial transport.
      if (!transaction) {
        diagnosticStage = 'prepare';
        preparationPending = true;
        await persistManualDraft();
        preparationPending = false;
      }
      if (!stillCurrent()) return;
      financialDispatched = true;
      diagnosticStage = 'request';
      recordManualDiagnostic(diagnosticStage, {
        operationId: submission.current?.operationId
      });
      const mutation = transaction
        ? await coreFinanceService.updateTransaction(transaction.id, input)
        : refundLocked
          ? await coreFinanceService.createTransaction(
              submission.current!.input,
              submission.current!.operationId,
              undefined,
              submission.current!.expectedVersion
            )
          : await coreFinanceService.createTransaction(
              submission.current!.input,
              submission.current!.operationId
            );
      if (!stillCurrent()) return;
      if (!transaction && cardEntryId) {
        client.setQueryData(coreFinanceKeys.transaction(mutation.value.id), mutation.value);
      }
      if (transaction) {
        savedEdit.current = mutation;
        setOperationPending(true);
      }
      diagnosticStage = 'receipt';
      recordManualDiagnostic(diagnosticStage, {
        operationId: submission.current?.operationId
      });
      if (submission.current)
        submission.current = {
          ...submission.current,
          phase: 'saved',
          transactionId: mutation.value.id,
          pendingSync: mutation.value.syncStatus === 'pending',
          affectedScopes: [...mutation.affectedScopes]
        };
      diagnosticStage = 'refresh';
      await finishSaved(mutation.affectedScopes);
    } catch (caught) {
      if (!stillCurrent()) return;
      recordManualDiagnostic(diagnosticStage, {
        operationId: submission.current?.operationId,
        failed: true,
        ...(caught instanceof CoreFinanceError ? caught.metadata : {})
      });
      if (
        preparationPending &&
        caught instanceof CoreFinanceError &&
        caught.metadata?.domainCode === 'MANUAL_SUBMISSION_CONFLICT'
      ) {
        // Another unresolved operation owns the draft; never clear its journal.
        submission.current = null;
        setOperationPending(false);
        setRecoveryBlocked(true);
        setError(translate('coreFinance.manual.reconcile'));
        return;
      }
      if (submission.current?.phase === 'saved' || savedEdit.current)
        setError(translate('coreFinance.manual.savedRefresh'));
      else {
        const uncertain =
          (Boolean(submission.current) || Boolean(transaction)) &&
          (submission.current?.phase === 'unknown' ||
            (financialDispatched &&
              (!(caught instanceof CoreFinanceError) ||
                caught.metadata?.uncertain === true ||
                (!caught.metadata &&
                  ['offline', 'unknown'].includes(caught.code)))));
        if (submission.current) {
          if (uncertain)
            submission.current = { ...submission.current, phase: 'unknown' };
          else submission.current = null;
          try {
            await persistManualDraft(!uncertain);
          } catch {
            setRecoveryBlocked(uncertain);
          }
          setOperationPending(uncertain);
        }
        const domain =
          caught instanceof CoreFinanceError
            ? caught.metadata?.domainCode
            : undefined;
        setError(
          translate(
            uncertain
              ? 'coreFinance.manual.uncertain'
              : domain === 'OFFLINE_CREATE_UNSUPPORTED'
                ? 'coreFinance.manual.offlineCreate'
                : domain === 'LOCAL_CREATE_EDIT_UNSUPPORTED'
                  ? 'coreFinance.manual.localCreateEdit'
                  : domain === 'OFFLINE_EDIT_UNSUPPORTED'
                    ? 'coreFinance.manual.offlineEdit'
                    : domain === 'LOCAL_PERSISTENCE_FAILED'
                      ? 'coreFinance.manual.editLocalSave'
                      : preparationPending
                        ? 'coreFinance.manual.localSave'
                        : domain === 'AMOUNT_BELOW_REFUNDED'
                          ? 'coreFinance.validation.refundFloor'
                          : domain === 'CATEGORY_INVALID'
                            ? 'coreFinance.manual.category'
                            : domain?.startsWith('ACCOUNT_')
                              ? 'coreFinance.manual.account'
                              : caught instanceof CoreFinanceError &&
                                  caught.metadata?.status === 401
                                ? 'coreFinance.manual.auth'
                                : caught instanceof CoreFinanceError &&
                                    caught.metadata?.status === 429
                                  ? 'coreFinance.manual.rateLimit'
                                  : 'coreFinance.validation.invalid'
          )
        );
      }
    } finally {
      if (stillCurrent()) {
        savingRef.current = false;
        setSaving(false);
      }
    }
  };
  if (draftLoadFailed)
    return (
      <StateView
        state="error"
        title={translate('coreFinance.state.error')}
        actionLabel={translate('coreFinance.action.retry')}
        onAction={() => setDraftLoadAttempt((attempt) => attempt + 1)}
      />
    );
  if (
    accounts.isLoading ||
    (!repaymentCardId && categories.isLoading) ||
    (!transaction && !showRestoredDraft) ||
    (refundLocked && refundOriginalLoading) ||
    (refundLocked && refundable.isLoading)
  )
    return (
      <StateView
        state="loading"
        title={translate('coreFinance.state.loading')}
      />
    );
  if (
    (accounts.isError && (!accounts.data || !cardAccountsReadable)) ||
    (!repaymentCardId && categories.isError && (!categories.data || !purchaseCategoriesReadable)) ||
    (refundLocked && (refundOriginalError || !refundOriginal)) ||
    (refundLocked && refundable.isError)
  )
    return (
      <StateView
        state="error"
        title={translate(
          submission.current?.phase === 'saved' || savedEdit.current
            ? 'coreFinance.manual.savedRefresh'
            : 'coreFinance.state.error'
        )}
        actionLabel={translate('coreFinance.action.retry')}
        onAction={() => {
          if (savedEdit.current) {
            void save();
            return;
          }
          void accounts.refetch();
          if (!repaymentCardId) void categories.refetch();
          if (refundLocked) {
            onRefundOriginalRetry?.();
            void refundable.refetch();
          }
        }}
      />
    );
  const sourceLabel = translate(repaymentCardId
    ? 'coreFinance.cardRepayment.source'
    : type === 'transfer' ? 'coreFinance.form.sourceAccount' : 'coreFinance.transaction.account');
  const pickerSheets = (
    <>
      {picker === 'account' || picker === 'destination' ? (
        <AppSheet
          title={picker === 'account' ? sourceLabel : translate('coreFinance.form.destination')}
          titleStyle={repaymentCardId ? styles.repaymentSheetTitle : undefined}
          visible
          onDismiss={() => setPicker(null)}
        >
          <AccountPicker
            currencyCode={
              repaymentCard?.currencyCode ?? (picker === 'destination' ? selectedCurrencyCode : undefined)
            }
            excludedIds={
              repaymentCardId ? [repaymentCardId]
                : picker === 'destination' && sourceAccountId ? [sourceAccountId] : []
            }
            selectedId={
              picker === 'account' ? (repaymentCardId ? selectedAccount?.id : sourceAccountId) : destinationAccountId
            }
            onSelect={(account) => {
              if (picker === 'account') {
                setAccountId(account.id);
                if (
                  !repaymentCardId && destinationAccountId &&
                  (destinationAccountId === account.id ||
                    selectedDestination?.currencyCode !== account.currencyCode)
                )
                  setDestination('');
              } else if (account.id !== sourceAccountId) {
                setDestination(account.id);
              }
              setError(undefined);
              setPicker(null);
            }}
          />
        </AppSheet>
      ) : null}
    </>
  );

  const categoryLabel = selectedCategory
    ? locale === 'ar'
      ? selectedCategory.labelAr
      : selectedCategory.labelEn
    : translate('coreFinance.transaction.chooseCategory');
  const openPicker = async (target: 'account' | 'destination' | 'category') => {
    if (!draftReady || savingRef.current || operationPending || recoveryBlocked)
      return;
    if (repaymentCardId) {
      if (repaymentCard && target === 'account') setPicker('account');
      return;
    }
    if (target === 'category') {
      if (!transaction) await saveManualDraft();
      openCategorySelection({
        selectedId: resolvedCategoryId,
        financialType:
          type === 'expense' || type === 'income' ? type : undefined,
        onSelect: (nextCategoryId) => {
          if (!nextCategoryId) return;
          if (!transaction) skipNextDraftReload.current = true;
          setCategoryId(nextCategoryId);
          setError(undefined);
        }
      });
      return;
    }
    if (transaction) {
      setPicker(target);
      return;
    }
    await saveManualDraft();
    router.push(
      `/modals/account-picker?draft=manual&field=${
        target === 'account' ? 'accountId' : 'destinationAccountId'
      }${
        target === 'destination'
          ? `&currencyCode=${encodeURIComponent(selectedCurrencyCode)}` +
            (sourceAccountId ? `&sourceId=${encodeURIComponent(sourceAccountId)}` : '')
          : ''
      }`
    );
  };
  const headerSaveLabel = translate(repaymentCardId && !operationPending
    ? 'coreFinance.cardRepayment.review'
    : purchaseCardId && !operationPending ? 'coreFinance.cardPurchase.save' : 'coreFinance.form.save');
  const saveDisabled = discarding || editSaved || !draftReady || saving || recoveryBlocked || Boolean(transaction && deleted) ||
    (cardUnavailable && !submission.current);
  const repaymentAmount = repaymentReview ? parseManualAmount(amount, selectedCurrencyCode) : null;
  const dateField = (
    <TransactionDateField
      label={repaymentCardId ? translate('planning.obligation.paymentDate') : undefined}
      value={occurredAt}
      maximumDate={new Date()}
      timeZone={repaymentTimeZone}
      disabled={!draftReady || saving || operationPending || recoveryBlocked || Boolean(transaction && deleted)}
      onChange={setOccurredAt}
    />
  );
  const titleField = (
      <FormField
        inputRef={titleInput}
        label={translate('coreFinance.form.title')}
        editable={
          draftReady &&
          !saving &&
          !operationPending &&
          !recoveryBlocked &&
          (!transaction || !deleted)
        }
        value={title}
        onChangeText={(value) => {
          setTitle(value);
          setError(undefined);
        }}
      />
  );
  const noteField = (
      <FormField
        inputRef={noteInput}
        label={translate('coreFinance.form.note')}
        editable={
          draftReady &&
          !saving &&
          !operationPending &&
          !recoveryBlocked &&
          (!transaction || !deleted)
        }
        maxLength={500}
        multiline
        numberOfLines={3}
        placeholder={translate('coreFinance.form.notePlaceholder')}
        style={styles.noteInput}
        value={notes}
        onChangeText={(value) => {
          setNotes(value);
          setError(undefined);
        }}
      />
  );
  const newEntry = !transaction && !cardEntryId;
  const heroForeground = cardEntryId
    ? colorTokens.surface.white
    : amountFocused ? theme.colors.primary : theme.colors.content.primary;

  return (
    <View style={[styles.editRoot, { backgroundColor: theme.colors.background, paddingBottom: keyboardLift }]}>
      <View
        style={[
          styles.editHeader,
          newEntry && styles.newEntryHeader,
          {
            backgroundColor: theme.colors.background,
            borderBottomColor: theme.colors.borders.subtle
          }
        ]}
      >
        <Pressable
          accessibilityLabel={translate('appShell.navigation.close')}
          accessibilityRole="button"
          disabled={!draftReady || Boolean(cardEntryId && saving)}
          onPress={transaction ? closeEdit : requestClose}
          style={styles.headerAction}
        >
          <DesignIcon
            name="close"
            label={translate('appShell.navigation.close')}
            color={theme.colors.content.link}
            decorative
          />
        </Pressable>
        <Text
          numberOfLines={2}
          style={[styles.editTitle, { color: theme.colors.content.primary }]}
        >
          {transaction
            ? translateDynamic('coreFinance.transaction.editNamed', {
                type: translate(`coreFinance.type.${type}` as never)
              })
            : translate(
                purchaseCardId ? 'coreFinance.cardPurchase.title' : repaymentCardId ? 'coreFinance.accounts.statement.recordPayment'
                  : salaryDraft ? 'planning.salary.recordIncome'
                  : refundDraft ? 'coreFinance.type.refund' : 'coreFinance.form.addTitle'
              )}
        </Text>
        <View style={styles.headerAction} />
      </View>
      <View testID="manual-save-feedback">
        {editSaved && !error ? (
          <Text accessibilityLiveRegion="polite" accessibilityRole="alert"
            style={{ color: theme.colors.status.success, paddingHorizontal: spacing.lg }}>
            {translate('coreFinance.manual.edited')}
          </Text>
        ) : null}
        {error || cardUnavailable ? (
          <Text
            accessibilityRole="alert"
            style={{
              color: theme.colors.status.danger,
              paddingHorizontal: spacing.lg
            }}
          >
            {error ?? translate(purchaseCardId ? 'coreFinance.cardPurchase.unavailable' : 'coreFinance.cardRepayment.unavailable')}
          </Text>
        ) : null}
      </View>
      <KeyboardAwareScrollView
        pinnedFooter
        contentContainerStyle={[styles.editStack, cardEntryId ? styles.cardEntryStack : undefined]}
        keyboardShouldPersistTaps="handled"
      >
        <View testID="transaction-edit-hero" style={[styles.editHero, cardEntryId ? styles.repaymentHero : undefined]}>
          {cardEntryId ? (
            <View
              style={[styles.repaymentIdentity, { flexDirection: direction === 'rtl' ? 'row-reverse' : 'row' }]}
              accessible
              accessibilityLabel={[cardLabel, entryCard?.name].filter(Boolean).join(', ')}
            >
              <DesignIcon name="card" label="" decorative size="md" color={colorTokens.teal[100]} />
              <View style={styles.repaymentCardCopy}>
                <StyledText variant="caption" style={[styles.onTealMuted, leadingTextStyle(direction)]}>
                  {cardLabel}
                </StyledText>
                <StyledText variant="subtitle" style={[styles.onTeal, leadingTextStyle(direction)]}>
                  {entryCard?.name ?? '—'}
                </StyledText>
              </View>
            </View>
          ) : null}
          {refundLocked || cardEntryId || salaryDraft ? null : (
            <View
              testID="transaction-edit-type-selector"
              style={[
                styles.typeSelector,
                {
                  direction: 'ltr',
                  flexDirection: direction === 'rtl' ? 'row-reverse' : 'row'
                }
              ]}
            >
              {editSupportedTypes.map((item) => {
                const label = translate(`coreFinance.type.${item}` as never);
                const selected = item === type;
                return (
                  <Pressable
                    key={item}
                    testID={`transaction-edit-type-${item}`}
                    accessibilityLabel={`${label} ${translate(
                      selected
                        ? 'designSystem.state.selected'
                        : deleted
                          ? 'designSystem.state.disabled'
                          : 'designSystem.state.available'
                    )}`}
                    accessibilityRole="button"
                    accessibilityState={{
                      selected,
                      disabled: !draftReady || deleted
                    }}
                    disabled={
                      !draftReady ||
                      saving ||
                      operationPending ||
                      recoveryBlocked ||
                      Boolean(transaction && deleted)
                    }
                    onPress={() => {
                      setType(item);
                      if (item === 'transfer') setCategoryId('');
                      else setDestination('');
                    }}
                    style={({ pressed }) => [
                      styles.typeOption,
                      {
                        backgroundColor: selected
                          ? theme.colors.interactions.primary
                          : pressed
                            ? theme.colors.interactions.quietPressed
                            : theme.colors.surfaces.grouped,
                        opacity: transaction && deleted ? 0.56 : 1
                      }
                    ]}
                  >
                    <Text
                      numberOfLines={2}
                      style={[
                        styles.typeOptionText,
                        {
                          color: selected
                            ? theme.colors.content.inverse
                            : theme.colors.content.primary
                        }
                      ]}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
          <View style={styles.amountBlock}>
            {transaction && !cardEntryId && (
              <View style={[styles.amountPrompt, { direction }]}>
                <DesignIcon name="edit" decorative color={theme.colors.content.link} size="sm" />
                <StyledText accessible={false} style={[styles.fieldLabel, { color: theme.colors.content.link }]}>
                  {translate('coreFinance.form.amount')}
                </StyledText>
              </View>
            )}
            {cardEntryId ? (
              <StyledText accessible={false} variant="caption" style={styles.onTealMuted}>
                {translate('coreFinance.form.amount')}
              </StyledText>
            ) : null}
            <Pressable
              testID="transaction-edit-amount-unit"
              accessible={false}
              onPress={() => amountInput.current?.focus()}
              style={cardEntryId ? [
                styles.cardAmountEditor,
                { borderBottomColor: amountFocused ? colorTokens.teal[100] : 'transparent' }
              ] : [
                styles.amountEditor,
                newEntry && styles.newAmountEditor,
                newEntry && direction === 'ltr' && { flexDirection: 'row' }
              ]}
            >
              {newEntry && (
                <View style={[styles.amountPrompt, { direction }]}>
                  <DesignIcon name="edit" decorative color={theme.colors.content.link} size="sm" />
                  {(maskAmount || amount.length < 6) && (
                    <StyledText
                      accessible={false}
                      style={[styles.fieldLabel, { color: theme.colors.content.link, flexShrink: 1 }]}
                    >
                      {translate(amount ? 'coreFinance.form.amount' : 'coreFinance.form.enterAmount')}
                    </StyledText>
                  )}
                </View>
              )}
              <TextInput
                ref={amountInput}
                onFocus={() => setAmountFocused(true)}
                onBlur={() => setAmountFocused(false)}
                accessibilityLabel={translate('coreFinance.form.amount')}
                keyboardType="decimal-pad"
                editable={
                  draftReady &&
                  !saving &&
                  !operationPending &&
                  !recoveryBlocked &&
                  (!transaction || !deleted)
                }
                onChangeText={(value) => {
                  setAmount(value);
                  setError(undefined);
                }}
                placeholder={maskAmount ? '••••' : EMPTY_AMOUNT_PLACEHOLDER}
                placeholderTextColor={newEntry ? heroForeground : cardEntryId ? colorTokens.teal[100] : theme.colors.content.muted}
                secureTextEntry={Boolean(cardEntryId && privateAmounts)}
                selectTextOnFocus
                style={[
                  cardEntryId ? styles.cardAmountInput : styles.amountInput,
                  cardEntryId ? {
                    // Keep the unit next to short amounts. Let the native field scroll for long values.
                    maxWidth: maskAmount ? 120 * fontScale : Math.max(48, 16 + 27 * Math.max(1, amount.length) * fontScale)
                  } : null,
                  { color: heroForeground },
                  !cardEntryId && (amount === '' || amount === '0') && {
                    textAlign: 'center',
                    textAlignVertical: 'center'
                  },
                  !cardEntryId && Platform.OS !== 'ios' && {
                    width: maskAmount ? 120 * fontScale : Math.min(300, Math.max(40, amount.length * 27))
                  }
                ]}
                value={maskAmount ? '' : amount}
              />
              <Text
                style={[
                  cardEntryId ? styles.cardAmountCurrency : styles.currency,
                  { color: heroForeground }
                ]}
              >
                {cardEntryId ? cardCurrencyUnit(selectedCurrencyCode, locale) : selectedCurrencyCode}
              </Text>
            </Pressable>
          </View>
        </View>
        {type === 'transfer' ? null : (
          <TransactionPickerCard
            direction={direction}
            icon={categoryIconName(selectedCategory?.iconKey ?? null)}
            categoryVisualKey={selectedCategory?.iconKey ?? null}
            label={translate('coreFinance.transaction.category')}
            title={categoryLabel}
            disabled={
              !draftReady || refundLocked || Boolean(transaction && deleted)
            }
            onPress={() => void openPicker('category')}
          />
        )}
        {!purchaseCardId ? (
          <TransactionPickerCard
            direction={direction}
            icon="accounts"
            label={sourceLabel}
            title={selectedAccount?.name ?? (repaymentCardId ? translate('coreFinance.home.accountScope.title') : sourceLabel)}
            opensSheet={Boolean(repaymentCardId)}
            subtitle={selectedAccount?.currencyCode}
            disabled={
              !draftReady || refundLocked || Boolean(transaction && deleted) || cardUnavailable
            }
            onPress={() => void openPicker('account')}
          />
        ) : null}
        {type === 'transfer' && !repaymentCardId ? (
          <TransactionPickerCard
            direction={direction}
            icon="transactions"
            label={translate('coreFinance.form.destination')}
            title={
              selectedDestination?.name ??
              translate('coreFinance.home.accountScope.title')
            }
            subtitle={selectedDestination?.currencyCode}
            disabled={!draftReady || Boolean(transaction && deleted)}
            onPress={() => void openPicker('destination')}
          />
        ) : null}
        {dateField}
        {repaymentCardId ? null : titleField}
        {transaction && !cardEntryId ? noteField : (
          <View style={[styles.paymentDetails, {
            backgroundColor: theme.colors.surfaces.card,
            borderColor: theme.colors.borders.default
          }]}>
            <CardActionRow
              icon="edit"
              label={translate(repaymentCardId ? 'coreFinance.cardRepayment.optionalDetails' : 'coreFinance.form.extraDetails')}
              expanded={paymentDetailsOpen}
              onPress={() => setPaymentDetailsOpen((open) => !open)}
            />
            {paymentDetailsOpen ? (
              <View style={styles.paymentDetailFields}>{repaymentCardId ? titleField : null}{noteField}</View>
            ) : null}
          </View>
        )}
        {refundDraft && lockedOriginal ? (
          <>
            <Text
              style={[
                styles.sectionTitle,
                { color: theme.colors.content.primary }
              ]}
            >
              {translate('coreFinance.transaction.information')}
            </Text>
            <GroupedList
              label={translate('coreFinance.transaction.information')}
            >
              <NavigationRow
                label={translate('coreFinance.transaction.original')}
                value={lockedOriginal.title}
                disabled={!draftReady}
                onPress={() =>
                  router.push(`/transactions/${lockedOriginal.id}`)
                }
              />
              <NavigationRow
                label={translate('coreFinance.form.amount')}
                value={privateAmounts
                  ? translate('designSystem.privacy.hidden')
                  : formatMinorAmount(
                      lockedOriginal.amountMinor,
                      lockedOriginal.currencyCode,
                      locale
                    )}
              />
            </GroupedList>
          </>
        ) : null}
        {transaction ? (
          <>
            <Text
              style={[
                styles.sectionTitle,
                { color: theme.colors.content.primary }
              ]}
            >
              {translate('coreFinance.transaction.information')}
            </Text>
            <GroupedList
              label={translate('coreFinance.transaction.information')}
            >
              <NavigationRow
                label={translate('coreFinance.transaction.source')}
                value={translate(
                  `coreFinance.source.${transaction.source}` as never
                )}
              />
              <NavigationRow
                label={translate('coreFinance.transaction.recordStatus')}
                value={translate(
                  `coreFinance.status.${transaction.status}` as never
                )}
              />
              <NavigationRow
                label={translate('coreFinance.transaction.reviewStatus')}
                value={translate(
                  `coreFinance.transaction.review.${transaction.reviewStatus}` as never
                )}
              />
              <NavigationRow
                label={translate('coreFinance.transaction.status')}
                value={translate(
                  `coreFinance.sync.${transaction.syncStatus}` as never
                )}
              />
              {transaction.originalTransactionId ? (
                <NavigationRow
                  label={translate('coreFinance.transaction.original')}
                  value={transaction.originalTransactionId}
                  onPress={() =>
                    router.push(
                      `/transactions/${transaction.originalTransactionId}`
                    )
                  }
                />
              ) : null}
              {transaction.obligationId ? (
                <NavigationRow
                  label={translate('coreFinance.transaction.obligation')}
                  value={transaction.obligationId}
                  onPress={() =>
                    router.push(`/obligations/${transaction.obligationId}`)
                  }
                />
              ) : null}
            </GroupedList>
            <TransactionActions
              transaction={transaction}
              onDeletedChange={setDeleted}
              variant="delete-only"
            />
          </>
        ) : null}
      </KeyboardAwareScrollView>
        <View testID="transaction-save-footer" style={[styles.repaymentFooter, {
          borderColor: theme.colors.borders.default,
          backgroundColor: theme.colors.surfaces.card
        }]}>
          <ActionButton
            label={headerSaveLabel}
            style={styles.repaymentReviewButton}
            disabled={saveDisabled}
            loading={saving}
            onPress={() => {
              Keyboard.dismiss();
              void save();
            }}
          />
        </View>
      {transaction || repaymentCardId ? pickerSheets : null}
      {repaymentReview && repaymentCard && selectedAccount && repaymentAmount ? (
        <AppSheet
          title={translate('coreFinance.cardRepayment.review')}
          titleStyle={styles.repaymentSheetTitle}
          visible
          onDismiss={() => setRepaymentReview(null)}
        >
          <ScrollView
            testID="card-repayment-review"
            contentContainerStyle={styles.repaymentReview}
          >
            <View style={styles.repaymentTotal}>
              <StyledText variant="caption" style={styles.onTealMuted}>{translate('coreFinance.form.amount')}</StyledText>
              {hideBalances && !revealed ? (
                <StyledText variant="amount" style={styles.onTeal}>
                  {translate('designSystem.privacy.hidden')}
                </StyledText>
              ) : (
                <CardAmount amount={repaymentAmount} currencyCode={selectedCurrencyCode} hidden={false} headline inverse />
              )}
            </View>
            <GroupedList label={translate('coreFinance.cardRepayment.review')}>
              <NavigationRow
                label={translate('coreFinance.cardRepayment.source')}
                value={selectedAccount.name}
              />
              <NavigationRow
                label={translate('coreFinance.form.destination')}
                value={repaymentCard.name}
              />
              <NavigationRow
                label={translate('planning.obligation.paymentDate')}
                value={formatDate(occurredAt, locale, repaymentTimeZone)}
              />
            </GroupedList>
            <ActionButton
              size="large"
              label={translate('planning.obligation.confirmPayment')}
              onPress={() => {
                setRepaymentReview(null);
                void save(repaymentReview);
              }}
            />
          </ScrollView>
        </AppSheet>
      ) : null}
    </View>
  );
}

function TransactionPickerCard({
  direction,
  icon,
  categoryVisualKey,
  label,
  title,
  subtitle,
  disabled = false,
  opensSheet = false,
  onPress
}: {
  direction: 'ltr' | 'rtl';
  icon: DesignIconName;
  categoryVisualKey?: string | null;
  opensSheet?: boolean;
  label: string;
  title: string;
  subtitle?: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={styles.fieldStack}>
      <Text
        style={[
          styles.fieldLabel,
          {
            color: theme.colors.content.primary,
            textAlign: direction === 'rtl' ? 'right' : 'left'
          },
          iosTextLayoutStyle(direction),
          (opensSheet || Platform.OS === 'android') && leadingTextStyle(direction)
        ]}
      >
        {label}
      </Text>
      <Pressable
        accessibilityLabel={`${label}, ${title}`}
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [
          styles.pickerCard,
          {
            backgroundColor: pressed
              ? theme.colors.interactions.quietPressed
              : theme.colors.surfaces.card,
            borderColor: theme.colors.borders.default,
            direction: 'ltr',
            flexDirection: direction === 'rtl' ? 'row-reverse' : 'row',
            opacity: disabled ? 0.56 : 1
          }
        ]}
      >
        {categoryVisualKey !== undefined ? (
          <CategoryIcon
            label={title}
            icon={icon}
            size="sm"
            visualKey={categoryVisualKey}
          />
        ) : (
          <View
            style={[
              styles.pickerIcon,
              { backgroundColor: theme.colors.surfaces.brandSubtle }
            ]}
          >
            <DesignIcon
              name={icon}
              label={label}
              color={theme.colors.content.link}
              decorative
            />
          </View>
        )}
        <View style={styles.pickerText}>
          <Text
            numberOfLines={2}
            style={[
              styles.pickerTitle,
              {
                color: theme.colors.content.primary,
                textAlign: direction === 'rtl' ? 'right' : 'left'
              }
            ]}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text
              style={[
                styles.pickerSubtitle,
                {
                  color: theme.colors.content.secondary,
                  textAlign: direction === 'rtl' ? 'right' : 'left'
                }
              ]}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>
        <DesignIcon
          name={opensSheet ? 'chevronDown' : 'chevronEnd'}
          label={label}
          color={theme.colors.content.muted}
          direction={direction}
          decorative
        />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  repaymentSheetTitle: { textAlign: 'center' },
  repaymentHero: {
    backgroundColor: colorTokens.teal[900],
    borderRadius: radius.card,
    padding: spacing.lg,
    gap: spacing.sm
  },
  repaymentIdentity: {
    direction: 'ltr',
    alignItems: 'center',
    gap: spacing.md,
    paddingBottom: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colorTokens.teal[600]
  },
  repaymentCardCopy: { flex: 1 },
  onTeal: { color: colorTokens.surface.white },
  onTealMuted: { color: colorTokens.teal[100] },
  repaymentTotal: {
    backgroundColor: colorTokens.teal[900],
    alignItems: 'center',
    gap: spacing.xs,
    borderRadius: radius.card,
    padding: spacing.lg
  },
  paymentDetails: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    paddingHorizontal: spacing.sm
  },
  paymentDetailFields: {
    gap: spacing.md,
    paddingHorizontal: spacing.sm,
    paddingTop: spacing.sm,
    paddingBottom: spacing.lg
  },
  repaymentReviewButton: { minHeight: 56 },
  repaymentFooter: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md
  },
  repaymentReview: { gap: spacing.md, paddingBottom: spacing.xs },
  editRoot: { flex: 1 },
  editHeader: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    writingDirection: 'ltr',
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 64,
    paddingHorizontal: spacing.md
  },
  newEntryHeader: { minHeight: 52 },
  headerAction: {
    alignItems: 'center',
    height: minTouchTarget,
    justifyContent: 'center',
    width: minTouchTarget
  },
  editTitle: {
    ...typography.title,
    fontSize: 22,
    lineHeight: 32,
    flex: 1,
    textAlign: 'center'
  },
  editStack: {
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxl
  },
  cardEntryStack: { gap: spacing.md },
  editHero: {
    gap: spacing.sm
  },
  typeSelector: {
    flexWrap: 'nowrap',
    gap: spacing.sm,
    writingDirection: 'ltr'
  },
  typeOption: {
    alignItems: 'center',
    borderRadius: radius.control,
    flex: 1,
    justifyContent: 'center',
    minHeight: minTouchTarget,
    minWidth: 0,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm
  },
  typeOptionText: {
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 20,
    textAlign: 'center'
  },
  amountBlock: {
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: 64,
    justifyContent: 'center'
  },
  cardAmountEditor: {
    ...layoutDirectionStyle('ltr'),
    flexDirection: 'row',
    justifyContent: 'center',
    borderBottomWidth: 1,
    marginHorizontal: spacing.sm,
    alignItems: 'center',
    alignSelf: 'stretch'
  },
  cardAmountInput: {
    flexShrink: 1,
    // Let native text measurement fit the glyphs at larger text sizes.
    fontSize: 40,
    fontWeight: typography.headline.fontWeight,
    fontVariant: ['tabular-nums'],
    minHeight: 64,
    outlineWidth: 0,
    paddingHorizontal: spacing.sm,
    paddingVertical: 0,
    textAlign: 'center',
    textAlignVertical: 'center',
    width: '100%',
    writingDirection: 'ltr'
  },
  cardAmountCurrency: {
    ...typography.subtitle,
    textAlign: 'center'
  },
  newAmountEditor: {
    direction: 'ltr',
    flexDirection: 'row-reverse',
    minHeight: 56,
    paddingHorizontal: spacing.sm
  },
  amountPrompt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginHorizontal: spacing.sm,
    maxWidth: '46%'
  },
  amountEditor: {
    borderWidth: 0,
    minHeight: 50,
    minWidth: '52%',
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    alignSelf: 'center',
    flexDirection: 'row',
    gap: spacing.xs,
    maxWidth: '100%',
    justifyContent: 'center'
  },
  amountInput: {
    ...typography.headline,
    fontSize: 30,
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
    lineHeight: 44,
    maxWidth: 300,
    minWidth: 48,
    minHeight: 48,
    outlineWidth: 0,
    padding: 0,
    textAlign: 'right',
    writingDirection: 'ltr'
  },
  currency: {
    ...typography.title,
    lineHeight: 44,
    fontVariant: ['tabular-nums'],
    writingDirection: 'ltr'
  },
  fieldStack: { gap: spacing.sm },
  fieldLabel: { fontSize: 14, fontWeight: '600', lineHeight: 20 },
  pickerCard: {
    ...elevation.card,
    alignItems: 'center',
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    writingDirection: 'ltr',
    gap: spacing.sm,
    minHeight: 60,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm
  },
  pickerIcon: {
    alignItems: 'center',
    borderRadius: radius.pill,
    height: 40,
    justifyContent: 'center',
    width: 40
  },
  pickerText: { flex: 1, gap: spacing.xs },
  pickerTitle: { fontSize: 16, fontWeight: '600', lineHeight: 22 },
  pickerSubtitle: { fontSize: 13, lineHeight: 18 },
  noteInput: {
    minHeight: 64,
    paddingTop: spacing.md,
    textAlignVertical: 'top'
  },
  sectionTitle: { ...typography.subtitle }
});
