import Foundation

struct BankSmsTarget: Codable, Equatable {
  let id: String
  let name: String
  let kind: String
  let currency: String?
  let automaticRouting: Bool?
  let lastFour: String?
  let institution: String?
  let type: String?
  let accountEnding: String?
  let issuer: String?
  let cashAccountId: String?
  let minorUnitScale: Int?
  let nameAr: String?
  let nameEn: String?
}

struct BankSmsPreferences: Codable, Equatable {
  var purchaseAccounts: [String: String]? = nil
  var defaultAccountId: String? = nil
  var withdrawalId: String? = nil
  let expenseId: String?
  let incomeId: String?
  let feeId: String?
  let salaryId: String?
  let merchants: [String: String]
}

struct BankSmsEnrollment: Codable, Equatable {
  let owner: String
  var session: String
  let publishableKey: String
  let generation: Int
  var epoch: UUID
  let accounts: [BankSmsTarget]
  let categories: [BankSmsTarget]
  let preferences: BankSmsPreferences?
  let title: String
  let savedNotificationBody: String?
  var notificationLocale: String?
  var showsDetails: Bool?
  // Published classification rules as compact JSON. Missing means bundled rules only.
  var rules: String? = nil
}

struct BankSmsAccountAdmission: Codable, Equatable {
  let id: String
  let type: String?
  let lastFour: String?
  let institution: String?
  let accountEnding: String?
  let issuer: String?
  let cashAccountId: String?

  init(_ target: BankSmsTarget) {
    id = target.id
    type = target.type
    lastFour = target.lastFour
    institution = target.institution
    accountEnding = target.accountEnding
    issuer = target.issuer
    cashAccountId = target.cashAccountId
  }
}

struct BankSmsCommand: Codable {
  let kind: String
  let amountMinor: Int64
  let currency: String
  let accountId: String
  let categoryId: String?
  let destinationAccountId: String?
  var original: BankSmsOriginal?
  var originalReferenceDigest: String? = nil
  var originalVersionReady: Bool? = nil
  var automatic: Bool? = nil
  var accountAdmission: [BankSmsAccountAdmission]? = nil
  let title: String
  let occurredAt: String
  var source: String = "platform_assisted"
  // Local receipt metadata only. Never include free-form message text.
  var cardEnding: String? = nil
  var applePay: Bool? = nil
  var receivedAt: Date? = nil

  func checkedAccounts(in targets: [BankSmsTarget]) throws -> [BankSmsAccountAdmission] {
    let ids = [accountId, destinationAccountId].compactMap { $0 }
    let accounts = try ids.map { id -> BankSmsAccountAdmission in
      guard let target = targets.first(where: { $0.id == id }), target.currency == currency,
            automatic != true || target.automaticRouting == true || target.type == "cash"
      else { throw BankSmsFailure.rejected }
      return BankSmsAccountAdmission(target)
    }
    guard automatic == true else { return [] } // Older explicit-account Shortcuts omit this flag.
    if let accountAdmission, Set(accountAdmission.map(\.id)) != Set(ids) ||
        accountAdmission.count != accounts.count || !accounts.allSatisfy(accountAdmission.contains) {
      throw BankSmsFailure.rejected
    }
    return accounts
  }
}

struct BankSmsOriginal: Codable {
  let id: UUID
  let version: Int
  let amountMinor: Int64
  let currency: String
}

struct BankSmsPendingNotice: Codable {
  let transactionId: UUID
  let command: BankSmsCommand
}

// What a held payment needs to be saved later. Never the message, shop or card.
struct BankSmsHeldPayment: Codable, Equatable {
  let amountMinor: Int64
  let currency: String
  let occurredAt: String
  let phrase: String?
}

// A bank phrase the owner gave a meaning to: expense, withdrawal or ignore.
struct BankSmsLearnedWord: Codable, Equatable {
  static let meanings = ["expense", "withdrawal", "ignore"]
  let phrase: String
  let meaning: String
}

struct BankSmsDelivery: Codable {
  let key: UUID
  let textDigest: String
  let referenceDigest: String?
  var expires: Date
  let created: Date
  var pending: BankSmsCommand?
  // A missing field in pre-upgrade data means the request may have been sent.
  var writeAttempted: Bool? = false
  var reviewReason: String? = nil
  var receiptOnly: Bool? = nil
  var needsVerification: Bool? = nil
  var pendingNotice: BankSmsPendingNotice? = nil
  var stableReferenceDigest: String? = nil
  var bankReferenceDigest: String? = nil
  var original: BankSmsOriginal? = nil
  var held: BankSmsHeldPayment? = nil
  // The owner can confirm a held payment long after it arrived.
  var confirmed: Date? = nil

