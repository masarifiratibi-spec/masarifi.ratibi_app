import ClerkKit
import CryptoKit
import Foundation
import JavaScriptCore
import Network
import UserNotifications
import UIKit

private struct ExpoClerkHeaders: ClerkRequestMiddleware {
  func prepare(_ request: inout URLRequest) async throws {
    request.addValue("expo", forHTTPHeaderField: "x-clerk-host-sdk")
    if let version = Bundle.main.object(forInfoDictionaryKey: "ClerkExpoVersion") as? String {
      request.addValue(version, forHTTPHeaderField: "x-clerk-host-sdk-version")
    }
  }
}

private struct BankSmsReview: Error {
  let reason: String
  let identity: String
  let amountMinor: Int64?
  let currency: String?
  let held: BankSmsHeldPayment?
}

private struct ParsedBankSms: Decodable {
  let cardEnding: String?
  let applePay: Bool?
  let accountId: String
  let categoryId: String?
  let destinationAccountId: String?
  let bankReference: String?
  let originalReference: String?
  let kind: String
  let amountMinor: Int64
  let currency: String
  let occurredAt: String
  let textIdentity: String
  let referenceIdentity: String?
  let stableReferenceIdentity: String?

  @MainActor private static var bundledSource: String?

  @MainActor private static func source() throws -> String {
    if let bundledSource { return bundledSource }
    guard let url = Bundle.main.url(forResource: "MasarifiBankSmsParser", withExtension: "js")
    else { throw BankSmsFailure.unavailable }
    let script = try String(contentsOf: url, encoding: .utf8)
    bundledSource = script
    return script
  }

  // Reuse only the classifier during a short burst in the same enrollment.
  // The enrollment epoch changes on session, owner or financial generation changes.
  @MainActor private static var cached: (epoch: UUID, classifier: JSValue)?
  @MainActor private static var expiry: Task<Void, Never>?

  @MainActor static func resetParser() {
    expiry?.cancel()
    expiry = nil
    cached = nil
  }

  @MainActor private static func classifier(for epoch: UUID) throws -> JSValue {
    if let cached, cached.epoch == epoch { return cached.classifier }
    resetParser()
    guard let context = JSContext() else { throw BankSmsFailure.unavailable }
    context.exceptionHandler = { _, _ in } // Never log an exception containing message text.
    context.evaluateScript(try source())
    guard let function = context.objectForKeyedSubscript("masarifiClassifyBankSms"),
          function.isObject else { throw BankSmsFailure.unavailable }
    cached = (epoch, function)
    expiry = Task { @MainActor in
      do { try await Task.sleep(nanoseconds: 30_000_000_000) } catch { return }
      guard !Task.isCancelled, cached?.epoch == epoch else { return }
      cached = nil
      expiry = nil
    }
    return function
  }

  @MainActor static func parse(_ text: String, at date: Date, routing: [String: Any], epoch: UUID) throws -> Self? {
    guard !text.isEmpty, text.utf16.count <= 2000 else { return nil }
    let function = try classifier(for: epoch)
    guard let value = function.call(withArguments: [
      text, date.timeIntervalSince1970 * 1000, TimeZone.current.identifier, routing
    ]), !value.isUndefined else {
      resetParser()
      throw BankSmsFailure.unavailable
    }
    if value.isNull { return nil }
    guard let object = value.toDictionary() else { throw BankSmsFailure.unavailable }
    if let reason = object["reviewReason"] as? String, let identity = object["textIdentity"] as? String {
      let amountMinor = (object["amountMinor"] as? NSNumber)?.int64Value
      let currency = object["currency"] as? String
      var held: BankSmsHeldPayment?
      if let amountMinor, let currency, let occurredAt = object["occurredAt"] as? String {
        held = BankSmsHeldPayment(amountMinor: amountMinor, currency: currency, occurredAt: occurredAt,
                                  phrase: object["phrase"] as? String)
      }
      throw BankSmsReview(reason: reason, identity: identity, amountMinor: amountMinor, currency: currency, held: held)
    }
    return try decode(object)
  }

  // Account and category choices follow the current settings, as for a new message.
  @MainActor static func settle(_ held: BankSmsHeldPayment, as meaning: String, routing: [String: Any], epoch: UUID) throws -> Self? {
    let payment: [String: Any] = ["amountMinor": held.amountMinor, "currency": held.currency, "occurredAt": held.occurredAt]
    guard let function = try classifier(for: epoch).context.objectForKeyedSubscript("masarifiSettleBankSms"),
          let value = function.call(withArguments: [payment, meaning, routing]), !value.isUndefined else {
      resetParser()
      throw BankSmsFailure.unavailable
    }
    guard let object = value.toDictionary() else { return nil }
    return try decode(object)
  }

  // A description for the owner. The result is never posted.
  @MainActor static func explain(_ text: String, at date: Date, routing: [String: Any], epoch: UUID) throws -> [String: Any] {
    guard let function = try classifier(for: epoch).context.objectForKeyedSubscript("masarifiExplainBankSms"),
          let value = function.call(withArguments: [
            text, date.timeIntervalSince1970 * 1000, TimeZone.current.identifier, routing
          ]), let object = value.toDictionary() as? [String: Any], object["outcome"] is String else {
      resetParser()
      throw BankSmsFailure.unavailable
    }
    return object
  }

  private static func decode(_ object: [AnyHashable: Any]) throws -> Self {
    let data = try JSONSerialization.data(withJSONObject: object)
    return try JSONDecoder().decode(Self.self, from: data)
  }
}

public struct BankSmsChoice: Sendable {
  public let id: String
  public let name: String
}

