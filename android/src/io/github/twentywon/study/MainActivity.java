package io.github.twentywon.study;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.OutputStream;
import java.util.ArrayList;

/** 강의 서재: 웹 앱(https://twentywon.github.io/study/bookshelf/)을 담는 껍데기.
 *  책·강의는 이 앱의 WebView 저장 공간(IndexedDB)에 저장된다. 화면 코드는 웹에서 받아 오므로 고친 내용이 저절로 반영된다. */
public class MainActivity extends Activity {
    static final String HOME = "https://twentywon.github.io/study/bookshelf/";
    static final int PICK = 1;
    WebView web;
    FrameLayout root;
    View custom;
    WebChromeClient.CustomViewCallback customCb;
    ValueCallback<Uri[]> pickCb;
    final Handler ui = new Handler(Looper.getMainLooper());

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        root = new FrameLayout(this);
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setSupportZoom(false);
        s.setTextZoom(100);
        s.setUserAgentString(s.getUserAgentString() + " StudyLibraryApp/1");
        web.addJavascriptInterface(new Bridge(this), "AndroidApp");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if ("twentywon.github.io".equals(u.getHost()) && u.getPath() != null && u.getPath().startsWith("/study/bookshelf")) {
                    return u.getPath().contains("/_blob/"); // 그림·PDF 주소는 웹 앱이 직접 처리
                }
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException e) { /* 열 앱 없음 */ }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (pickCb != null) pickCb.onReceiveValue(null);
                pickCb = cb;
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                ArrayList<String> types = new ArrayList<>();
                for (String t : p.getAcceptTypes()) {
                    for (String one : t.split(",")) {
                        one = one.trim();
                        if (one.isEmpty()) continue;
                        if (one.equals(".pdf")) one = "application/pdf";
                        else if (one.equals(".zip")) one = "application/zip";
                        else if (one.startsWith(".")) continue;
                        if (!types.contains(one)) types.add(one);
                    }
                }
                if (types.contains("application/zip")) { types.add("application/x-zip-compressed"); types.add("application/octet-stream"); }
                i.setType(types.size() == 1 ? types.get(0) : "*/*");
                if (types.size() > 1) i.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
                if (p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try { startActivityForResult(i, PICK); } catch (ActivityNotFoundException e) { pickCb = null; return false; }
                return true;
            }
            @Override public void onShowCustomView(View view, CustomViewCallback cb) {
                if (custom != null) { cb.onCustomViewHidden(); return; }
                custom = view; customCb = cb;
                root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                immersive(true);
            }
            @Override public void onHideCustomView() {
                if (custom == null) return;
                root.removeView(custom); custom = null;
                if (customCb != null) customCb.onCustomViewHidden();
                customCb = null; immersive(false);
            }
        });
        if (saved != null) web.restoreState(saved);
        else web.loadUrl(HOME);
    }

    void immersive(boolean on) {
        WindowInsetsController c = getWindow().getInsetsController();
        if (c == null) return;
        if (on) { c.hide(WindowInsets.Type.systemBars()); c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE); }
        else c.show(WindowInsets.Type.systemBars());
    }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        if (req != PICK) { super.onActivityResult(req, res, data); return; }
        Uri[] out = null;
        if (res == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int n = data.getClipData().getItemCount(); out = new Uri[n];
                for (int k = 0; k < n; k++) out[k] = data.getClipData().getItemAt(k).getUri();
            } else if (data.getData() != null) out = new Uri[] { data.getData() };
        }
        if (pickCb != null) pickCb.onReceiveValue(out);
        pickCb = null;
    }

    @Override public void onBackPressed() {
        if (custom != null) { web.getWebChromeClient().onHideCustomView(); return; }
        if (web.canGoBack()) web.goBack(); else super.onBackPressed();
    }
    @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); web.saveState(b); }
    @Override protected void onPause() { super.onPause(); web.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); }

    /** 웹 앱에서 만든 파일(백업 zip, PDF)을 기기의 '다운로드' 폴더에 저장한다. 큰 파일은 조각(base64)으로 나눠 받는다. */
    static class Bridge {
        final MainActivity act; OutputStream out; Uri uri; String name;
        Bridge(MainActivity a) { act = a; }
        @JavascriptInterface public String saveStart(String filename, String mime) {
            try {
                closeQuietly();
                ContentValues v = new ContentValues();
                v.put(MediaStore.Downloads.DISPLAY_NAME, filename);
                v.put(MediaStore.Downloads.MIME_TYPE, mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
                v.put(MediaStore.Downloads.IS_PENDING, 1);
                uri = act.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) return "error:저장할 곳을 만들지 못했습니다";
                out = act.getContentResolver().openOutputStream(uri);
                name = filename;
                return "ok";
            } catch (Exception e) { return "error:" + e.getMessage(); }
        }
        @JavascriptInterface public String saveChunk(String b64) {
            try { out.write(Base64.decode(b64, Base64.DEFAULT)); return "ok"; }
            catch (Exception e) { abort(); return "error:" + e.getMessage(); }
        }
        @JavascriptInterface public String saveEnd() {
            try {
                out.close(); out = null;
                ContentValues v = new ContentValues(); v.put(MediaStore.Downloads.IS_PENDING, 0);
                act.getContentResolver().update(uri, v, null, null);
                final String n = name;
                act.ui.post(new Runnable() { @Override public void run() { Toast.makeText(act, "다운로드 폴더에 저장했습니다: " + n, Toast.LENGTH_LONG).show(); } });
                return "ok";
            } catch (Exception e) { abort(); return "error:" + e.getMessage(); }
        }
        @JavascriptInterface public String version() { return "1"; }
        void abort() { closeQuietly(); try { if (uri != null) act.getContentResolver().delete(uri, null, null); } catch (Exception e) { } uri = null; }
        void closeQuietly() { try { if (out != null) out.close(); } catch (Exception e) { } out = null; }
    }
}
