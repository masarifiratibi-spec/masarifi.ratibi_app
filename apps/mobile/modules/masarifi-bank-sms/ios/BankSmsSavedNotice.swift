import Foundation

struct BankSmsSavedNotice {
  let title: String
  let body: String

  static func maskedBody(locale: String) -> String {
    locale == "ar" ? "عملية جديدة في مصاريفي" : "New transaction in Masarifi"
  }

  // The amount appears only when the owner allows details in notifications.
  static func held(amountMinor: Int64?, currency: String?, scale: Int?, locale: String, showsDetails: Bool) -> Self {
    let arabic = locale == "ar"
    guard showsDetails, let amountMinor, let currency, let scale,
          let money = formatted(amountMinor, currency: currency, scale: scale, arabic: arabic) else {
      return Self(title: "", body: arabic ? "رسالة بنك محتاجة مراجعتك في مصاريفي" : "A bank message needs your review in Masarifi")
    }
    return Self(title: (arabic ? "\u{200f}محتاجة مراجعتك · " : "\u{200e}Needs your review · ") + money,
                body: arabic ? "لم نسجل هذه العملية بعد. اضغط لتحدد نوعها." : "This payment is not saved yet. Tap to choose what it is.")
  }

  static func test(outcome: String, amountMinor: Int64?, currency: String?, scale: Int?, locale: String, showsDetails: Bool) -> Self {
    let arabic = locale == "ar"
    guard showsDetails else {
      return Self(title: "", body: arabic ? "وصلت رسالة التجربة. افتح مصاريفي لتشوف النتيجة." : "The test message arrived. Open Masarifi to see the result.")
    }
    var title = arabic ? "\u{200f}وصلت رسالة التجربة" : "\u{200e}Test message arrived"
    if let amountMinor, let currency, let scale,
       let money = formatted(amountMinor, currency: currency, scale: scale, arabic: arabic) { title += " · " + money }
    let body: String
    switch outcome {
    case "saved": body = arabic ? "رسالة زي دي هتتسجّل تلقائيًا. لم نحفظ شيئًا في التجربة." : "A message like this is saved automatically. Nothing was saved during the test."
    case "held": body = arabic ? "رسالة زي دي هتستنى مراجعتك. لم نحفظ شيئًا في التجربة." : "A message like this waits for your review. Nothing was saved during the test."
    default: body = arabic ? "رسالة زي دي مش هتتسجّل. افتح مصاريفي لتعرف السبب." : "A message like this is not saved. Open Masarifi to see why."
    }
    return Self(title: title, body: body)
  }

  private static func formatted(_ amountMinor: Int64, currency: String, scale: Int, arabic: Bool) -> String? {
    guard amountMinor > 0, amountMinor <= 9_007_199_254_740_991, (0...4).contains(scale),
          currency.range(of: "^[A-Z]{3}$", options: .regularExpression) != nil else { return nil }
    let formatter = NumberFormatter()
    formatter.locale = numberLocale(arabic: arabic)
    formatter.numberStyle = .decimal
    formatter.minimumFractionDigits = 0
    formatter.maximumFractionDigits = 0
    let divisor = (0..<scale).reduce(Int64(1)) { value, _ in value * 10 }
    guard let whole = formatter.string(from: NSNumber(value: amountMinor / divisor)) else { return nil }
    // Match the app's exact minor-unit formatter; avoid a Double conversion of money.
    let fraction = String(amountMinor % divisor)
    let number = scale == 0 ? whole : whole + (formatter.decimalSeparator ?? ".") +
      String(repeating: "0", count: max(0, scale - fraction.count)) + fraction
    return "\u{2066}\(number)\u{00a0}\(currency)\u{2069}"
  }

  private static func numberLocale(arabic: Bool) -> Locale {
    Locale(identifier: arabic ? "ar_SA@numbers=latn" : "en_US")
  }

  static func make(kind: String, amountMinor: Int64, currency: String, scale: Int,
                   locale: String, account: String, category: String,
                   cardEnding: String? = nil, applePay: Bool = false, receivedAt: Date? = nil) -> Self? {
    let arabic = locale == "ar"
    // Notification text has no view-level writing-direction prop. Set each
    // paragraph's base direction and isolate the Latin amount/currency together.
    guard ["income", "expense", "transfer", "refund", "reversal"].contains(kind),
          let money = formatted(amountMinor, currency: currency, scale: scale, arabic: arabic) else { return nil }
    let direction: String
    switch kind {
    case "transfer": direction = arabic ? "تحويل" : "Transfer"
    case "refund": direction = arabic ? "استرداد" : "Refund"
    case "reversal": direction = arabic ? "عكس عملية" : "Reversal"
    case "income": direction = arabic ? "إيداع" : "Deposit"
    default: direction = arabic ? "دفع" : "Payment"
    }
    let paragraph = arabic ? "\u{200f}" : "\u{200e}"
    let method = applePay ? " · \u{2066}Apple Pay\u{2069}" : ""
    let accountLabel = kind == "transfer" ? (arabic ? "من" : "From") : (arabic ? "الحساب" : "Account")
    let detailLabel = kind == "transfer" ? (arabic ? "إلى" : "To") : (arabic ? "التصنيف" : "Category")
    func row(_ heading: String, _ value: String) -> String {
      let clean = label(value)
      return clean.isEmpty ? "" : "\(paragraph)\(heading)  \u{2068}\(clean)\u{2069}"
    }
    var source = row(accountLabel, account)
    if let digits = cardEnding, digits.count == 4,
       digits.allSatisfy({ $0.isASCII && $0.isNumber }), !source.isEmpty {
      source += "  \u{2066}••\(digits)\u{2069}"
    }
    var detail = row(detailLabel, category)
    if let date = receivedAt {
      let clock = DateFormatter()
      clock.locale = numberLocale(arabic: arabic)
      clock.dateFormat = "h:mm a"
      detail += (detail.isEmpty ? paragraph : "  ·  ") + "\u{2068}\(clock.string(from: date))\u{2069}"
    }
    let body = [source, detail].filter { !$0.isEmpty }.joined(separator: "\n")
    return Self(title: "\(paragraph)\(direction) · \(money)\(method)", body: body)
  }

  private static func label(_ value: String) -> String {
    let plain = value.unicodeScalars.filter {
      ![0x061c, 0x200e, 0x200f].contains($0.value) &&
        !(0x202a...0x202e).contains($0.value) && !(0x2066...0x2069).contains($0.value)
    }.map { String($0) }.joined()
    return String(plain.split(whereSeparator: { $0.isWhitespace || $0.isNewline }).joined(separator: " ").prefix(28))
  }
}
