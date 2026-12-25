import Foundation

private final class LedgerProtocol: URLProtocol {
  static var respond: ((URLRequest) throws -> (Int, Data))?

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
  override func startLoading() {
    do {
      guard let respond = Self.respond, let url = request.url else { throw URLError(.badURL) }
      let (status, data) = try respond(request)
      let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: nil, headerFields: nil)!
      client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
      client?.urlProtocol(self, didLoad: data)
      client?.urlProtocolDidFinishLoading(self)
    } catch {
      client?.urlProtocol(self, didFailWithError: error)
    }
  }
  override func stopLoading() {}
}

@main private struct BankSmsLedgerTests {
  static let account = "33fb041e-a456-4ea3-8b60-b3076060568f"
  static let cash = "8ba384c7-d66a-43ee-8a22-a2391d441dad"
  static let category = "60c7e50e-2809-47eb-8e13-b34d0e2a5cc5"
  static let transaction = UUID(uuidString: "d209f9a7-1cfb-43f6-a3e6-edeb642a97a1")!
  static let key = UUID(uuidString: "540bd12c-4ed5-4092-a393-7445e972efb0")!
  static let date = "2026-11-19T09:30:00.000Z"

  static func json(_ object: [String: Any]) throws -> Data {
    try JSONSerialization.data(withJSONObject: object)
  }

  static func requestBody(_ request: URLRequest) throws -> [String: Any] {
    if let body = request.httpBody {
      return try JSONSerialization.jsonObject(with: body) as! [String: Any]
    }
    guard let stream = request.httpBodyStream else { throw URLError(.cannotDecodeContentData) }
    stream.open()
    defer { stream.close() }
    var body = Data()
    var buffer = [UInt8](repeating: 0, count: 1024)
    while stream.hasBytesAvailable {
      let count = stream.read(&buffer, maxLength: buffer.count)
      if count < 0 { throw URLError(.cannotDecodeContentData) }
      if count == 0 { break }
      body.append(contentsOf: buffer.prefix(count))
    }
    return try JSONSerialization.jsonObject(with: body) as! [String: Any]
  }

  static func posting(_ id: String, _ amount: Int, _ role: String) -> [String: Any] {
    ["accountId": id, "amountMinor": amount, "postingRole": role, "clearingState": "confirmed"]
  }

  static func detail(_ kind: String, ids: [String], postings: [[String: Any]],
                     categoryId: String? = nil, originalId: UUID? = nil) -> [String: Any] {
    let row: [String: Any] = [
      "id": transaction.uuidString, "status": "confirmed", "kind": kind,
      "source": originalId == nil ? "platform_assisted" : "manual",
      "amountMinor": 1234, "currency": "SAR", "accountIds": ids,
      "categoryId": categoryId.map { $0 as Any } ?? NSNull(),
      "originalTransactionId": originalId.map { $0.uuidString as Any } ?? NSNull(),
      "occurredAt": date, "version": 1
    ]
    return ["transaction": row, "postings": postings]
  }

