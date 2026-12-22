package com.masarifi.smsinbox

import org.junit.Assert.*
import org.junit.Test

class FinancialDiscoveryPolicyTest {
  @Test fun configuredKeywordsRetainUnknownBankMovementsForReviewOnly() {
    val config = org.json.JSONObject(javaClass.getResource("/financial-discovery-policy.json")!!.readText())
      .put("nominal", true).put("sourceAdmissionPolicy", "financial_content_v1")
      .put("custom", org.json.JSONArray().put(org.json.JSONObject().put("phrase", "mytxn"))
        .put(org.json.JSONObject().put("phrase", "otherbank")))
    val policy = FinancialDiscoveryPolicy.parse(config.toString())!!
    for (channel in listOf("android_sms", "android_notification")) {
      assertTrue(policy.isFinancial("MYTXN SAR 23.50", "unknown", channel))
      assertTrue(policy.isFinancial("otherbank SAR 23.50", "unknown", channel))
      assertFalse(policy.isFinancial("otherbank hello", "unknown", channel))
      assertFalse(policy.isFinancial("OTP 123456 MYTXN SAR 23.50", "unknown", channel))
      assertFalse(policy.isFinancial("Offer MYTXN SAR 23.50", "unknown", channel))
    }
  }

  @Test fun samsungLabelledReceiptsRespectThePublishedSourceAndOptOut() {
    val policy = policy()
    val wallet = "com.samsung.android.spay"
    val receipts = listOf(
      "Merchant: QA Market Card name: QA debit Status: Approved Amount: AED 34.00",
      "التاجر: متجر التجربة اسم البطاقة: بطاقة اختبار الحالة: تمت الموافقة المبلغ: ٣٤٫٠٠ درهم"
    )
    for (receipt in receipts) {
      assertTrue(policy.knownPackage(wallet))
      assertTrue(policy.isStrong(receipt, wallet))
      assertFalse(policy.isStrong(receipt, "example.wallet"))
      assertFalse(policy.isStrong(receipt, wallet, "android_sms"))
      assertFalse(policy.isStrong("OTP 123456 " + receipt, wallet))
      assertEquals(NotificationAdmission.DISCARD, notificationAdmission(
        wallet,"com.masarifi.mobile",true,emptySet(),setOf(wallet),policy,receipt))
    }
  }

  @Test fun samsungReceiptCanUseTheMerchantAsItsHeading() {
    val policy = policy()
    val wallet = "com.samsung.android.spay"
    val fields = "Date: 26/11/2026 5:24:30 pm Card name: QA Debit Mastercard Status: Approved Amount: AED 34.00"
    assertTrue(policy.isStrong("QA Market " + fields, wallet))
    // Any Samsung Pay amount is admitted; the shared parser never takes the wallet title as merchant.
    assertTrue(policy.isStrong("Samsung Wallet " + fields, wallet))
    assertFalse(policy.isStrong("QA Market " + fields, "example.other.wallet"))
    assertFalse(policy.isStrong("Recent transactions QA Market AED 34.00", wallet))
  }

  @Test fun samsungPayCardNotificationIsAdmittedAndRewardsAreNot() {
    val policy = policy()
    val wallet = "com.samsung.android.spay"
    val real = "ADCB Islamic Debit Mastercard\nAD COOP-SHAMKHA BR AED 58.14"
    assertTrue(policy.isStrong(real, wallet))
    assertTrue(policy.isStrong("بطاقة اختبار\nمتجر التجربة ٣٤٫٠٠ درهم", wallet))
    assertEquals(NotificationAdmission.DISCOVERED, notificationAdmission(
      wallet,"com.masarifi.mobile",true,emptySet(),emptySet(),policy,real))
    assertFalse(policy.isStrong(real, "example.wallet"))
    assertFalse(policy.isStrong(real, wallet, "android_sms"))
    for (text in listOf(
      "Samsung Rewards\nYou earned 5 points. Tap here to check your Samsung Rewards points.",
      "Samsung Rewards\nYou earned 5 points worth AED 0.50",
      "QA Debit\nQA Market AED 58.14 declined",
      "QA Debit\nYour OTP is 123456 for AED 58.14"
    )) assertFalse(text, policy.isStrong(text, wallet))
  }