  var retryStarted: Date { confirmed ?? created }

  // The item keeps its key, so a second confirmation cannot post a second payment.
  mutating func confirm(_ command: BankSmsCommand, at now: Date, retention: TimeInterval) -> Bool {
    guard held != nil, reviewReason != nil, reviewReason != "verify", pending == nil else { return false }
    pending = command
    reviewReason = nil
    writeAttempted = false
    confirmed = now
    expires = max(expires, now.addingTimeInterval(retention))
    return true
  }

  @discardableResult mutating func settle(notice: BankSmsPendingNotice?, receipt: BankSmsOriginal?) -> Bool {
    // A negative lookup can race an uncommitted writer. Keep the original key until confirmation or expiry.
    guard pending != nil, receiptOnly != true || receipt != nil else { return false }
    pending = nil
    writeAttempted = nil
    receiptOnly = nil
    needsVerification = nil
    pendingNotice = notice
    if notice != nil { held = nil }
    if bankReferenceDigest != nil { original = receipt }
    return true
  }
}

// Only confirmed receipt fields. Never persist an SMS or its sender for display.
struct BankSmsSummary: Codable {
  let kind: String
  let amountMinor: Int64
  let currency: String
  let accountId: String
  let categoryId: String?
  let destinationAccountId: String?

  let cardEnding: String?
  let applePay: Bool?
  let receivedAt: Date?

  init(_ command: BankSmsCommand) {
    cardEnding = command.cardEnding
    applePay = command.applePay
    receivedAt = command.receivedAt
    kind = command.kind
    amountMinor = command.amountMinor
    currency = command.currency
    accountId = command.accountId
    categoryId = command.categoryId
    destinationAccountId = command.destinationAccountId
  }
}

// A short check that messages arrive. It ends after one message or ten minutes.
struct BankSmsTest: Codable, Equatable {
  static let duration: TimeInterval = 600
  var until: Date? = nil
  var received: Date? = nil
  var digest: String? = nil
  var outcome: String? = nil
}

struct BankSmsState: Codable {
  var enrollment: BankSmsEnrollment?
  var owner: String?
  var generation: Int?
  var deliveries: [BankSmsDelivery] = []
  var outcome: String?
  var lastSaved: Date?
  var lastTransactionId: UUID?
  var lastSummary: BankSmsSummary?
  var learned: [BankSmsLearnedWord]? = nil
  var test: BankSmsTest? = nil

  func isTesting(at now: Date) -> Bool {
    guard let until = test?.until else { return false }
    // A clock moved back must not extend the test.
    return now < until && until.timeIntervalSince(now) <= BankSmsTest.duration
  }

  // The first message ends the test.
  mutating func takeTest(_ digest: String, at now: Date) -> Bool {
    guard isTesting(at: now) else { return false }
    test = BankSmsTest(received: now, digest: digest)
    return true
  }

  // Two automations can pass the same text. Its second copy is part of the test too.
  func wasTested(_ digest: String, at now: Date) -> Bool {
    guard let test, test.digest == digest, let received = test.received else { return false }
    return (0..<90).contains(now.timeIntervalSince(received))
  }

  // The latest answer for a phrase wins. The list stays small enough to scan for every message.
  mutating func learn(_ phrase: String, as meaning: String) {
    guard BankSmsLearnedWord.meanings.contains(meaning), !phrase.isEmpty, phrase.count <= 48 else { return }
    let others = (learned ?? []).filter { $0.phrase != phrase }
    learned = Array((others + [BankSmsLearnedWord(phrase: phrase, meaning: meaning)]).suffix(100))
  }

  // A reference identifies a bank event. Text alone only identifies a burst
  // of deliveries from overlapping automations, not an entire day's purchases.
  func isRepeatedText(_ digest: String, at now: Date) -> Bool {
    deliveries.contains {
      $0.textDigest == digest && now.timeIntervalSince($0.created) >= 0 &&
        now.timeIntervalSince($0.created) < 90
    }
  }

