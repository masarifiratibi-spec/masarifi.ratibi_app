package com.masarifi.notifications

import android.app.Activity
import android.app.ActivityManager
import android.content.Intent
import android.os.Bundle

/** Hand the current system notification tap to the app even when Android restores an old task. */
class NotificationLaunchActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val main = Intent().setClassName(this, packageName + ".MainActivity")
    main.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    if (intent.hasExtra("google.message_id")) {
      // A task can survive the process that owned it. Android may then restore
      // its previous launch extras before delivering this tap to React.
      val manager = getSystemService(ACTIVITY_SERVICE) as ActivityManager
      if (manager.runningAppProcesses?.none { it.processName == packageName } == true) {
        main.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK)
      }
      main.action = "com.masarifi.OPEN_NOTIFICATION"
      intent.extras?.let { main.putExtras(it) }
    } else {
      main.action = Intent.ACTION_MAIN
      main.addCategory(Intent.CATEGORY_LAUNCHER)
    }
    startActivity(main)
    finish()
  }
}