  @Test fun nominalBalanceNoticesRequireMoneyAndRespectExclusions() {
    val nominal = FinancialDiscoveryPolicy.parse(org.json.JSONObject(javaClass.getResource("/financial-discovery-policy.json")!!.readText())
      .put("nominal",true).put("sourceAdmissionPolicy","financial_content_v1").toString())!!
    for (channel in listOf("android_sms", "android_notification")) {
      for (text in listOf("Avl limit: USD 17.95", "الرصيد المتاح: ١٧٫٩٥ ريال")) {
        assertTrue(nominal.isFinancial(text, "BANK", channel))
        assertFalse(nominal.isFinancial("OTP 123456 $text", "BANK", channel))
        assertFalse(nominal.isStrong(text, "BANK", channel))
      }
      assertFalse(nominal.isFinancial("Avl limit: 12 items", "BANK", channel))
    }
  }
  @Test fun cardRepaymentsReachTheSharedClassifierInBothChannels() {
    val policy = policy()
    for (channel in listOf("android_sms", "android_notification")) {
      listOf("Credit card bill payment SAR 100", "سداد فاتورة البطاقة بمبلغ SAR 100",
        "Credit card repayment SAR 100", "تسديد البطاقة SAR 100", "Repaid your credit card bill SAR 100",
        "Repaid my credit card balance SAR 100", "تسديد مستحقات بطاقتك SAR 100").forEach {
        assertTrue(it, policy.isFinancial(it, "BANK", channel))
        assertFalse(it, policy.isFinancial("OTP 123456 $it", "BANK", channel))
      }
    }
  }
  @Test fun abbreviatedAvailableBalanceIsNotPurchaseMoneyForDiscovery() {
    val policy=policy()
    assertFalse(policy.isStrong("Purchase. Avl. Bal. is AED 9000","BANK","android_sms"))
    assertTrue(policy.isStrong("Purchase AED 16.00. Avl. Bal. is AED 9000","BANK","android_sms"))
  }