@MainActor public final class BankSmsService {
  public static let shared = BankSmsService()
  private let store = BankSmsStore()
  private let ledger = BankSmsLedger()
  private let replayWindow: TimeInterval = 24 * 60 * 60
  private var drainTask: (epoch: UUID, task: Task<Void, Never>)?
  private var wakeRequested = false
  private var reconnectMonitor: NWPathMonitor?
  private var pathWasUnavailable = false
  var verificationChanged: (() -> Void)?
  var receiptSaved: (() -> Void)?
  var outcomeChanged: (() -> Void)?
  private(set) var revision = 0
  private var revokedOwners = Set<String>()
  private var clerk: Clerk?
  // Kept in memory only. The state file records that a test message arrived, not what it said.
  private var testDetail: (epoch: UUID, result: [String: Any])?
  private var foregroundDetails: [String: (epoch: UUID, expires: Date, notice: BankSmsSavedNotice)] = [:]

  func removeOldDetailedNotifications() async {
    let center = UNUserNotificationCenter.current()
    func wasDetailed(_ request: UNNotificationRequest) -> Bool {
      (request.identifier.hasPrefix("bank-sms-saved-") || request.identifier.hasPrefix("bank-sms-held-")) &&
        !request.content.title.isEmpty
    }
    let pending = await center.pendingNotificationRequests().filter(wasDetailed)
    center.removePendingNotificationRequests(withIdentifiers: pending.map(\.identifier))
    let delivered = await center.deliveredNotifications().map(\.request).filter(wasDetailed)
    center.removeDeliveredNotifications(withIdentifiers: delivered.map(\.identifier))
  }

  func takeForegroundNotice(owner: String, session: String, identifier: String) -> String? {
    guard UIApplication.shared.applicationState == .active,
          let enrollment = try? store.load().enrollment,
          enrollment.owner == owner, enrollment.session == session,
          clerk?.session?.id == session, clerk?.session?.user?.id == owner,
          !revokedOwners.contains(owner),
          let detail = foregroundDetails.removeValue(forKey: identifier),
          detail.epoch == enrollment.epoch, detail.expires > Date() else { return nil }
    return detail.notice.title + "\n" + detail.notice.body
  }

  public func choices(kind: String, identifiers: [String]? = nil) async -> [BankSmsChoice] {
    guard let enrollment = try? store.load().enrollment,
          !revokedOwners.contains(enrollment.owner) else { return [] }
    let choices = kind == "account" ? enrollment.accounts : enrollment.categories
    if let identifiers {
      // Shortcuts resolves configured IDs before perform(), including when offline.
      return choices.filter { identifiers.contains($0.id) }.map {
        BankSmsChoice(id: $0.id, name: $0.name)
      }
    }
    guard (try? await token(for: enrollment)) != nil else { return [] }
    return choices.map { BankSmsChoice(id: $0.id, name: $0.name) }
  }

  func configure(owner: String, session: String, publishableKey: String,
                 generation: Int, revision: Int, title: String, savedNotificationBody: String?, notificationLocale: String?,
                 accounts: [BankSmsTarget], categories: [BankSmsTarget], preferences: BankSmsPreferences?,
                 rules: String?, refreshOnly: Bool) async throws {
    guard self.revision == revision, !owner.isEmpty, !session.isEmpty, publishableKey.hasPrefix("pk_live_"), generation >= 0,
          !accounts.isEmpty, !categories.isEmpty,
          accounts.allSatisfy({ UUID(uuidString: $0.id) != nil && $0.currency != nil }),
          categories.allSatisfy({ UUID(uuidString: $0.id) != nil && ["income", "expense"].contains($0.kind) })
    else { throw BankSmsFailure.rejected }
    guard Bundle.main.url(forResource: "MasarifiBankSmsParser", withExtension: "js") != nil
    else { throw BankSmsFailure.unavailable }
    let existing = try store.load().enrollment
    if refreshOnly && (existing?.owner != owner || existing?.session != session ||
                       existing?.generation != generation) { throw BankSmsFailure.disabled }
    let matching = existing.flatMap { value in
      value.owner == owner && value.session == session && value.generation == generation ? value : nil
    }
    var enrollment = BankSmsEnrollment(owner: owner, session: session, publishableKey: publishableKey,
                                       generation: generation,
                                       epoch: matching?.epoch ?? UUID(),
                                       accounts: accounts,
                                       categories: categories, preferences: preferences, title: title, savedNotificationBody: savedNotificationBody,
                                       notificationLocale: notificationLocale, showsDetails: false)
    _ = try await refreshSession(enrollment)
    guard self.revision == revision else { throw BankSmsFailure.disabled }
    var state = try store.load()
    if state.owner != owner || (state.generation ?? state.enrollment?.generation).map({ $0 != generation }) == true {
      state = BankSmsState()
    }
    state.generation = generation
    // A same-owner session renewal keeps the original keys. A generation or
    // owner change already cleared this state above; explicit revocation is separate.
    if let old = state.enrollment, old.session != session {
      for index in state.deliveries.indices {
        state.deliveries[index].pendingNotice = nil
      }
    }
    if refreshOnly, let currentLocale = state.enrollment?.notificationLocale {
      enrollment.notificationLocale = currentLocale
    }
    if state.enrollment?.epoch == enrollment.epoch {
      // Privacy may have changed while the session refresh was suspended.
      enrollment.showsDetails = state.enrollment?.showsDetails ?? false
    } else {
      state.lastSummary = nil
    }
    // A failed or oversized download keeps the last good rules.
    enrollment.rules = rules.flatMap { $0.utf8.count <= 32_768 ? $0 : nil } ?? state.enrollment?.rules
    state.owner = owner
    if state.enrollment?.epoch != enrollment.epoch { ParsedBankSms.resetParser() }
    state.enrollment = enrollment
    if !refreshOnly { state.outcome = "enabled" }
    try store.write(state)
    self.revision += 1
    revokedOwners.remove(owner)
  }