  @MainActor static func verifyLostResponse(_ ledger: BankSmsLedger, admission: BankSmsAccountAdmission) async throws {
    let command = BankSmsCommand(kind: "expense", amountMinor: 1234, currency: "SAR", accountId: account,
      categoryId: category, destinationAccountId: nil, original: nil, automatic: true, accountAdmission: [admission],
      title: "QA", occurredAt: date)
    var delivery = BankSmsDelivery(key: UUID(), textDigest: "qa", referenceDigest: nil,
      expires: .distantFuture, created: Date(), pending: command)
    var postingsByKey: [String: NSDictionary] = [:]
    var requests = 0
    LedgerProtocol.respond = { request in
      precondition(request.url?.path == "/api/v1/bank-sms/automatic/expense")
      let id = request.value(forHTTPHeaderField: "Idempotency-Key")!
      let body = try requestBody(request) as NSDictionary
      requests += 1
      if let original = postingsByKey[id] {
        precondition(original.isEqual(body))
      } else {
        postingsByKey[id] = body
        // The test server has committed this key before URLSession receives the failure.
        throw URLError(.networkConnectionLost)
      }
      return (201, try json(["transaction": detail("expense", ids: [account],
        postings: [posting(account, -1234, "source")], categoryId: category)]))
    }
    do {
      _ = try await ledger.post(command, key: delivery.key, generation: 3, token: "qa-token") {
        delivery.writeAttempted = true
      }
      preconditionFailure("The first response was dropped")
    } catch let error as URLError {
      precondition(error.code == .networkConnectionLost && delivery.writeAttempted == true)
    }
    var restored = try JSONDecoder().decode(BankSmsDelivery.self, from: JSONEncoder().encode(delivery))
    let receipt = try await ledger.post(restored.pending!, key: restored.key, generation: 3, token: "qa-token") {}
    let notice = BankSmsPendingNotice(transactionId: receipt.id, command: command)
    precondition(restored.settle(notice: notice, receipt: receipt))
    precondition(receipt.id == transaction && restored.pending == nil && restored.pendingNotice?.transactionId == transaction)
    precondition(requests == 2 && postingsByKey.count == 1)
  }

  // One message or ten minutes, whichever comes first.
  static func verifyTestMode() throws {
    let start = Date(timeIntervalSinceReferenceDate: 800_000_000)
    func after(_ seconds: TimeInterval) -> Date { start.addingTimeInterval(seconds) }
    var state = BankSmsState()
    precondition(!state.takeTest("a", at: start) && !state.wasTested("a", at: start))
    state.test = BankSmsTest(until: after(600))
    state = try JSONDecoder().decode(BankSmsState.self, from: JSONEncoder().encode(state))
    precondition(state.isTesting(at: after(599)) && !state.isTesting(at: after(600)) && !state.isTesting(at: after(-1)))
    var late = state
    precondition(!late.takeTest("a", at: after(601)) && !late.wasTested("a", at: after(601)))
    precondition(state.takeTest("a", at: after(30)) && !state.isTesting(at: after(31)))
    precondition(state.wasTested("a", at: after(40)) && !state.wasTested("b", at: after(40)) && !state.wasTested("a", at: after(120)))
    precondition(!state.takeTest("b", at: after(40)) && state.deliveries.isEmpty)
  }

