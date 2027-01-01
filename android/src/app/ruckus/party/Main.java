package app.ruckus.party;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

/** Shows the Ruckus website as a full app. The games update with the website, so this file rarely changes. */
public class Main extends Activity {
  static final String HOST = "ruckus-41v6.onrender.com", HOME = "https://" + HOST + "/";
  /** Closes a box, leaves a game or goes back to the list. Answers "exit" when there is nothing left to go back to. */
  static final String BACK = "(()=>{const v=i=>{const e=document.getElementById(i);return e&&!e.hidden?e:null},d=document.querySelector('dialog[open]');"
      + "if(d){if(d.id!='tube'||!document.getElementById('tuskip').disabled)d.close();return ''}"
      + "if(v('playing')){v('quit')?.click();return ''}"
      + "for(const[s,b]of[['setup','sback'],['room','rgo'],['join','jback'],['shop','shopback']])if(v(s)){document.getElementById(b).click();return ''}return 'exit'})()";
  WebView web;
  View cover;
  TextView note;
  ProgressBar spin;
  Button retry;
  boolean failed;
  PermissionRequest mic;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    FrameLayout root = new FrameLayout(this);
    web = new WebView(this);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setTextZoom(100);
    s.setUserAgentString(s.getUserAgentString() + " RuckusApp/1");
    web.setBackgroundColor(0xfff6f6f8);
    web.setWebViewClient(new Pages());
    web.setWebChromeClient(new Asks());
    root.addView(web, new FrameLayout.LayoutParams(-1, -1));
    root.addView(cover = cover(), new FrameLayout.LayoutParams(-1, -1));
    setContentView(root);
    if (state == null || web.restoreState(state) == null) web.loadUrl(HOME);
  }

  /** The dice, shown while the site wakes up or when there is no internet. */
  View cover() {
    float dp = getResources().getDisplayMetrics().density;
    LinearLayout l = new LinearLayout(this);
    l.setOrientation(LinearLayout.VERTICAL);
    l.setGravity(Gravity.CENTER);
    l.setBackgroundColor(0xfff6f6f8);
    l.setClickable(true);
    int pad = (int) (28 * dp);
    l.setPadding(pad, pad, pad, pad);
    ImageView i = new ImageView(this);
    i.setImageResource(R.mipmap.icon_plain);
    l.addView(i, new LinearLayout.LayoutParams((int) (150 * dp), (int) (150 * dp)));
    note = new TextView(this);
    note.setTextSize(18);
    note.setTextColor(0xff17181c);
    note.setGravity(Gravity.CENTER);
    note.setPadding(0, pad, 0, pad / 2);
    note.setText("Setting up the games...");
    l.addView(note);
    spin = new ProgressBar(this);
    l.addView(spin, new LinearLayout.LayoutParams((int) (44 * dp), (int) (44 * dp)));
    retry = new Button(this);
    retry.setText("Try again");
    retry.setVisibility(View.GONE);
    retry.setOnClickListener(v -> { failed = false; waiting(true); web.loadUrl(HOME); });
    l.addView(retry, new LinearLayout.LayoutParams(-2, -2));
    return l;
  }

  void waiting(boolean on) {
    cover.setVisibility(View.VISIBLE);
    note.setText(on ? "Setting up the games..." : "No internet. Connect and try again.");
    spin.setVisibility(on ? View.VISIBLE : View.GONE);
    retry.setVisibility(on ? View.GONE : View.VISIBLE);
  }

  static boolean ours(Uri u) { return u != null && "https".equals(u.getScheme()) && HOST.equals(u.getHost()); }

  static boolean stripe(Uri u) { return u != null && "https".equals(u.getScheme()) && u.getHost() != null && u.getHost().endsWith(".stripe.com"); }

  class Pages extends WebViewClient {
    /** Ruckus and the payment page stay in the app. A bank check can follow from the payment page. Everything else opens outside. */
    @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
      if (!r.isForMainFrame()) return false;
      Uri to = r.getUrl(), at = v.getUrl() == null ? null : Uri.parse(v.getUrl());
      if (ours(to) || stripe(to)) return false;
      if ("https".equals(to.getScheme()) && at != null && !ours(at)) return false;
      if ("https".equals(to.getScheme()) || "mailto".equals(to.getScheme())) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, to)); } catch (ActivityNotFoundException e) { /* nothing can open it */ }
      }
      return true;
    }

    @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
      if (r.isForMainFrame()) { failed = true; waiting(false); }
    }

    @Override public void onPageCommitVisible(WebView v, String url) { if (!failed) cover.setVisibility(View.GONE); }
  }

  class Asks extends WebChromeClient {
    /** Only our own page may use the microphone (Backwards Talk), and only after the person allows it. */
    @Override public void onPermissionRequest(PermissionRequest r) {
      runOnUiThread(() -> {
        boolean sound = r.getResources().length == 1 && PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r.getResources()[0]);
        if (!sound || !ours(r.getOrigin())) { r.deny(); return; }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) { r.grant(r.getResources()); return; }
        if (mic != null) mic.deny();
        mic = r;
        requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, 1);
      });
    }
  }

  @Override public void onRequestPermissionsResult(int code, String[] names, int[] got) {
    if (mic == null) return;
    if (got.length > 0 && got[0] == PackageManager.PERMISSION_GRANTED) mic.grant(mic.getResources()); else mic.deny();
    mic = null;
  }

  @Override public void onBackPressed() {
    String at = web.getUrl();
    if (cover.getVisibility() == View.VISIBLE || at == null) { finish(); return; }
    if (!ours(Uri.parse(at))) { web.loadUrl(HOME); return; }
    if (!"/".equals(Uri.parse(at).getPath())) { if (web.canGoBack()) web.goBack(); else web.loadUrl(HOME); return; }
    web.evaluateJavascript(BACK, a -> { if ("\"exit\"".equals(a)) moveTaskToBack(true); });
  }

  @Override protected void onPause() { super.onPause(); web.onPause(); }

  @Override protected void onResume() { super.onResume(); web.onResume(); }

  @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); web.saveState(b); }

  @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }
}