  func resumeSession(owner: String, session: String, generation: Int) async throws {
    guard let old = try store.load().enrollment, old.owner == owner,
          old.generation == generation, !revokedOwners.contains(owner) else { throw BankSmsFailure.disabled }
    guard old.session != session else { return }
    let expected = revision
    var renewed = old
    renewed.session = session
    renewed.epoch = UUID()
    renewed.showsDetails = false
    let token = try await refreshSession(renewed)
    guard try await ledger.generation(token: token) == generation, revision == expected,
          clerk?.session?.id == session, clerk?.session?.user?.id == owner else { throw BankSmsFailure.auth }
    var state = try admitted(old)
    state.enrollment = renewed
    for index in state.deliveries.indices { state.deliveries[index].pendingNotice = nil }
    state.lastSummary = nil
    try store.write(state)
    revision += 1
    ParsedBankSms.resetParser()
    await retry()
  }

  func status(owner: String, session: String, includeConfiguration: Bool = true) throws -> [String: Any] {
    let state = try store.load()
    guard state.owner == owner, let enrollment = state.enrollment, enrollment.session == session, !revokedOwners.contains(owner) else {
      return ["enabled": false, "pending": 0, "canResume": state.owner == owner &&
        state.enrollment?.owner == owner && !revokedOwners.contains(owner)]
    }
    let cutoff = Date().addingTimeInterval(-replayWindow)
    var pending = 0
    var needsVerification = false
    var outcome = state.outcome
    for delivery in state.deliveries where delivery.pending != nil {
      if delivery.retryStarted <= cutoff {
        outcome = "expired"
        continue
      }
      pending += 1
      if delivery.needsVerification == true { needsVerification = true }
    }
    var result: [String: Any] = ["enabled": true, "pending": pending]
    if needsVerification { result["verificationEpoch"] = enrollment.epoch.uuidString }
    if let outcome { result["outcome"] = outcome }
    if let date = state.lastSaved { result["lastSaved"] = date.timeIntervalSince1970 * 1000 }
    if let id = state.lastTransactionId { result["lastTransactionId"] = id.uuidString.lowercased() }
    guard includeConfiguration else { return result }
    result["localItems"] = state.deliveries.reversed().compactMap { item -> [String: Any]? in
      guard item.reviewReason != nil || item.pending != nil else { return nil }
      let reason = item.reviewReason ?? (item.needsVerification == true ? "verify" :
        (outcome == "session" ? "session" : "queued"))
      var row: [String: Any] = ["id": item.key.uuidString, "created": item.created.timeIntervalSince1970 * 1000,
                                "reason": reason, "pending": item.pending != nil]
      if item.reviewReason != nil, let held = item.held {
        row["amountMinor"] = held.amountMinor
        row["currency"] = held.currency
        row["phrase"] = held.phrase
      }
      return row
    }
    result["learned"] = (state.learned ?? []).map { ["phrase": $0.phrase, "meaning": $0.meaning] }
    if let test = state.test {
      if state.isTesting(at: Date()), let until = test.until {
        result["test"] = ["until": until.timeIntervalSince1970 * 1000]
      } else if let received = test.received, let outcome = test.outcome {
        var row: [String: Any] = ["received": received.timeIntervalSince1970 * 1000, "outcome": outcome]
        if let testDetail, testDetail.epoch == enrollment.epoch { row["detail"] = testDetail.result }
        result["test"] = row
      }
    }
    if outcome == "saved", let summary = state.lastSummary,
       let notice = formattedNotice(summary, enrollment) {
      result["savedTitle"] = notice.title
      result["savedBody"] = notice.body
    }
    result["accounts"] = try JSONSerialization.jsonObject(with: JSONEncoder().encode(enrollment.accounts))
    result["categories"] = try JSONSerialization.jsonObject(with: JSONEncoder().encode(enrollment.categories))
    if let preferences = enrollment.preferences {
      result["preferences"] = try JSONSerialization.jsonObject(with: JSONEncoder().encode(preferences))
    }
    return result
  }

  func updateNotificationLocale(owner: String, session: String, locale: String, showsDetails: Bool) async throws {
    guard ["ar", "en"].contains(locale), !revokedOwners.contains(owner) else { return }
    var state = try store.load()
    guard state.owner == owner, state.enrollment?.session == session,
          state.enrollment?.notificationLocale != locale || state.enrollment?.showsDetails != showsDetails else { return }
    state.enrollment?.notificationLocale = locale
    state.enrollment?.showsDetails = showsDetails
    try store.write(state)
    if !showsDetails { await removeOldDetailedNotifications() }
  }

  func disable(owner: String, erase: Bool) throws {
    revision += 1
    ParsedBankSms.resetParser()
    revokedOwners.insert(owner)
    var state = try store.load()
    guard state.owner == owner else { return }
    stopWatchingForReconnect()
    if erase { state = BankSmsState() }
    else {
      state.enrollment = nil
      discardPending(in: &state)
      state.outcome = nil
      state.lastSaved = nil
      state.lastTransactionId = nil
      state.lastSummary = nil
      state.learned = nil
      state.test = nil
    }
    testDetail = nil
    try store.write(state)
    Task { await removeOldDetailedNotifications() }
  }

  private func discardPending(in state: inout BankSmsState) {
    for index in state.deliveries.indices {
      state.deliveries[index].pending = nil
      state.deliveries[index].pendingNotice = nil
      state.deliveries[index].held = nil
    }
  }