  // The owner answers a held payment two days late, twice, and across a relaunch.
  static func verifyHeldPayment(_ command: BankSmsCommand) throws {
    let day: TimeInterval = 86400
    let arrived = Date(timeIntervalSinceReferenceDate: 800_000_000)
    let answered = arrived.addingTimeInterval(2 * day)
    func relaunch(_ state: BankSmsState) throws -> BankSmsState {
      try JSONDecoder().decode(BankSmsState.self, from: JSONEncoder().encode(state))
    }
    // State written before these fields existed still loads.
    let old = Data(#"{"deliveries":[{"key":"\#(key.uuidString)","textDigest":"qa","expires":10,"created":0,"reviewReason":"amount"}]}"#.utf8)
    var upgraded = try JSONDecoder().decode(BankSmsState.self, from: old)
    precondition(upgraded.learned == nil && upgraded.deliveries[0].held == nil && upgraded.deliveries[0].retryStarted == upgraded.deliveries[0].created)
    precondition(!upgraded.deliveries[0].confirm(command, at: answered, retention: day))

    var state = BankSmsState()
    let held = BankSmsHeldPayment(amountMinor: 1234, currency: "SAR", occurredAt: date, phrase: "qa phrase")
    let id = state.review("held", reason: "uncertain", held: held, at: arrived)
    state = try relaunch(state)
    precondition(state.deliveries[0].held == held && state.deliveries[0].key == id)
    precondition(state.deliveries[0].confirm(command, at: answered, retention: day))
    precondition(!state.deliveries[0].confirm(command, at: answered, retention: day))
    state = try relaunch(state)
    precondition(!state.deliveries[0].confirm(command, at: answered, retention: day))
    precondition(state.deliveries.count == 1 && state.deliveries[0].key == id && state.deliveries[0].writeAttempted == false)
    // The retry window starts at the answer, not at the original message.
    precondition(!state.expirePending(before: answered.addingTimeInterval(-day)))
    var unsent = state, uncertain = state
    precondition(unsent.expirePending(before: answered) && unsent.deliveries[0].reviewReason == "expired")
    precondition(unsent.deliveries[0].confirm(command, at: answered.addingTimeInterval(2 * day), retention: day))
    // A request that may have been committed is never offered again.
    uncertain.deliveries[0].writeAttempted = true
    precondition(uncertain.expirePending(before: answered) && uncertain.deliveries[0].reviewReason == "verify")
    precondition(uncertain.deliveries[0].held == nil && !uncertain.deliveries[0].confirm(command, at: answered, retention: day))
    precondition(state.deliveries[0].settle(notice: BankSmsPendingNotice(transactionId: transaction, command: command), receipt: nil))
    precondition(state.deliveries[0].held == nil && !state.deliveries[0].confirm(command, at: answered, retention: day))

    state.learn("qa phrase", as: "expense")
    state.learn("qa phrase", as: "ignore")
    state.learn("qa phrase", as: "income")
    state.learn("", as: "expense")
    let relearned = try relaunch(state)
    precondition(relearned.learned == [BankSmsLearnedWord(phrase: "qa phrase", meaning: "ignore")])
    for index in 0..<120 { state.learn("qa \(index)", as: "expense") }
    precondition(state.learned?.count == 100 && state.learned?.last?.phrase == "qa 119")
  }

  @MainActor static func main() async throws {
    let config = URLSessionConfiguration.ephemeral
    config.protocolClasses = [LedgerProtocol.self]
    let ledger = BankSmsLedger(configuration: config)
    let target = BankSmsTarget(id: account, name: "QA", kind: "account", currency: "SAR",
      automaticRouting: true, lastFour: "4242", institution: "QA", type: "bank", accountEnding: "7373",
      issuer: "QA", cashAccountId: cash, minorUnitScale: 2, nameAr: nil, nameEn: nil)
    let admission = BankSmsAccountAdmission(target)
    try await verifyLostResponse(ledger, admission: admission)
    for enabled in [true, false] {
      LedgerProtocol.respond = { request in
        precondition(request.httpMethod == "GET" && request.url?.path == "/api/v1/accounts/\(account)")
        return (200, try json(["id": account, "type": "bank", "currency": "SAR", "status": "active",
                               "automaticTrackingEnabled": enabled, "lastFour": "4242", "institutionName": "QA"]))
      }
      do {
        try await ledger.checkAccount(admission, currency: "SAR", token: "qa-token")
        precondition(enabled)
      } catch BankSmsFailure.rejected { precondition(!enabled) }
    }

    let originalId = UUID()
    let original = BankSmsOriginal(id: originalId, version: 2, amountMinor: 1234, currency: "SAR")
    for kind in ["expense", "income", "transfer", "refund", "reversal"] {
      let ownTransfer = kind == "transfer"
      let compensation = kind == "refund" || kind == "reversal"
      let command = BankSmsCommand(kind: kind, amountMinor: 1234, currency: "SAR", accountId: account,
        categoryId: ownTransfer || compensation ? nil : category, destinationAccountId: ownTransfer ? cash : nil,
        original: compensation ? original : nil, automatic: true, accountAdmission: [admission],
        title: "Bank SMS QA", occurredAt: date)
      LedgerProtocol.respond = { request in
        precondition(request.httpMethod == "POST" && request.url?.path == "/api/v1/bank-sms/automatic/\(kind)")
        precondition(request.value(forHTTPHeaderField: "X-Original-Transaction-Id") == command.original?.id.uuidString.lowercased())
        precondition(request.value(forHTTPHeaderField: "Idempotency-Key") == key.uuidString.lowercased())
        precondition(request.value(forHTTPHeaderField: "X-Financial-Generation") == "3")
        precondition(request.value(forHTTPHeaderField: "Authorization") == "Bearer qa-token")
        let fields = try requestBody(request)
        precondition(fields["automatic"] == nil && fields["accountAdmission"] == nil)
        if ownTransfer {
          precondition(fields["sourceAccountId"] as? String == account && fields["destinationAccountId"] as? String == cash)
        } else if compensation {
          precondition(fields["expectedVersion"] as? Int == 2)
          precondition(fields["amountMinor"] as? Int == (kind == "refund" ? 1234 : nil))
        } else {
          precondition(fields["categoryId"] as? String == category)
        }
        let postings = ownTransfer ? [posting(account, -1234, "source"), posting(cash, 1234, "destination")]
          : [posting(account, kind == "expense" ? -1234 : 1234, compensation ? kind : kind == "expense" ? "source" : "destination")]
        return (201, try json(["transaction": detail(kind, ids: ownTransfer ? [cash, account] : [account],
          postings: postings, categoryId: command.categoryId, originalId: command.original?.id)]))
      }
      let receipt = try await ledger.post(command, key: key, generation: 3, token: "qa-token") {}
      precondition(receipt.id == transaction)
      let replay = try await ledger.post(command, key: key, generation: 3, token: "qa-token") {}
      precondition(replay.id == receipt.id)
    }

    let command = BankSmsCommand(kind: "expense", amountMinor: 1234, currency: "SAR", accountId: account,
      categoryId: category, destinationAccountId: nil, original: nil, title: "Bank SMS QA", occurredAt: date)
    LedgerProtocol.respond = { request in
      precondition(request.url?.path == "/api/v1/bank-sms/receipts/expense")
      precondition(request.value(forHTTPHeaderField: "X-Financial-Generation") == "3")
      precondition(request.value(forHTTPHeaderField: "Idempotency-Key") == key.uuidString.lowercased())
      return (200, try json(["transaction": detail("expense", ids: [account],
        postings: [posting(account, -1234, "source")], categoryId: category)]))
    }
    guard let purchase = try await ledger.lookup(command, key: key, generation: 3, token: "qa-token")
    else { preconditionFailure("Expected previously committed purchase") }
    precondition(purchase.id == transaction)
    let refund = BankSmsCommand(kind: "refund", amountMinor: 1234, currency: "SAR", accountId: account,
      categoryId: nil, destinationAccountId: nil, original: purchase, title: "Bank SMS QA", occurredAt: date)
    for matchesOriginal in [true, false] {
      LedgerProtocol.respond = { request in
        precondition(request.url?.path == "/api/v1/bank-sms/receipts/refund")
        precondition(request.value(forHTTPHeaderField: "X-Original-Transaction-Id") == purchase.id.uuidString.lowercased())
        return (200, try json(["transaction": detail("refund", ids: [account],
          postings: [posting(account, 1234, "refund")], originalId: matchesOriginal ? purchase.id : UUID())]))
      }
      do {
        _ = try await ledger.lookup(refund, key: UUID(), generation: 3, token: "qa-token")
        precondition(matchesOriginal)
      } catch BankSmsFailure.receipt { precondition(!matchesOriginal) }
    }
    for (status, code) in [(404, "LEDGER_RECEIPT_NOT_FOUND"), (404, "NOT_FOUND"), (503, "SERVICE_UNAVAILABLE")] {
      LedgerProtocol.respond = { request in
        precondition(request.url?.path == "/api/v1/bank-sms/receipts/expense")
        return (status, try json(["code": code]))
      }
      do {
        let result = try await ledger.lookup(command, key: key, generation: 3, token: "qa-token")
        precondition(code == "LEDGER_RECEIPT_NOT_FOUND" && result == nil)
      } catch BankSmsFailure.commandUnavailable { precondition(code != "LEDGER_RECEIPT_NOT_FOUND") }
    }
    LedgerProtocol.respond = { _ in (403, try json(["code": "RECENT_AUTH_REQUIRED"])) }
    do {
      _ = try await ledger.post(command, key: key, generation: 3, token: "qa-token") {}
      preconditionFailure("Expected recent authentication")
    } catch BankSmsFailure.recentAuth {}
    LedgerProtocol.respond = { _ in
      (201, try json(["transaction": detail("expense", ids: [account], postings: [posting(account, 1234, "source")], categoryId: category)]))
    }
    do {
      _ = try await ledger.post(command, key: key, generation: 3, token: "qa-token") {}
      preconditionFailure("Expected receipt rejection for wrong posting sign")
    } catch BankSmsFailure.receipt {}
    let oldDelivery = """
    {"key":"\(key.uuidString)","textDigest":"qa","expires":10,"created":0,
     "pending":{"kind":"expense","amountMinor":1234,"currency":"SAR","accountId":"\(account)",
       "categoryId":"\(category)","title":"QA","occurredAt":"\(date)","source":"platform_assisted"}}
    """
    var delivery = try JSONDecoder().decode(BankSmsDelivery.self, from: Data(oldDelivery.utf8))
    precondition(delivery.pending?.accountId == account && delivery.stableReferenceDigest == nil && delivery.writeAttempted == nil)
    var upgraded = delivery.pending!
    upgraded.automatic = true
    let reconstructed = try upgraded.checkedAccounts(in: [target])
    precondition(reconstructed == [admission])
    for status in [200, 503] {
      LedgerProtocol.respond = { _ in (status, Data("{}".utf8)) }
      do {
        try await ledger.checkAccount(admission, currency: "SAR", token: "qa-token")
        preconditionFailure("Expected a per-command account deferral")
      } catch BankSmsFailure.commandUnavailable {}
    }
    LedgerProtocol.respond = { request in
      if request.url?.path == "/api/v1/bank-sms/automatic/expense" { return (404, Data()) }
      precondition(request.url?.path == "/api/v1/transactions")
      return (201, try json(["transaction": detail("expense", ids: [account],
        postings: [posting(account, -1234, "source")], categoryId: category)]))
    }
    var savedKinds: [Bool] = []
    for item in [upgraded, command] {
      do {
        _ = try await ledger.post(item, key: UUID(), generation: 3, token: "qa-token") {}
        savedKinds.append(item.automatic == true)
      } catch BankSmsFailure.commandUnavailable { continue }
    }
    precondition(savedKinds == [false])
    delivery.bankReferenceDigest = "account-scoped-ref"
    precondition(delivery.matchesReference(nil, stable: "new", bank: "account-scoped-ref", currency: "SAR"))
    precondition(!delivery.matchesReference(nil, stable: "new", bank: "other-account-ref", currency: "SAR"))
    precondition(!delivery.matchesReference(nil, stable: "new", bank: "account-scoped-ref", currency: "AED"))
    var queue = BankSmsState()
    let next = BankSmsDelivery(key: UUID(), textDigest: "other", referenceDigest: nil,
                               expires: Date(), created: Date(), pending: nil)
    var unsent = BankSmsDelivery(key: UUID(), textDigest: "unsent", referenceDigest: nil,
                                 expires: .distantFuture, created: Date(), pending: upgraded)
    precondition(unsent.writeAttempted == false && unsent.settle(notice: nil, receipt: nil))
    precondition(unsent.pending == nil && unsent.pendingNotice == nil)
    queue.deliveries = [delivery, next]
    queue.moveToBack(delivery.key)
    precondition(queue.deliveries.first?.key == next.key)
    delivery.receiptOnly = true
    // Snapshot while the original writer is still committing. A later positive read must still settle.
    precondition(!delivery.settle(notice: nil, receipt: nil))
    let unresolved = try JSONDecoder().decode(BankSmsDelivery.self, from: JSONEncoder().encode(delivery))
    precondition(unresolved.receiptOnly == true && unresolved.pending != nil && unresolved.pendingNotice == nil)
    delivery.settle(notice: BankSmsPendingNotice(transactionId: purchase.id, command: command), receipt: purchase)
    let saved = try JSONEncoder().encode(delivery)
    let recovered = try JSONDecoder().decode(BankSmsDelivery.self, from: saved)
    precondition(recovered.pending == nil && recovered.pendingNotice?.transactionId == transaction)
    precondition(recovered.original?.id == purchase.id && recovered.bankReferenceDigest == "account-scoped-ref")
    var expiry = BankSmsState()
    expiry.deliveries = [unresolved, recovered]
    var reviews = BankSmsState()
    let anchor = Date()
    precondition(reviews.review("key", reason: "amount", at: anchor) == reviews.deliveries.first?.key)
    precondition(reviews.review("key", reason: "amount", at: anchor.addingTimeInterval(2)) == nil)
    precondition(reviews.deliveries.count == 1)
    // A later copy is listed, but the owner was already told about this text.
    precondition(reviews.review("key", reason: "amount", at: anchor.addingTimeInterval(120)) == nil)
    precondition(reviews.deliveries.count == 2)
    precondition(reviews.review("other", reason: "amount", at: anchor.addingTimeInterval(121)) != nil)
    let restoredReviews = try JSONDecoder().decode(BankSmsState.self, from: JSONEncoder().encode(reviews))
    precondition(restoredReviews.deliveries.last?.reviewReason == "amount")
    try verifyHeldPayment(command)
    try verifyTestMode()
    precondition(!expiry.expirePending(before: .distantPast))
    precondition(expiry.expirePending(before: .distantFuture))
    precondition(expiry.outcome == "expired" && expiry.deliveries.allSatisfy { $0.pending == nil && $0.pendingNotice == nil })
    precondition(expiry.deliveries[1].original?.id == purchase.id)
    precondition(!expiry.expirePending(before: .distantFuture))
    // Exercise the production wake loop with a backlog, including permanently blocked work.
    func pending(_ index: Int) -> BankSmsDelivery {
      BankSmsDelivery(key: UUID(), textDigest: String(index), referenceDigest: nil,
                     expires: .distantFuture, created: Date(), pending: command)
    }
    var backlog = BankSmsState()
    let eligible = (0..<17).map(pending)
    let queuedNotices = (17..<22).map { index -> BankSmsDelivery in
      var row = pending(index)
      row.pending = nil
      row.pendingNotice = BankSmsPendingNotice(transactionId: UUID(), command: command)
      return row
    }
    var authBlocked = pending(22)
    authBlocked.needsVerification = true
    var waiting = pending(23)
    waiting.pending?.originalReferenceDigest = "waiting"
    authBlocked.bankReferenceDigest = "waiting"
    backlog.deliveries = [authBlocked, waiting] + eligible + queuedNotices
    var commandKeys: [UUID] = [], noticeKeys: [UUID] = []
    try await BankSmsDrain.run(state: { backlog }) { batch in
      precondition(batch.commands.count <= 16 && batch.notices.count <= 4)
      commandKeys += batch.commands
      noticeKeys += batch.notices
      // Leave attempts pending to model receipt ambiguity and failed notice scheduling.
    }
    precondition(commandKeys == eligible.map(\.key) && noticeKeys == queuedNotices.map(\.key))
    let disk = try JSONEncoder().encode(backlog)
    backlog = try JSONDecoder().decode(BankSmsState.self, from: disk)
    precondition(backlog.deliveries[0].needsVerification == true)
    backlog.deliveries = Array(backlog.deliveries.prefix(2))
    backlog.deliveries[0].needsVerification = nil
    var afterVerification: [UUID] = []
    try await BankSmsDrain.run(state: { backlog }) { batch in
      afterVerification += batch.commands
      for key in batch.commands {
        let index = backlog.deliveries.firstIndex { $0.key == key }!
        backlog.deliveries[index].pending = nil
      }
    }
    precondition(afterVerification == [authBlocked.key, waiting.key])
    print("Bank SMS native ledger fixtures passed: account opt-out, request bodies, receipt signs and replay keys")
  }
}
