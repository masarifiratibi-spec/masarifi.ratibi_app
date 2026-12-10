package com.masarifi.smsinbox

import org.junit.Assert.*
import org.junit.Test

class SmsInboxPageTest {
  @Test fun ownerConsentClampsOldCursorsAndPreservesTheExactActivationRowBoundary() {
    val state=org.json.JSONObject().put("smsActivatedAt",100L).put("smsActivationId","42")
    assertEquals(100L to "42",trackingSmsBoundary(state,0L,"0"))
    assertEquals(100L to "42",trackingSmsBoundary(state,100L,"41"))
    assertEquals(100L to "43",trackingSmsBoundary(state,100L,"43"))
    assertEquals(101L to "0",trackingSmsBoundary(state,101L,"0"))
    assertEquals(100L to "999999999999999999",trackingSmsBoundary(state,100L,"999999999999999999"))
  }
  @Test fun scanningCannotExposePreConsentRowsEvenWhenTheProviderReturnsThem() {
    val rows=listOf(SmsInboxRow("1","BANK","Purchase SAR1",99),
      SmsInboxRow("41","BANK","Purchase SAR1",100),SmsInboxRow("42","BANK","Purchase SAR1",100),
      SmsInboxRow("43","BANK","Purchase SAR2",100))
    val page=scanFinancialSmsPage(rows.iterator(),100,"42",100,200) { true }
    assertEquals(listOf("43"),(page["messages"] as List<*>).map {(it as Map<*,*>)["id"]})
    assertEquals(mapOf("receivedAt" to 100L,"id" to "43"),page["lastScanned"])
  }
  @Test fun blankRowsDoNotAbortFinancialRowsAtTheSameTimestamp() {
    val rows=listOf(SmsInboxRow("1","BANK","Purchase SAR1",100),
      SmsInboxRow("2","BANK","",100),SmsInboxRow("3","BANK","Purchase SAR2",100))
    val page=scanFinancialSmsPage(rows.iterator(),0,"0",100,200) { true }
    assertEquals(2,(page["messages"] as List<*>).size)
    assertEquals(mapOf("receivedAt" to 100L,"id" to "3"),page["lastScanned"])
    assertEquals(false,page["hasMore"])
  }
  @Test fun emptyFilteredPageStillReturnsScannedProgressAndContinuation() {
    val rows=(1..1001).map { SmsInboxRow(it.toString(),"OTHER","nonfinancial",it.toLong()) }
    val page=scanFinancialSmsPage(rows.iterator(),0,"0",100,2000) { false }
    assertEquals(emptyList<Any>(),page["messages"])
    assertEquals(mapOf("receivedAt" to 1000L,"id" to "1000"),page["lastScanned"])
    assertEquals(true,page["hasMore"])
    assertEquals(1000,page["scanned"])
  }
  @Test fun financialLimitDoesNotAdvanceBeyondTheLastExaminedRow() {
    val rows=(1..3).map { SmsInboxRow(it.toString(),"BANK","Purchase SAR1",100) }
    val page=scanFinancialSmsPage(rows.iterator(),100,"0",2,200) { true }
    assertEquals(mapOf("receivedAt" to 100L,"id" to "2"),page["lastScanned"])
    assertEquals(true,page["hasMore"])
  }
  @Test fun historicalWindowEndsAtTheConsentBoundaryAndReachesBackAtMostSixMonths() {
    val day=24L*60*60*1000
    val activatedAt=200L*day
    val state=org.json.JSONObject().put("smsActivatedAt",activatedAt).put("smsActivationId","42")
    val earliest=activatedAt-186L*day
    assertEquals(HistoricalSmsWindow(earliest,"0",activatedAt,"42"),historicalSmsWindow(state,0L,"0",activatedAt+day))
    assertEquals(HistoricalSmsWindow(activatedAt-90L*day,"7",activatedAt,"42"),
      historicalSmsWindow(state,activatedAt-90L*day,"7",activatedAt+day))
  }
}