  private func routing(for enrollment: BankSmsEnrollment, learned: [BankSmsLearnedWord]?) throws -> [String: Any] {
    var routing: [String: Any] = [
      "accounts": try JSONSerialization.jsonObject(with: JSONEncoder().encode(enrollment.accounts)),
      "categories": try JSONSerialization.jsonObject(with: JSONEncoder().encode(enrollment.categories)),
      "learned": (learned ?? []).map { ["phrase": $0.phrase, "meaning": $0.meaning] },
      "reviewEnabled": true
    ]
    if let preferences = enrollment.preferences {
      routing["preferences"] = try JSONSerialization.jsonObject(with: JSONEncoder().encode(preferences))
    }
    routing["rules"] = enrollment.rules
    return routing
  }

  public func receive(_ text: String, accountId: String?, categoryId: String?, incomeCategoryId: String?, accountEnding: String?) async {
    do {
      var state = try store.load()
      guard let enrollment = state.enrollment, !revokedOwners.contains(enrollment.owner) else { return }
      let now = Date()
      var routing = try routing(for: enrollment, learned: state.learned)
      routing["accountId"] = accountId
      routing["categoryId"] = categoryId
      routing["incomeCategoryId"] = incomeCategoryId
      routing["accountEnding"] = accountEnding
      let received = digest(text)
      if state.wasTested(received, at: now) { return }
      if state.takeTest(received, at: now) {
        // Store the end of the test before anything can fail or suspend.
        let detail = try? ParsedBankSms.explain(text, at: now, routing: routing, epoch: enrollment.epoch)
        state.test?.outcome = detail?["outcome"] as? String ?? "skipped"
        try store.write(state)
        testDetail = detail.map { (epoch: enrollment.epoch, result: $0) }
        outcomeChanged?()
        await notifyTest(detail ?? [:], enrollment: enrollment)
        return
      }
      _ = state.expirePending(before: now.addingTimeInterval(-replayWindow))
      state.deliveries.removeAll { $0.expires <= now && $0.reviewReason == nil && $0.pending == nil }
      let parsed: ParsedBankSms
      do {
        guard let candidate = try ParsedBankSms.parse(text, at: now, routing: routing, epoch: enrollment.epoch)
        else { return }
        parsed = candidate
      } catch let review as BankSmsReview {
        let held = state.review(digest(review.identity), reason: review.reason, held: review.held, at: now)
        try store.write(state)
        outcomeChanged?()
        if let held { await notifyHeld(held, amountMinor: review.amountMinor, currency: review.currency, enrollment: enrollment) }
        return
      }
      guard let account = enrollment.accounts.first(where: {
        $0.id == parsed.accountId && $0.currency == parsed.currency
      }) else { return }
      let originalReferenceDigest = parsed.originalReference.map { bankReference($0, account: account.id) }
      if let originalReferenceDigest {
        let originals = state.deliveries.filter {
          $0.bankReferenceDigest == originalReferenceDigest && ($0.original != nil || $0.pending != nil)
        }
        guard originals.count == 1 else {
          let held = state.review(digest(parsed.textIdentity), reason: "original", at: now)
          try store.write(state)
          outcomeChanged?()
          if let held { await notifyHeld(held, amountMinor: parsed.amountMinor, currency: parsed.currency, enrollment: enrollment) }
          return
        }
      }
      let textDigest = digest(parsed.textIdentity)
      let referenceDigest = parsed.referenceIdentity.map { digest("\(account.id):\($0)") }
      let stableReferenceDigest = parsed.stableReferenceIdentity.map(digest)
      let expenseReference = parsed.bankReference.map { bankReference($0, account: account.id) }
      if state.isRepeatedText(textDigest, at: now) || state.deliveries.contains(where: { delivery in
        delivery.matchesReference(referenceDigest, stable: stableReferenceDigest, bank: expenseReference, currency: parsed.currency)
      }) {
        state.outcome = "duplicate"
        try store.write(state)
        outcomeChanged?()
        await retry()
        return
      }
      guard state.deliveries.count < 4096 else {
        state.outcome = "capacity"
        try store.write(state)
        outcomeChanged?()
        return
      }
      var command = BankSmsCommand(kind: parsed.kind, amountMinor: parsed.amountMinor, currency: parsed.currency,
                                   accountId: account.id, categoryId: parsed.categoryId,
                                   destinationAccountId: parsed.destinationAccountId, original: nil,
                                   title: enrollment.title, occurredAt: parsed.occurredAt)
      command.cardEnding = parsed.cardEnding
      command.applePay = parsed.applePay
      command.receivedAt = now
      command.originalReferenceDigest = originalReferenceDigest
      command.automatic = accountId == nil
      if command.automatic == true { command.accountAdmission = admission(command, enrollment) }
      let retention = parsed.referenceIdentity == nil ? replayWindow : 30 * replayWindow
      state.deliveries.append(BankSmsDelivery(key: UUID(), textDigest: textDigest, referenceDigest: referenceDigest,
                                             expires: now.addingTimeInterval(retention),
                                             created: now, pending: command, stableReferenceDigest: stableReferenceDigest,
                                             bankReferenceDigest: expenseReference))
      state.outcome = "queued"
      try store.write(state)
      outcomeChanged?()
      await retry()
    } catch {
      // A reboot before first unlock may make protected state unavailable.
    }
  }

  private func admission(_ command: BankSmsCommand, _ enrollment: BankSmsEnrollment) -> [BankSmsAccountAdmission] {
    enrollment.accounts.filter {
      $0.id == command.accountId || $0.id == command.destinationAccountId
    }.map(BankSmsAccountAdmission.init)
  }