  // Returns the new item only when the owner has not been told about this text.
  @discardableResult mutating func review(_ digest: String, reason: String, held: BankSmsHeldPayment? = nil, at now: Date) -> UUID? {
    guard !isRepeatedText(digest, at: now) else { return nil }
    guard deliveries.count < 4096 else { outcome = "capacity"; return nil }
    let known = deliveries.contains { $0.textDigest == digest && $0.reviewReason != nil }
    let key = UUID()
    deliveries.append(BankSmsDelivery(key: key, textDigest: digest, referenceDigest: nil,
      expires: now.addingTimeInterval(30 * 86400), created: now, pending: nil, reviewReason: reason, held: held))
    outcome = "skipped"
    return known ? nil : key
  }

  mutating func expirePending(before cutoff: Date) -> Bool {
    var changed = false
    for index in deliveries.indices where deliveries[index].retryStarted <= cutoff {
      if deliveries[index].pending != nil {
        deliveries[index].reviewReason = deliveries[index].writeAttempted == false ? "expired" : "verify"
        // A request that may have reached the server must not be offered again.
        if deliveries[index].reviewReason == "verify" { deliveries[index].held = nil }
        deliveries[index].pending = nil
        outcome = "expired"
        changed = true
      }
      if deliveries[index].pendingNotice != nil {
        deliveries[index].pendingNotice = nil
        changed = true
      }
    }
    return changed
  }

  mutating func moveToBack(_ key: UUID) {
    guard let index = deliveries.firstIndex(where: { $0.key == key }), index != deliveries.count - 1 else { return }
    let delivery = deliveries.remove(at: index)
    deliveries.append(delivery)
  }
}

// A wake may span multiple batches. Attempt each key once, including failures.
struct BankSmsDrain {
  typealias Batch = (commands: [UUID], notices: [UUID])
  private var commandsAttempted = Set<UUID>()
  private var noticesAttempted = Set<UUID>()

  @MainActor static func run(state: @MainActor () throws -> BankSmsState,
                             process: @MainActor (Batch) async throws -> Void) async throws {
    var wake = Self()
    while !Task.isCancelled {
      let batch = wake.batch(in: try state())
      guard !batch.commands.isEmpty || !batch.notices.isEmpty else { return }
      wake.commandsAttempted.formUnion(batch.commands)
      wake.noticesAttempted.formUnion(batch.notices)
      try await process(batch)
      await Task.yield()
    }
  }

  private func batch(in state: BankSmsState) -> Batch {
    let pendingSources = Set(state.deliveries.compactMap { $0.pending == nil ? nil : $0.bankReferenceDigest })
    let commands = state.deliveries.lazy.filter { row in
      guard let command = row.pending, row.needsVerification != true, !commandsAttempted.contains(row.key) else { return false }
      // Reconsider a dependent command after its source settles in this wake.
      if command.original == nil, let reference = command.originalReferenceDigest, pendingSources.contains(reference) {
        return false
      }
      return true
    }.prefix(16).map(\.key)
    let notices = state.deliveries.lazy.filter {
      $0.pendingNotice != nil && !noticesAttempted.contains($0.key)
    }.prefix(4).map(\.key)
    return (Array(commands), Array(notices))
  }
}

struct BankSmsStore {
  private func file() throws -> URL {
    let folder = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                             appropriateFor: nil, create: true)
      .appendingPathComponent("MasarifiBankSMS", isDirectory: true)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true,
                                            attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
    var protected = folder
    var options = URLResourceValues()
    options.isExcludedFromBackup = true
    try protected.setResourceValues(options)
    return folder.appendingPathComponent("state.json")
  }

  func load() throws -> BankSmsState {
    do { return try JSONDecoder().decode(BankSmsState.self, from: Data(contentsOf: file())) }
    catch let error as NSError where error.domain == NSCocoaErrorDomain && error.code == NSFileReadNoSuchFileError {
      return BankSmsState()
    }
  }

  func write(_ state: BankSmsState) throws {
    try JSONEncoder().encode(state).write(to: file(), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
  }
}

extension BankSmsDelivery {
  func matchesReference(_ reference: String?, stable: String?, bank: String?, currency: String) -> Bool {
    if let stable, let stableReferenceDigest { return stable == stableReferenceDigest }
    if let reference, reference == referenceDigest { return true }
    // Earlier purchases stored the account-scoped, case-folded reference for refunds.
    guard let bank, bank == bankReferenceDigest else { return false }
    return (pending?.currency ?? original?.currency) == currency
  }
}