  @Test fun reportClosureDiscoveryPreservesMerchantsAndRejectsOtpAndLimitOnlyAmounts() {
    val policy=policy()
    listOf("شراء 50 SAR من معرض النور","تم الشراء 50 SAR","Purchase KD 12.750","Purchase AED25 at Code Coffee").forEach {
      assertTrue(it,policy.isStrong(it,"BANK","android_sms"))
    }
    listOf("Use code 481920 for purchase AED250","Purchase. Avl Cr. Limit AED9000").forEach {
      assertFalse(it,policy.isStrong(it,"BANK","android_sms"))
    }
    listOf("im.thebot.messenger","com.imo.android.imoim").forEach {
      assertEquals(NotificationAdmission.DISCARD,notificationAdmission(it,"com.masarifi.mobile",true,setOf(it),emptySet(),policy,"Purchase SAR50"))
    }
  }
  @Test fun expandedCurrencyPhrasesRetainNativeMoneyEvidenceWithoutBypassingSafety() {
    val policy=policy()
    listOf("درهم اماراتي","درهم إماراتى","درهم اماراتى","دراهم إماراتية","دراهم اماراتية","د.إ","Dhs",
      "جنيه مصرى","جنية","جنية مصري","جنية مصرى","ج.م","L.E.","ريال سعودى","ر.س").forEach { alias ->
      listOf("Purchase $alias ١٢٫٥٠","Purchase ۱۲٫۵۰ $alias").forEach { text ->
        assertTrue(text,policy.isStrong(text,"example.synthetic.wallet"))
        listOf(" OTP 123456"," offer"," failed").forEach { suffix ->
          assertFalse(text+suffix,policy.isStrong(text+suffix,"example.synthetic.wallet"))
        }
      }
    }
  }
  @Test fun receiptNotificationsAreAdmittedFromAnyWalletWithoutBypassingSafety() {
    val content=FinancialDiscoveryPolicy.parse(org.json.JSONObject(javaClass.getResource("/financial-discovery-policy.json")!!.readText())
      .put("nominal",true).put("sourceAdmissionPolicy","financial_content_v1").toString())!!
    listOf("com.egyptianbanks.instapay","example.new.wallet").forEach { source ->
      assertEquals(NotificationAdmission.TRUSTED,notificationAdmission(source,"com.masarifi.mobile.dev",true,emptySet(),emptySet(),content,"You have received  1.00 EGP from example@wallet"))
      listOf(" OTP 123456"," offer"," failed").forEach { suffix ->
        assertEquals(NotificationAdmission.DISCARD,notificationAdmission(source,"com.masarifi.mobile.dev",true,emptySet(),emptySet(),content,"You have received 1.00 EGP from example@wallet"+suffix))
      }
    }
  }
  @Test fun financialTextAcceptsUnicodeWhitespaceUsedByAndroidNotifications() {
    val content=FinancialDiscoveryPolicy.parse(org.json.JSONObject(javaClass.getResource("/financial-discovery-policy.json")!!.readText())
      .put("nominal",true).put("sourceAdmissionPolicy","financial_content_v1").toString())!!
    listOf(" ","\t\n","\u0085","\u00a0","\u2009","\u2028").forEach { space ->
      assertEquals(NotificationAdmission.TRUSTED,notificationAdmission("example.synthetic.wallet","com.masarifi.mobile.dev",true,emptySet(),emptySet(),content,"Paid${space}SAR1"))
      assertEquals(NotificationAdmission.DISCARD,notificationAdmission("example.synthetic.wallet","com.masarifi.mobile.dev",true,emptySet(),emptySet(),content,"Paid${space}SAR1 failed"))
    }
  }
  @Test fun additionalChatPackagesCannotEnterContentAdmission() {
    val content=FinancialDiscoveryPolicy.parse(org.json.JSONObject(javaClass.getResource("/financial-discovery-policy.json")!!.readText()).put("nominal",true).put("sourceAdmissionPolicy","financial_content_v1").toString())!!
    listOf("org.thoughtcrime.securesms","com.viber.voip","com.Slack","com.microsoft.teams").forEach { source ->
      assertEquals(source,NotificationAdmission.DISCARD,notificationAdmission(source,"com.masarifi.mobile.dev",true,emptySet(),emptySet(),content,"Paid SAR2"))
    }
    assertEquals(NotificationAdmission.DISCARD,notificationAdmission("example.unlisted.chat","com.masarifi.mobile.dev",true,emptySet(),emptySet(),content,"Paid SAR2",true))
  }
  @Test fun scopedContentPolicyAdmitsUnknownFinancialAppsButStillExcludesChatsAndFailures() {
    val raw=org.json.JSONObject(javaClass.getResource("/financial-discovery-policy.json")!!.readText())
      .put("nominal",true).put("sourceAdmissionPolicy","financial_content_v1").toString()
    val content=FinancialDiscoveryPolicy.parse(raw)!!
    assertEquals(NotificationAdmission.TRUSTED,notificationAdmission("example.new.wallet","com.masarifi.mobile.dev",true,emptySet(),emptySet(),content,"Purchase SAR2"))
    assertEquals(NotificationAdmission.DISCARD,notificationAdmission("com.whatsapp","com.masarifi.mobile.dev",true,emptySet(),emptySet(),content,"Purchase SAR2"))
    assertEquals(NotificationAdmission.DISCARD,notificationAdmission("example.new.wallet","com.masarifi.mobile.dev",true,emptySet(),emptySet(),content,"Purchase SAR2 failed"))
    assertEquals(NotificationAdmission.DISCARD,notificationAdmission("example.new.wallet","com.masarifi.mobile.dev",true,emptySet(),setOf("example.new.wallet"),content,"Purchase SAR2"))
  }
  @Test fun chatPackagesNeverReachRetentionEvenWhenTrusted() {
    assertEquals(NotificationAdmission.DISCARD,notificationAdmission("com.whatsapp","com.masarifi.mobile.dev",true,setOf("com.whatsapp"),emptySet(),policy(),"Purchase SAR50"))
  }
  private fun policy(): FinancialDiscoveryPolicy = FinancialDiscoveryPolicy.parse(
    javaClass.getResource("/financial-discovery-policy.json")!!.readText()
  )!!