  private func bankReference(_ value: String, account: String) -> String {
    digest("bank-reference:\(account):\(value.lowercased())")
  }

  private func digest(_ value: String) -> String {
    SHA256.hash(data: Data(value.utf8)).map { String(format: "%02x", $0) }.joined()
  }

  private func watchForReconnect() {
    guard reconnectMonitor == nil else { return }
    let monitor = NWPathMonitor()
    reconnectMonitor = monitor
    monitor.pathUpdateHandler = { [weak self, weak monitor] path in
      // The monitor delivers callbacks on the main queue in path-change order.
      MainActor.assumeIsolated {
        guard let self, let monitor, self.reconnectMonitor === monitor else { return }
        let available = path.status == .satisfied
        let reconnected = available && self.pathWasUnavailable
        self.pathWasUnavailable = !available
        if reconnected {
          Task { @MainActor in
            guard self.reconnectMonitor === monitor else { return }
            await self.retry()
          }
        }
      }
    }
    monitor.start(queue: .main)
  }

  private func stopWatchingForReconnect() {
    reconnectMonitor?.cancel()
    reconnectMonitor = nil
    pathWasUnavailable = false
  }

  func retry() async {
    guard let state = try? store.load() else { return }
    guard let enrollment = state.enrollment,
          !revokedOwners.contains(enrollment.owner),
          state.deliveries.contains(where: { $0.pending != nil || $0.pendingNotice != nil }) else {
      stopWatchingForReconnect()
      return
    }
    if let running = drainTask {
      if running.epoch == enrollment.epoch { wakeRequested = true }
      await running.task.value
      if running.epoch != enrollment.epoch, (try? admitted(enrollment)) != nil {
        await retry()
      }
      return
    }
    let task = Task { @MainActor in
      repeat {
        self.wakeRequested = false
        await self.drain(enrollment)
      } while self.wakeRequested && !Task.isCancelled && (try? self.admitted(enrollment)) != nil
      self.drainTask = nil
    }
    drainTask = (enrollment.epoch, task)
    await task.value
  }

  func updateLocalItem(owner: String, session: String, key: String, dismiss: Bool) async throws {
    var state = try store.load()
    guard let enrollment = state.enrollment, enrollment.owner == owner, enrollment.session == session,
          !revokedOwners.contains(owner), let id = UUID(uuidString: key),
          let index = state.deliveries.firstIndex(where: { $0.key == id }) else { throw BankSmsFailure.disabled }
    if dismiss {
      guard state.deliveries[index].pending == nil, state.deliveries[index].reviewReason != nil
        else { throw BankSmsFailure.disabled }
      state.deliveries[index].reviewReason = nil
      state.deliveries[index].held = nil
      try store.write(state)
      removeHeldNotice(id)
    } else {
      guard state.deliveries[index].pending != nil else { throw BankSmsFailure.disabled }
      await retry()
    }
    outcomeChanged?()
  }

  // One answer from the owner saves the held payment and remembers the bank's
  // phrase. Everything up to the write runs without suspension, so a second tap
  // finds the item already answered.
  func resolveLocalItem(owner: String, session: String, key: String, meaning: String) async throws {
    var state = try store.load()
    guard let enrollment = state.enrollment, enrollment.owner == owner, enrollment.session == session,
          !revokedOwners.contains(owner), BankSmsLearnedWord.meanings.contains(meaning), let id = UUID(uuidString: key),
          let index = state.deliveries.firstIndex(where: { $0.key == id }) else { throw BankSmsFailure.disabled }
    guard state.deliveries[index].reviewReason != nil else { return }
    guard let held = state.deliveries[index].held else { throw BankSmsFailure.disabled }
    if meaning == "ignore" {
      state.deliveries[index].reviewReason = nil
      state.deliveries[index].held = nil
    } else {
      let now = Date()
      let routing = try routing(for: enrollment, learned: nil)
      guard let parsed = try ParsedBankSms.settle(held, as: meaning, routing: routing, epoch: enrollment.epoch)
      else { throw BankSmsFailure.rejected }
      var command = BankSmsCommand(kind: parsed.kind, amountMinor: parsed.amountMinor, currency: parsed.currency,
                                   accountId: parsed.accountId, categoryId: parsed.categoryId,
                                   destinationAccountId: parsed.destinationAccountId, original: nil,
                                   title: enrollment.title, occurredAt: parsed.occurredAt)
      command.receivedAt = state.deliveries[index].created
      command.automatic = true
      command.accountAdmission = admission(command, enrollment)
      guard state.deliveries[index].confirm(command, at: now, retention: replayWindow) else { throw BankSmsFailure.disabled }
      state.outcome = "queued"
    }
    if let phrase = held.phrase { state.learn(phrase, as: meaning) }
    try store.write(state)
    removeHeldNotice(id)
    outcomeChanged?()
    if meaning != "ignore" { await retry() }
  }

  func setTest(owner: String, session: String, enabled: Bool) throws {
    var state = try store.load()
    guard let enrollment = state.enrollment, enrollment.owner == owner, enrollment.session == session,
          !revokedOwners.contains(owner) else { throw BankSmsFailure.disabled }
    state.test = enabled ? BankSmsTest(until: Date().addingTimeInterval(BankSmsTest.duration)) : nil
    testDetail = nil
    try store.write(state)
  }

  // For a message the owner pastes. Nothing is stored, sent or posted.
  func explain(owner: String, session: String, text: String) throws -> [String: Any] {
    let state = try store.load()
    guard let enrollment = state.enrollment, enrollment.owner == owner, enrollment.session == session,
          !revokedOwners.contains(owner) else { throw BankSmsFailure.disabled }
    return try ParsedBankSms.explain(text, at: Date(), routing: routing(for: enrollment, learned: state.learned),
                                     epoch: enrollment.epoch)
  }

