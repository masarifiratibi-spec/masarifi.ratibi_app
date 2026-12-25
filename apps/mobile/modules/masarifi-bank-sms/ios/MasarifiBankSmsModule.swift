import ExpoModulesCore
import Foundation
import UIKit

private struct Setup: Decodable {
  let owner: String
  let session: String
  let publishableKey: String
  let generation: Int
  let revision: Int
  let title: String
  let savedNotificationBody: String?
  let notificationLocale: String?
  let accounts: [BankSmsTarget]
  let categories: [BankSmsTarget]
  let preferences: BankSmsPreferences?
  let rules: String?
  let refreshOnly: Bool?
}

public final class MasarifiBankSmsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("MasarifiBankSms")
    Events("onVerificationChanged", "onReceiptSaved", "onOutcomeChanged")

    AsyncFunction("takeForegroundNotice") { (owner: String, session: String, identifier: String, promise: Promise) in
      Task { @MainActor in
        promise.resolve(BankSmsService.shared.takeForegroundNotice(owner: owner, session: session, identifier: identifier))
      }
    }

    AsyncFunction("revision") { (promise: Promise) in
      Task { @MainActor in promise.resolve(BankSmsService.shared.revision) }
    }

    AsyncFunction("copyText") { (text: String, promise: Promise) in
      Task { @MainActor in
        UIPasteboard.general.string = text
        promise.resolve()
      }
    }

    AsyncFunction("enable") { (json: String, promise: Promise) in
      Task { @MainActor in
        do {
          let setup = try JSONDecoder().decode(Setup.self, from: Data(json.utf8))
          try await BankSmsService.shared.configure(owner: setup.owner, session: setup.session,
            publishableKey: setup.publishableKey, generation: setup.generation, revision: setup.revision, title: setup.title,
            savedNotificationBody: setup.savedNotificationBody, notificationLocale: setup.notificationLocale,
            accounts: setup.accounts, categories: setup.categories, preferences: setup.preferences,
            rules: setup.rules, refreshOnly: setup.refreshOnly == true)
          promise.resolve()
        } catch { promise.reject("BANK_SMS_SETUP", "Bank SMS setup is unavailable.") }
      }
    }

    AsyncFunction("status") { (owner: String, session: String, promise: Promise) in
      Task { @MainActor in
        do { promise.resolve(try BankSmsService.shared.status(owner: owner, session: session)) }
        catch { promise.reject("BANK_SMS_STATUS", "Bank SMS status is unavailable.") }
      }
    }

    AsyncFunction("statusSummary") { (owner: String, session: String, promise: Promise) in
      Task { @MainActor in
        do { promise.resolve(try BankSmsService.shared.status(owner: owner, session: session, includeConfiguration: false)) }
        catch { promise.reject("BANK_SMS_STATUS", "Bank SMS status is unavailable.") }
      }
    }

    AsyncFunction("resumeSession") { (owner: String, session: String, generation: Int, promise: Promise) in
      Task { @MainActor in
        do {
          try await BankSmsService.shared.resumeSession(owner: owner, session: session, generation: generation)
          promise.resolve()
        } catch { promise.reject("BANK_SMS_SESSION", "Could not resume the current account.") }
      }
    }

    AsyncFunction("updateLocalItem") { (owner: String, session: String, key: String, dismiss: Bool, promise: Promise) in
      Task { @MainActor in
        do {
          try await BankSmsService.shared.updateLocalItem(owner: owner, session: session, key: key, dismiss: dismiss)
          promise.resolve()
        } catch { promise.reject("BANK_SMS_ITEM", "Could not update this item.") }
      }
    }

    AsyncFunction("resolveLocalItem") { (owner: String, session: String, key: String, meaning: String, promise: Promise) in
      Task { @MainActor in
        do {
          try await BankSmsService.shared.resolveLocalItem(owner: owner, session: session, key: key, meaning: meaning)
          promise.resolve()
        } catch { promise.reject("BANK_SMS_ITEM", "Could not save this item.") }
      }
    }

    AsyncFunction("setTest") { (owner: String, session: String, enabled: Bool, promise: Promise) in
      Task { @MainActor in
        do {
          try BankSmsService.shared.setTest(owner: owner, session: session, enabled: enabled)
          promise.resolve()
        } catch { promise.reject("BANK_SMS_TEST", "Could not change the test.") }
      }
    }

    AsyncFunction("explain") { (owner: String, session: String, text: String, promise: Promise) in
      Task { @MainActor in
        do { promise.resolve(try BankSmsService.shared.explain(owner: owner, session: session, text: text)) }
        catch { promise.reject("BANK_SMS_EXPLAIN", "Could not read this message.") }
      }
    }

    AsyncFunction("forgetWord") { (owner: String, session: String, phrase: String, promise: Promise) in
      Task { @MainActor in
        do {
          try BankSmsService.shared.forgetWord(owner: owner, session: session, phrase: phrase)
          promise.resolve()
        } catch { promise.reject("BANK_SMS_WORD", "Could not remove this word.") }
      }
    }

    AsyncFunction("retryVerified") { (owner: String, session: String, epoch: String, promise: Promise) in
      Task { @MainActor in
        do {
          try await BankSmsService.shared.retryVerified(owner: owner, session: session, epoch: epoch)
          promise.resolve()
        } catch { promise.reject("BANK_SMS_VERIFY", "The bank message could not be retried.") }
      }
    }

    AsyncFunction("updateNotificationLocale") { (owner: String, session: String, locale: String, showsDetails: Bool, promise: Promise) in
      Task { @MainActor in
        do {
          try await BankSmsService.shared.updateNotificationLocale(owner: owner, session: session, locale: locale, showsDetails: showsDetails)
          promise.resolve()
        } catch { promise.reject("BANK_SMS_LOCALE", "Save notice language could not be updated.") }
      }
    }

    AsyncFunction("disable") { (owner: String, erase: Bool, promise: Promise) in
      Task { @MainActor in
        do {
          try BankSmsService.shared.disable(owner: owner, erase: erase)
          promise.resolve()
        } catch { promise.reject("BANK_SMS_DISABLE", "Bank SMS could not be disabled.") }
      }
    }

    OnCreate {
      Task { @MainActor [weak self] in
        BankSmsService.shared.verificationChanged = { [weak self] in self?.sendEvent("onVerificationChanged") }
        BankSmsService.shared.receiptSaved = { [weak self] in self?.sendEvent("onReceiptSaved") }
        BankSmsService.shared.outcomeChanged = { [weak self] in self?.sendEvent("onOutcomeChanged") }
        await BankSmsService.shared.retry()
      }
    }
    OnAppEntersForeground {
      Task { @MainActor in await BankSmsService.shared.retry() }
    }
  }
}
