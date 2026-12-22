package dev.kyu.karasu

// Hand-written; `tauri android init` will not recreate it, restore from git.

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.util.Log
import android.webkit.WebSettings
import androidx.appcompat.app.AlertDialog
import androidx.webkit.WebViewCompat

/** Says why the screens are blank or broken on an old WebView; native, because the page itself may not run there. */
object WebViewFloor {
  /** The oldest Chrome engine Tailwind's stylesheet is written for; the README names the same number. */
  private const val NEEDED = 111

  /** From the user agent, since a vendor's own WebView counts its package versions differently. */
  private fun installed(activity: Activity): Int? =
    Regex("""Chrome/(\d+)""").find(WebSettings.getDefaultUserAgent(activity))?.groupValues?.get(1)?.toIntOrNull()

  fun check(activity: Activity) {
    try {
      val version = installed(activity) ?: return
      if (version >= NEEDED) return
      val text = activity.getString(R.string.webview_old_body)
        .replace("{{installed}}", version.toString())
        .replace("{{needed}}", NEEDED.toString())
      AlertDialog.Builder(activity)
        .setTitle(R.string.webview_old_title)
        .setMessage(text)
        .setPositiveButton(R.string.webview_old_update) { _, _ -> openStore(activity) }
        .setNegativeButton(android.R.string.cancel, null)
        .show()
    } catch (t: Throwable) {
      // A failed look at the version must never keep Karasu from starting.
      Log.w("KarasuWebView", "version check failed", t)
    }
  }

  private fun openStore(activity: Activity) {
    val name = WebViewCompat.getCurrentWebViewPackage(activity)?.packageName ?: "com.google.android.webview"
    for (address in listOf("market://details?id=$name", "https://play.google.com/store/apps/details?id=$name")) {
      try {
        activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(address)))
        return
      } catch (t: Throwable) {
        Log.w("KarasuWebView", "nothing opens $address", t)
      }
    }
  }
}