  func forgetWord(owner: String, session: String, phrase: String) throws {
    var state = try store.load()
    guard let enrollment = state.enrollment, enrollment.owner == owner, enrollment.session == session,
          !revokedOwners.contains(owner) else { throw BankSmsFailure.disabled }
    state.learned?.removeAll { $0.phrase == phrase }
    try store.write(state)
  }

  func retryVerified(owner: String, session: String, epoch: String) async throws {
    if let drainTask { await drainTask.task.value }
    var current = try store.load()
    guard let enrollment = current.enrollment, !revokedOwners.contains(owner), enrollment.owner == owner,
          enrollment.session == session, enrollment.epoch == UUID(uuidString: epoch) else { throw BankSmsFailure.disabled }
    for index in current.deliveries.indices where current.deliveries[index].needsVerification == true {
      current.deliveries[index].needsVerification = nil
    }
    try store.write(current)
    await retry()
    _ = try admitted(enrollment)
    verificationChanged?()
  }

  private func drain(_ enrollment: BankSmsEnrollment) async {
    do {
      var current = try admitted(enrollment)
      let cutoff = Date().addingTimeInterval(-replayWindow)
      if current.expirePending(before: cutoff) {
        try store.write(current)
      }
      try await BankSmsDrain.run(state: {
        current = try admitted(enrollment)
        return current
      }) { batch in
        watchForReconnect()
        let token = try await token(for: enrollment)
        let generation = try await ledger.generation(token: token)
        _ = try admitted(enrollment)
        guard generation == enrollment.generation else {
          try disable(owner: enrollment.owner, erase: false)
          return
        }
        for key in batch.notices {
          await deliverNotice(key, enrollment: enrollment)
        }
        for key in batch.commands {
          current = try admitted(enrollment)
          guard let delivery = current.deliveries.first(where: { $0.key == key }),
                var command = delivery.pending else { continue }
          do {
            if delivery.receiptOnly == true { throw BankSmsFailure.rejected }
            if command.original == nil, let reference = command.originalReferenceDigest {
              let matches = current.deliveries.filter {
                $0.bankReferenceDigest == reference && ($0.original != nil || $0.pending != nil)
              }
              guard matches.count == 1, let source = matches.first else { throw BankSmsFailure.rejected }
              if source.pending != nil { continue }
              guard let original = source.original, original.currency == command.currency,
                    command.amountMinor <= original.amountMinor,
                    command.kind != "reversal" || command.amountMinor == original.amountMinor
              else { throw BankSmsFailure.rejected }
              command.original = original
            }
            let admissions = try command.checkedAccounts(in: current.enrollment?.accounts ?? [])
            for account in admissions {
              try await ledger.checkAccount(account, currency: command.currency, token: token)
            }
            if let original = command.original, command.originalVersionReady != true {
              command.original = try await ledger.currentOriginal(original, account: command.accountId, token: token)
              command.originalVersionReady = true
              // Freeze the request before sending. A retry after a lost response
              // must replay the same version and key even if the original changed.
              var latest = try admitted(enrollment)
              guard let index = latest.deliveries.firstIndex(where: { $0.key == delivery.key && $0.pending != nil })
              else { throw BankSmsFailure.disabled }
              latest.deliveries[index].pending = command
              try store.write(latest)
            }
            let receipt = try await ledger.post(command, key: delivery.key, generation: generation, token: token) {
              var latest = try admitted(enrollment)
              guard let setup = latest.enrollment,
                    let index = latest.deliveries.firstIndex(where: { $0.key == delivery.key && $0.pending != nil }),
                    clerk?.session?.id == enrollment.session, clerk?.session?.user?.id == enrollment.owner
              else { throw BankSmsFailure.auth }
              // Remote account and generation reads may cross the retry deadline.
              let cutoff = Date().addingTimeInterval(-self.replayWindow)
              if latest.deliveries[index].retryStarted <= cutoff {
                _ = latest.expirePending(before: cutoff)
                try store.write(latest)
                throw BankSmsFailure.rejected
              }
              func accepts(_ id: String) -> Bool {
                setup.accounts.contains { target in
                  target.id == id && target.currency == command.currency &&
                    (command.automatic != true || target.automaticRouting == true || target.type == "cash")
                }
              }
              guard accepts(command.accountId), command.destinationAccountId.map(accepts) ?? true,
                    admissions.allSatisfy({ admission in
                      setup.accounts.contains { BankSmsAccountAdmission($0) == admission }
                    }),
                    command.categoryId.map({ id in setup.categories.contains(where: { $0.id == id && $0.kind == command.kind }) }) ?? true
              else { throw BankSmsFailure.rejected }
              // Persist before URLSession dispatch. A lost reply or process death leaves an uncertain key.
              if latest.deliveries[index].writeAttempted != true {
                latest.deliveries[index].writeAttempted = true
                try store.write(latest)
              }
            }
            let id = receipt.id
            let notice = BankSmsPendingNotice(transactionId: id, command: command)
            try settle(delivery, enrollment: enrollment, notice: notice, receipt: receipt)
          } catch BankSmsFailure.rejected {
            try await reconcileRejected(delivery, command: command, enrollment: enrollment, token: token)
          } catch BankSmsFailure.receipt, BankSmsFailure.commandUnavailable {
            // A failed account or command endpoint can coexist with healthy unrelated work.
            continue
          } catch BankSmsFailure.recentAuth {
            var latest = try admitted(enrollment)
            if let index = latest.deliveries.firstIndex(where: { $0.key == key && $0.pending != nil }) {
              latest.deliveries[index].needsVerification = true
              try store.write(latest)
              verificationChanged?()
            }
          }
        }
      }
      if !current.deliveries.contains(where: {
        ($0.pending != nil && $0.needsVerification != true) || $0.pendingNotice != nil
      }) {
        stopWatchingForReconnect()
      }
    } catch {
      guard var current = try? admitted(enrollment) else { return }
      current.outcome = (error as? BankSmsFailure) == .auth ? "session" : "queued"
      try? store.write(current)
    }
  }

