import {
  createDemoStatementExample,
  withDemoStatement
} from './demo-card-statement';
import { Platform } from 'react-native';
import { isDemoModeEnabled, isFixtureModeEnabled } from '@/config/demo-mode';
import {
  createDefaultAccount,
  createDefaultCategories,
  createDemoAccounts,
  createDemoTransactions,
  legacyFixtureAccounts,
  legacyFixtureTransactions
} from '@/domain/core-finance-seeds';
import type { Locale } from '@/domain/foundation';
import type { CategoryLifecycleService } from '@/services/contracts/core-finance-service';
import { CoreFinanceRepository } from '@/storage/core-finance-repository';
import {
  createLocalCoreFinanceService as createMockCoreFinanceService,
  createLiveCoreFinanceService
} from '../core-finance-runtime';
export {
  createLocalCoreFinanceService as createMockCoreFinanceService,
  createLiveCoreFinanceService
} from '../core-finance-runtime';
export function createSeededCoreFinanceService() {
  return createMockCoreFinanceService(
    new CoreFinanceRepository({
      accounts: legacyFixtureAccounts,
      categories: createDefaultCategories(),
      transactions: legacyFixtureTransactions
    }),
    { persistent: Platform.OS !== 'web' && process.env.NODE_ENV !== 'test' }
  );
}

let demoCoreFinanceRepository: CoreFinanceRepository | null = null;

export function createProductionCoreFinanceService(locale: Locale = 'ar') {
  const demo = isDemoModeEnabled();
  if (!isFixtureModeEnabled(process.env.NODE_ENV, demo))
    return createLiveCoreFinanceService();
  const repository = demo
    ? createDemoCoreFinanceRepository(locale)
    : new CoreFinanceRepository({
        accounts: [createDefaultAccount()],
        categories: createDefaultCategories(),
        cleanupLegacyFixtures: true
      });
  if (demo) demoCoreFinanceRepository = repository;
  const fixture = createMockCoreFinanceService(repository, {
    persistent: Platform.OS !== 'web' && process.env.NODE_ENV !== 'test',
    registerForReset: true
  });
  return demo ? withDemoStatement(fixture, repository) : fixture;
}

export function createDemoCoreFinanceService(locale: Locale = 'ar') {
  const repository = createDemoCoreFinanceRepository(locale);
  const service = createMockCoreFinanceService(repository, {
    persistent: Platform.OS !== 'web' && process.env.NODE_ENV !== 'test'
  });
  return withDemoStatement(service, repository);
}

function demoSeed(locale: Locale) {
  const now = Date.now();
  const accounts = createDemoAccounts(now, locale);
  const transactions = createDemoTransactions(now, locale);
  const example = createDemoStatementExample(
    now,
    locale,
    accounts.find((item) => item.id === 'demo-account-card')!,
    transactions.find((item) => item.id === 'demo-transaction-5')!
  );
  return {
    accounts: [...accounts, example.account],
    categories: createDefaultCategories(),
    transactions: [...transactions, ...example.transactions],
    demoAccountAddition: {
      previousId: 'demo-account-card',
      id: example.account.id
    },
    replaceEmptyDefaultLedger: true
  };
}

function createDemoCoreFinanceRepository(locale: Locale) {
  return new CoreFinanceRepository(demoSeed(locale));
}

export const coreFinanceService = createProductionCoreFinanceService();
export const categoryLifecycleService: CategoryLifecycleService = {
  getCategoryUsage: (id) => coreFinanceService.getCategoryUsage(id),
  async setCategoryStatus(id, status, preview) {
    const result = await coreFinanceService.setCategoryStatus(
      id,
      status,
      preview
    );
    return { affectedScopes: result.affectedScopes };
  },
  async mergeCategory(sourceId, targetId, preview) {
    const result = await coreFinanceService.mergeCategory(
      sourceId,
      targetId,
      preview
    );
    return { affectedScopes: result.affectedScopes };
  }
};

export function relocalizeDemoCoreFinanceRepository(locale: Locale): void {
  demoCoreFinanceRepository?.relocalizeDemoFixtures(demoSeed(locale));
}
