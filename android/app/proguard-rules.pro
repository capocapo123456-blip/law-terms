# Keep AndroidTTS JavascriptInterface methods for WebView bridge
-keepclassmembers class com.legalglossary.app.MainActivity$AndroidTtsBridge {
    @android.webkit.JavascriptInterface <methods>;
}