  private func reconcileRejected(_ delivery: BankSmsDelivery, command: BankSmsCommand,
                                 enrollment: BankSmsEnrollment, token: String) async throws {
    if command.originalReferenceDigest != nil && command.originalVersionReady != true {
      // A compensation cannot be sent until its original and version are frozen.
      try await settleHeld(delivery, command: command, enrollment: enrollment)
      return
    }
    var state = try admitted(enrollment)
    guard let index = state.deliveries.firstIndex(where: { $0.key == delivery.key && $0.pending != nil }) else { return }
    if state.deliveries[index].writeAttempted == false {
      try await settleHeld(delivery, command: command, enrollment: enrollment)
      return
    }
    if state.deliveries[index].receiptOnly != true {
      state.deliveries[index].receiptOnly = true
      try store.write(state)
    }
    let receipt: BankSmsOriginal?
    do {
      receipt = try await ledger.lookup(command, key: delivery.key, generation: enrollment.generation, token: token)
    } catch BankSmsFailure.receipt, BankSmsFailure.commandUnavailable {
      // Keep the frozen key read-only on future wakes, including after an app restart.
      return
    }
    guard clerk?.session?.id == enrollment.session, clerk?.session?.user?.id == enrollment.owner
    else { throw BankSmsFailure.auth }
    guard let confirmed = receipt else {
      try await settleHeld(delivery, command: command, enrollment: enrollment)
      return
    }
    let notice = BankSmsPendingNotice(transactionId: confirmed.id, command: command)
    try settle(delivery, enrollment: enrollment, notice: notice, receipt: confirmed)
  }

  // The ledger refused the command, so the payment returns to the owner.
  private func settleHeld(_ delivery: BankSmsDelivery, command: BankSmsCommand, enrollment: BankSmsEnrollment) async throws {
    guard try settle(delivery, enrollment: enrollment, notice: nil) else { return }
    await notifyHeld(delivery.key, amountMinor: command.amountMinor, currency: command.currency, enrollment: enrollment)
  }

  @discardableResult
  private func settle(_ delivery: BankSmsDelivery, enrollment: BankSmsEnrollment, notice: BankSmsPendingNotice?, receipt: BankSmsOriginal? = nil) throws -> Bool {
    var state = try admitted(enrollment)
    guard let index = state.deliveries.firstIndex(where: { $0.key == delivery.key && $0.pending != nil }) else { return false }
    guard state.deliveries[index].settle(notice: notice, receipt: receipt) else { return false }
    if notice == nil { state.deliveries[index].reviewReason = "destination" }
    state.outcome = notice == nil ? "skipped" : "saved"
    if let notice {
      state.lastSaved = Date()
      state.lastTransactionId = notice.transactionId
      state.lastSummary = BankSmsSummary(notice.command)
    }
    try store.write(state)
    if notice != nil { receiptSaved?() }
    else { outcomeChanged?() }
    return true
  }

  private func deliverNotice(_ key: UUID, enrollment: BankSmsEnrollment) async {
    do {
      guard let notice = try admitted(enrollment).deliveries.first(where: { $0.key == key })?.pendingNotice else { return }
      try await notifySaved(notice.transactionId, command: notice.command, enrollment: enrollment)
      var current = try admitted(enrollment)
      guard let index = current.deliveries.firstIndex(where: { $0.key == key }) else { return }
      current.deliveries[index].pendingNotice = nil
      try store.write(current)
    } catch {
      // Keep a confirmed receipt queued if iOS cannot accept the notification.
      if var state = try? admitted(enrollment) {
        state.moveToBack(key)
        try? store.write(state)
      }
    }
  }

  private func formattedNotice(_ summary: BankSmsSummary, _ presentation: BankSmsEnrollment) -> BankSmsSavedNotice? {
    guard let account = presentation.accounts.first(where: { $0.id == summary.accountId }),
          account.currency == summary.currency, let scale = account.minorUnitScale else { return nil }
    let locale = presentation.notificationLocale ?? String(Locale.preferredLanguages.first?.split(separator: "-").first ?? "en")
    let category = presentation.categories.first { $0.id == summary.categoryId }
    let destination = presentation.accounts.first { $0.id == summary.destinationAccountId }
    let categoryName = (locale == "ar" ? category?.nameAr : category?.nameEn) ?? category?.name ?? destination?.name ?? ""
    return BankSmsSavedNotice.make(kind: summary.kind, amountMinor: summary.amountMinor, currency: summary.currency,
                                   scale: scale, locale: locale, account: account.name, category: categoryName,
                                   cardEnding: summary.cardEnding, applePay: summary.applePay == true,
                                   receivedAt: summary.receivedAt)
  }

