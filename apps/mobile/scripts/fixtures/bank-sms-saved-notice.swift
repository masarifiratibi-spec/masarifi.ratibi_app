import Foundation
import CoreText

@main struct SavedNoticeTests {
  static func main() {
    precondition(BankSmsSavedNotice.maskedBody(locale: "ar") == "عملية جديدة في مصاريفي")
    precondition(BankSmsSavedNotice.maskedBody(locale: "en") == "New transaction in Masarifi")
    let arabic = BankSmsSavedNotice.make(kind: "expense", amountMinor: 1726, currency: "SAR", scale: 2,
      locale: "ar", account: "QA Bank", category: "التسوق")!
    precondition(arabic.title == "\u{200f}دفع · \u{2066}17.26\u{00a0}SAR\u{2069}", arabic.title)
    precondition(arabic.body == "\u{200f}الحساب  \u{2068}QA Bank\u{2069}\n\u{200f}التصنيف  \u{2068}التسوق\u{2069}", arabic.body)
    // Exercise Apple's text renderer, not just the presence of direction marks.
    // In the reported defect SAR appeared to the left of 17.26 inside the Arabic title.
    let line = CTLineCreateWithAttributedString(NSAttributedString(string: arabic.title) as CFAttributedString)
    let title = arabic.title as NSString
    let amountX = CTLineGetOffsetForStringIndex(line, title.range(of: "17.26").location, nil)
    let currencyX = CTLineGetOffsetForStringIndex(line, title.range(of: "SAR").location, nil)
    let directionX = CTLineGetOffsetForStringIndex(line, title.range(of: "دفع").location, nil)
    precondition(amountX < currencyX && currencyX < directionX,
      "Arabic title must keep amount/currency LTR and the transaction direction on the right")
    let english = BankSmsSavedNotice.make(kind: "income", amountMinor: 550000, currency: "SAR", scale: 2,
      locale: "en", account: "QA Bank", category: "Salary")!
    precondition(english.title == "\u{200e}Deposit · \u{2066}5,500.00\u{00a0}SAR\u{2069}", english.title)
    precondition(english.body == "\u{200e}Account  \u{2068}QA Bank\u{2069}\n\u{200e}Category  \u{2068}Salary\u{2069}", english.body)
    let kwd = BankSmsSavedNotice.make(kind: "expense", amountMinor: 1234, currency: "KWD", scale: 3,
      locale: "en", account: "QA", category: "Shopping")!
    precondition(kwd.title == "\u{200e}Payment · \u{2066}1.234\u{00a0}KWD\u{2069}", kwd.title)
    let jpy = BankSmsSavedNotice.make(kind: "expense", amountMinor: 1234, currency: "JPY", scale: 0,
      locale: "en", account: "QA", category: "Shopping")!
    precondition(jpy.title == "\u{200e}Payment · \u{2066}1,234\u{00a0}JPY\u{2069}", jpy.title)
    let exact = BankSmsSavedNotice.make(kind: "expense", amountMinor: 9007199254740991, currency: "SAR", scale: 2,
      locale: "en", account: "QA", category: "Shopping")!
    precondition(exact.title == "\u{200e}Payment · \u{2066}90,071,992,547,409.91\u{00a0}SAR\u{2069}", exact.title)
    let bounded = BankSmsSavedNotice.make(kind: "expense", amountMinor: 1, currency: "SAR", scale: 2,
      locale: "en", account: "Bank\nSpoof\u{202e}", category: String(repeating: "X", count: 300))!
    precondition(bounded.body.count <= 240)
    precondition(bounded.body.contains("Bank Spoof\u{2069}"), bounded.body)
    precondition(!bounded.body.contains("\u{202e}"), bounded.body)

    let card = BankSmsSavedNotice.make(kind: "expense", amountMinor: 1, currency: "SAR", scale: 2,
      locale: "ar", account: "مدى", category: "التسوق", cardEnding: "4321", applePay: true, receivedAt: Date())!
    precondition(card.title.contains("Apple Pay") && card.body.contains("••4321"))
    precondition(card.body.contains(":") && card.body.split(separator: "\n").count == 2)
    let invalid = BankSmsSavedNotice.make(kind: "expense", amountMinor: 1, currency: "SAR", scale: 2,
      locale: "en", account: "Bank", category: "Shopping", cardEnding: "12345678")!
    precondition(!invalid.body.contains("12345678") && !invalid.title.contains("Apple Pay"))
    let transfer = BankSmsSavedNotice.make(kind: "transfer", amountMinor: 1921, currency: "SAR", scale: 2,
      locale: "ar", account: "QA Bank", category: "QA Cash")
    precondition(transfer?.title.contains("تحويل") == true)
    precondition(transfer?.body.contains("QA Cash") == true)
    let refund = BankSmsSavedNotice.make(kind: "refund", amountMinor: 250, currency: "SAR", scale: 2,
      locale: "en", account: "QA Bank", category: "")
    precondition(refund?.title.contains("Refund") == true)
    precondition(refund?.body.contains("QA Bank") == true)
    precondition(BankSmsSavedNotice.make(kind: "adjustment", amountMinor: 1, currency: "SAR", scale: 2,
      locale: "en", account: "QA", category: "Shopping") == nil)
    precondition(BankSmsSavedNotice.make(kind: "expense", amountMinor: 0, currency: "SAR", scale: 2,
      locale: "en", account: "QA", category: "Shopping") == nil)
    let held = BankSmsSavedNotice.held(amountMinor: 4550, currency: "SAR", scale: 2, locale: "ar", showsDetails: true)
    precondition(held.title == "\u{200f}محتاجة مراجعتك · \u{2066}45.50\u{00a0}SAR\u{2069}", held.title)
    let hidden = BankSmsSavedNotice.held(amountMinor: 4550, currency: "SAR", scale: 2, locale: "en", showsDetails: false)
    precondition(hidden.title.isEmpty && !hidden.body.contains("45") && !hidden.body.contains("SAR"))
    let unread = BankSmsSavedNotice.held(amountMinor: nil, currency: nil, scale: nil, locale: "ar", showsDetails: true)
    precondition(unread.title.isEmpty && !unread.body.isEmpty)
    for outcome in ["saved", "held", "skipped"] {
      let shown = BankSmsSavedNotice.test(outcome: outcome, amountMinor: 4550, currency: "SAR", scale: 2, locale: "en", showsDetails: true)
      precondition(shown.title.contains("45.50") && !shown.body.isEmpty)
      let masked = BankSmsSavedNotice.test(outcome: outcome, amountMinor: 4550, currency: "SAR", scale: 2, locale: "ar", showsDetails: false)
      precondition(masked.title.isEmpty && !masked.body.contains("45") && !masked.body.contains("SAR"))
    }
    print("Bank SMS native notice fixtures passed: Arabic/English, CoreText visual order, directions, scales, exact amount, labels, rejected input")
  }
}
