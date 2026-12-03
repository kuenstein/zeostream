package site.banricana.zeostream

import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.os.Message
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONObject

class MainActivity : AppCompatActivity() {

    private lateinit var rootContainer: FrameLayout
    private lateinit var webView: WebView
    private var customView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private var pendingAuthPayload: String? = null

    private val allowedTopHosts: Set<String> by lazy {
        val configuredHost = Uri.parse(BuildConfig.APP_URL).host?.lowercase() ?: ""
        setOf(
            configuredHost,
            "banricana.site",
            "www.banricana.site",
            "accounts.google.com",
            "apis.google.com",
            "firebaseapp.com",
            "web.app",
            "gstatic.com",
            "googleusercontent.com"
        ).filter { it.isNotBlank() }.toSet()
    }

    private fun isAllowedTopHost(host: String): Boolean {
        if (host.isBlank()) return false
        return allowedTopHosts.any { allowed ->
            host == allowed || host.endsWith(".$allowed")
        }
    }

    private fun openInChromeBrowser(urlString: String) {
        val uri = runCatching { Uri.parse(urlString) }.getOrNull() ?: return
        val scheme = uri.scheme?.lowercase() ?: ""
        val host = uri.host?.lowercase() ?: ""
        if ((scheme != "https" && scheme != "http") || !isAllowedTopHost(host)) return

        runOnUiThread {
            try {
                val colorParams = CustomTabColorSchemeParams.Builder()
                    .setToolbarColor(Color.parseColor("#0B0A08"))
                    .setNavigationBarColor(Color.parseColor("#0B0A08"))
                    .build()
                val customTabsIntent = CustomTabsIntent.Builder()
                    .setDefaultColorSchemeParams(colorParams)
                    .setShowTitle(true)
                    .build()
                customTabsIntent.launchUrl(this, uri)
            } catch (_: Exception) {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, uri))
                } catch (_: Exception) {
                    // Ignore if no external browser is available
                }
            }
        }
    }

    private fun deliverAuthPayload(payloadJson: String) {
        val script = """
            (function() {
              var payload = $payloadJson;
              window.__ZEO_ANDROID_AUTH_PAYLOAD__ = payload;
              window.dispatchEvent(new CustomEvent('zeostream-android-auth', { detail: payload }));
            })();
        """.trimIndent()
        webView.post {
            webView.evaluateJavascript(script, null)
        }
    }

    private fun handleAuthDeepLink(intent: Intent?) {
        val data = intent?.data ?: return
        if (data.scheme?.lowercase() != "zeostream" || data.host?.lowercase() != "auth") return

        // Parse fragment first (zeostream://auth#idToken=...&accessToken=...), then query fallback
        val rawParams = data.encodedFragment?.takeIf { it.isNotBlank() }
            ?: data.encodedQuery?.takeIf { it.isNotBlank() }
            ?: return

        val parsed = Uri.parse("https://auth.local/?$rawParams")
        val idToken = parsed.getQueryParameter("idToken") ?: ""
        val accessToken = parsed.getQueryParameter("accessToken") ?: ""
        val authError = parsed.getQueryParameter("error") ?: ""
        if (idToken.isBlank() && accessToken.isBlank() && authError.isBlank()) return

        val payloadJson = JSONObject().apply {
            put("idToken", idToken)
            put("accessToken", accessToken)
            put("error", authError)
        }.toString()

        pendingAuthPayload = payloadJson
        deliverAuthPayload(payloadJson)
    }

    private inner class ZeoStreamAndroidBridge {
        @JavascriptInterface
        fun openGoogleAuth(authUrl: String) {
            openInChromeBrowser(authUrl)
        }

        @JavascriptInterface
        fun clearPendingAuth() {
            pendingAuthPayload = null
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val bgColor = Color.parseColor("#0B0A08")
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }

        rootContainer = FrameLayout(this).apply {
            setBackgroundColor(bgColor)
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        webView = WebView(this).apply {
            setBackgroundColor(bgColor)
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        }

        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { view, insets ->
            val systemBars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            if (customView != null) {
                view.setPadding(0, 0, 0, 0)
            } else {
                view.setPadding(systemBars.left, systemBars.top, systemBars.right, systemBars.bottom)
            }
            insets
        }

        rootContainer.addView(webView)
        setContentView(rootContainer)

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = true
            builtInZoomControls = true
            displayZoomControls = false
            useWideViewPort = true
            loadWithOverviewMode = true
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = false
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            val cleanUa = userAgentString
                .replace("; wv", "")
                .replace("Version/4.0 ", "")
            userAgentString = "$cleanUa ZeoStreamAndroid/1.0"
        }

        webView.addJavascriptInterface(ZeoStreamAndroidBridge(), "ZeoStreamAndroid")

        webView.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                val pending = pendingAuthPayload
                if (!pending.isNullOrBlank()) {
                    deliverAuthPayload(pending)
                }
            }

            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val url = request?.url ?: return false
                val scheme = url.scheme?.lowercase() ?: ""
                val isMainFrame = request.isForMainFrame

                if (scheme != "http" && scheme != "https") {
                    if (!isMainFrame) {
                        return true
                    }
                    return try {
                        startActivity(Intent(Intent.ACTION_VIEW, url))
                        true
                    } catch (_: Exception) {
                        true
                    }
                }

                if (!isMainFrame) {
                    return false
                }

                val host = url.host?.lowercase() ?: ""
                val path = url.path?.lowercase() ?: ""
                // Route Google Sign-In pages and /android-auth cleanly to external Chrome browser
                if (host == "accounts.google.com" || host.endsWith(".accounts.google.com") || path == "/android-auth") {
                    val target = if (path == "/android-auth") url.toString() else "${BuildConfig.APP_URL.trimEnd('/')}/android-auth"
                    openInChromeBrowser(target)
                    return true
                }

                return if (isAllowedTopHost(host)) {
                    false
                } else {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, url))
                    } catch (_: Exception) {
                        // Ignore unresolvable external intents
                    }
                    true
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onCreateWindow(
                view: WebView?,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message?
            ): Boolean {
                if (!isUserGesture || resultMsg == null) return false
                val transport = resultMsg.obj as? WebView.WebViewTransport ?: return false
                val probe = WebView(this@MainActivity).apply {
                    webViewClient = object : WebViewClient() {
                        override fun shouldOverrideUrlLoading(
                            w: WebView?,
                            req: WebResourceRequest?
                        ): Boolean {
                            val target = req?.url
                            val host = target?.host?.lowercase() ?: ""
                            if (target != null && isAllowedTopHost(host)) {
                                if (host == "accounts.google.com" || target.path?.lowercase() == "/android-auth") {
                                    openInChromeBrowser("${BuildConfig.APP_URL.trimEnd('/')}/android-auth")
                                } else {
                                    webView.loadUrl(target.toString())
                                }
                            }
                            w?.destroy()
                            return true
                        }
                    }
                }
                transport.webView = probe
                resultMsg.sendToTarget()
                return true
            }

            override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                if (view == null) return
                if (customView != null) {
                    callback?.onCustomViewHidden()
                    return
                }
                customView = view
                customViewCallback = callback
                requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                WindowInsetsControllerCompat(window, window.decorView).apply {
                    hide(WindowInsetsCompat.Type.systemBars())
                    systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                }
                rootContainer.setPadding(0, 0, 0, 0)
                webView.visibility = View.GONE
                rootContainer.addView(
                    view,
                    FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.MATCH_PARENT,
                        FrameLayout.LayoutParams.MATCH_PARENT
                    )
                )
            }

            override fun onHideCustomView() {
                val existing = customView ?: return
                rootContainer.removeView(existing)
                customView = null
                customViewCallback?.onCustomViewHidden()
                customViewCallback = null
                requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                WindowInsetsControllerCompat(window, window.decorView)
                    .show(WindowInsetsCompat.Type.systemBars())
                ViewCompat.requestApplyInsets(rootContainer)
                webView.visibility = View.VISIBLE
            }
        }

        webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            try {
                val fileName = URLUtil.guessFileName(url, contentDisposition, mimeType)
                val request = DownloadManager.Request(Uri.parse(url)).apply {
                    setMimeType(mimeType)
                    addRequestHeader("User-Agent", userAgent)
                    setDescription("Downloading from ZeoStream")
                    setTitle(fileName)
                    setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
                }
                val dm = getSystemService(DOWNLOAD_SERVICE) as DownloadManager
                dm.enqueue(request)
            } catch (_: Exception) {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                } catch (_: Exception) {
                    // Ignore download fallback errors
                }
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (customView != null) {
                    webView.webChromeClient?.onHideCustomView()
                    return
                }
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
        } else {
            webView.loadUrl(BuildConfig.APP_URL)
        }

        handleAuthDeepLink(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleAuthDeepLink(intent)
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
    }

    override fun onPause() {
        webView.onPause()
        super.onPause()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }
}