  private func notifySaved(_ transactionId: UUID, command: BankSmsCommand, enrollment: BankSmsEnrollment) async throws {
    let center = UNUserNotificationCenter.current()
    let settings = await center.notificationSettings()
    guard [.authorized, .provisional, .ephemeral].contains(settings.authorizationStatus) else { return }
    let identifier = "bank-sms-saved-\(transactionId.uuidString.lowercased())"
    let pending = await center.pendingNotificationRequests()
    let delivered = await center.deliveredNotifications()
    guard !pending.contains(where: { $0.identifier == identifier }),
          !delivered.contains(where: { $0.request.identifier == identifier }) else { return }
    guard let presentation = try admitted(enrollment).enrollment,
          clerk?.session?.id == enrollment.session, clerk?.session?.user?.id == enrollment.owner
    else { throw BankSmsFailure.auth }

    let content = UNMutableNotificationContent()
    let language = Locale.preferredLanguages.first?.split(separator: "-").first
    let locale = presentation.notificationLocale ?? String(language ?? "en")
    let details = formattedNotice(BankSmsSummary(command), presentation)
    foregroundDetails = foregroundDetails.filter { $0.value.expires > Date() }
    if presentation.showsDetails == true, let notice = details {
      content.title = notice.title
      content.body = notice.body
    } else {
      content.body = BankSmsSavedNotice.maskedBody(locale: locale)
      // Private previews may only show details in the unlocked app.
      if UIApplication.shared.applicationState == .active, let notice = details {
        foregroundDetails[identifier] = (presentation.epoch, Date().addingTimeInterval(8), notice)
      }
    }
    content.sound = .default
    let request = UNNotificationRequest(
      identifier: identifier,
      content: content,
      trigger: nil
    )
    // A delivery error cannot change an already committed transaction.
    try await center.add(request)
    if !content.title.isEmpty, (try? admitted(enrollment).enrollment?.showsDetails) != true {
      center.removeDeliveredNotifications(withIdentifiers: [identifier])
      center.removePendingNotificationRequests(withIdentifiers: [identifier])
    }
  }

  // A held payment is already stored, so a notification failure loses nothing.
  private func notifyHeld(_ key: UUID, amountMinor: Int64?, currency: String?, enrollment: BankSmsEnrollment) async {
    let center = UNUserNotificationCenter.current()
    let settings = await center.notificationSettings()
    guard [.authorized, .provisional, .ephemeral].contains(settings.authorizationStatus),
          let state = try? admitted(enrollment), let presentation = state.enrollment,
          state.deliveries.contains(where: { $0.key == key && $0.reviewReason != nil }) else { return }
    let language = Locale.preferredLanguages.first?.split(separator: "-").first
    await present(BankSmsSavedNotice.held(amountMinor: amountMinor, currency: currency,
      scale: presentation.accounts.first { $0.currency == currency }?.minorUnitScale,
      locale: presentation.notificationLocale ?? String(language ?? "en"), showsDetails: presentation.showsDetails == true),
      key: key, enrollment: enrollment)
  }

  // Uses the review identifier, so a tap opens the same setup screen.
  private func notifyTest(_ detail: [String: Any], enrollment: BankSmsEnrollment) async {
    let settings = await UNUserNotificationCenter.current().notificationSettings()
    guard [.authorized, .provisional, .ephemeral].contains(settings.authorizationStatus),
          let presentation = try? admitted(enrollment).enrollment else { return }
    let language = Locale.preferredLanguages.first?.split(separator: "-").first
    let currency = detail["currency"] as? String
    await present(BankSmsSavedNotice.test(outcome: detail["outcome"] as? String ?? "skipped",
      amountMinor: (detail["amountMinor"] as? NSNumber)?.int64Value, currency: currency,
      scale: presentation.accounts.first { $0.currency == currency }?.minorUnitScale,
      locale: presentation.notificationLocale ?? String(language ?? "en"), showsDetails: presentation.showsDetails == true),
      key: UUID(), enrollment: enrollment)
  }

  private func present(_ notice: BankSmsSavedNotice, key: UUID, enrollment: BankSmsEnrollment) async {
    let content = UNMutableNotificationContent()
    content.title = notice.title
    content.body = notice.body
    content.sound = .default
    try? await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: heldIdentifier(key), content: content, trigger: nil))
    if !notice.title.isEmpty, (try? admitted(enrollment).enrollment?.showsDetails) != true { removeHeldNotice(key) }
  }

  private func heldIdentifier(_ key: UUID) -> String { "bank-sms-held-\(key.uuidString.lowercased())" }

  private func removeHeldNotice(_ key: UUID) {
    let center = UNUserNotificationCenter.current()
    center.removeDeliveredNotifications(withIdentifiers: [heldIdentifier(key)])
    center.removePendingNotificationRequests(withIdentifiers: [heldIdentifier(key)])
  }

  private func admitted(_ enrollment: BankSmsEnrollment) throws -> BankSmsState {
    let state = try store.load()
    guard !revokedOwners.contains(enrollment.owner), state.enrollment?.epoch == enrollment.epoch
    else { throw BankSmsFailure.disabled }
    return state
  }

  private func token(for enrollment: BankSmsEnrollment) async throws -> String {
    let token = try await refreshSession(enrollment)
    _ = try admitted(enrollment)
    return token
  }

  private func refreshSession(_ enrollment: BankSmsEnrollment) async throws -> String {
    let keychain = (Bundle.main.object(forInfoDictionaryKey: "ClerkKeychainService") as? String)
      ?? Bundle.main.bundleIdentifier ?? "com.masarifi.mobile"
    let sdk = clerk ?? Clerk.configure(publishableKey: enrollment.publishableKey, options: .init(
      keychainConfig: .init(service: keychain), middleware: .init(request: [ExpoClerkHeaders()])
    ))
    clerk = sdk
    _ = try await sdk.refreshClient()
    guard let session = sdk.session, session.id == enrollment.session, session.user?.id == enrollment.owner,
          let token = try await session.getToken(.init(skipCache: true)), !token.isEmpty
    else { throw BankSmsFailure.auth }
    guard sdk.session?.id == session.id, sdk.session?.user?.id == enrollment.owner else { throw BankSmsFailure.auth }
    return token
  }
}