  @Test fun ArabicEnglishMixedFinancialMoneyPassesWhileWeakContentIsDiscarded() {
    val policy=policy()
    listOf("Purchase SAR 12.50","شراء عبر نقاط بيع مبلغ ١٢٫٥٠ ريال","تم purchase بمبلغ AED۱۲٫۵۰",
      "MyBank alert transaction EGP 5","Purchase SAR 5 pending").forEach {
      assertTrue(it,policy.isStrong(it,"com.unknown.bank"))
    }
    listOf("Hello EGP 5","MyBank alert EGP 5","Purchase. Available Balance SAR 500",
      "OTP 123456 purchase EGP 5","Payment EGP 5 declined","Payment EGP 5 failed",
      "Offer Purchase AED 10 discount","Purchase SAR 0").forEach {
      assertFalse(it,policy.isStrong(it,"com.unknown.bank"))
    }
  }
  @Test fun ExplicitBlockSelfConsentAndInvalidPolicyDiscardBeforeRetention() {
    val policy=policy()
    val decide={pkg:String,enabled:Boolean -> notificationAdmission(pkg,"com.masarifi.mobile.dev",enabled,
      setOf("com.trusted.bank"),setOf("com.blocked.bank"),policy,"Purchase SAR 5")}
    assertEquals(NotificationAdmission.DISCOVERED,decide("com.unknown.bank",true))
    assertEquals(NotificationAdmission.TRUSTED,decide("com.trusted.bank",true))
    assertEquals(NotificationAdmission.DISCARD,decide("com.blocked.bank",true))
    assertEquals(NotificationAdmission.DISCARD,decide("com.masarifi.mobile.dev",true))
    assertEquals(NotificationAdmission.DISCARD,decide("com.unknown.bank",false))
    assertNull(FinancialDiscoveryPolicy.parse("{}"))
    assertEquals(NotificationAdmission.DISCARD,notificationAdmission("com.unknown.bank","com.masarifi.mobile.dev",
      true,emptySet(),emptySet(),null,"Purchase SAR 5"))
  }
  @Test fun IrrelevantUnknownTextNeverReachesPersistenceOrBackgroundWork() {
    var writes=0
    var wakes=0
    val record=CapturedNotification("irrelevant","com.unknown.bank","Chat","Hello EGP5",1)
    assertFalse(retainAdmittedNotification(record,NotificationAdmission.DISCARD,{writes++},{wakes++}))
    assertEquals(0,writes)
    assertEquals(0,wakes)
    assertTrue(retainAdmittedNotification(record.copy(text="Purchase EGP5"),NotificationAdmission.DISCOVERED,
      {assertTrue(it.discovered);writes++},{wakes++}))
    assertEquals(1,writes)
    assertEquals(1,wakes)
  }
  @Test fun TrustDoesNotOverridePrivacyExclusionsOrLifecycleAndMissingPolicyFailsClosed() {
    listOf("OTP 123456 purchase EGP5","Purchase SAR5 failed","Special offer purchase SAR5").forEach { text ->
      assertEquals(text,NotificationAdmission.DISCARD,notificationAdmission("com.trusted.bank","com.masarifi.mobile.dev",
        true,setOf("com.trusted.bank"),emptySet(),policy(),text))
    }
    assertEquals(NotificationAdmission.DISCARD,notificationAdmission("com.trusted.bank","com.masarifi.mobile.dev",
      true,setOf("com.trusted.bank"),emptySet(),null,"Purchase SAR5"))
    assertEquals(NotificationAdmission.TRUSTED,notificationAdmission("com.trusted.bank","com.masarifi.mobile.dev",
      true,setOf("com.trusted.bank"),emptySet(),policy(),"Purchase amount missing"))
  }
}
