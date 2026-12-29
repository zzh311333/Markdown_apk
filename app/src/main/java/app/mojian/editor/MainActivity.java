package app.mojian.editor;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.res.Configuration;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Log;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.webkit.JavascriptInterface;
import android.webkit.ConsoleMessage;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebResourceError;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final String LOG_TAG = "MojianWebView";
    private static final String HOST = "appassets.androidplatform.net";
    private static final String ENTRY = "https://" + HOST + "/index.html";
    private static final int OPEN_DOCUMENT = 1;
    private static final int EXPORT_DOCUMENT = 2;
    private static final int MAX_IMPORT = 2 * 1024 * 1024;

    private final ExecutorService files = Executors.newSingleThreadExecutor();
    private final List<String> waitingScripts = new ArrayList<>();
    private WebView web;
    private FrameLayout frame;
    private File exportSnapshot;
    private boolean pageReady;
    private boolean pickerActive;
    private boolean pickerLaunched;

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        pickerLaunched = state != null && state.getBoolean("pickerLaunched");
        pickerActive = pickerLaunched;
        exportSnapshot = new File(getCacheDir(), "export.md");

        frame = new FrameLayout(this);
        web = new WebView(this) {
            @Override
            public InputConnection onCreateInputConnection(EditorInfo info) {
                InputConnection connection = super.onCreateInputConnection(info);
                info.imeOptions |= EditorInfo.IME_FLAG_NO_EXTRACT_UI | EditorInfo.IME_FLAG_NO_FULLSCREEN;
                return connection;
            }
        };
        frame.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(frame);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            frame.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets system = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets keyboard = insets.getInsets(WindowInsets.Type.ime());
                view.setPadding(system.left, system.top, system.right, Math.max(system.bottom, keyboard.bottom));
                return WindowInsets.CONSUMED;
            });
            frame.requestApplyInsets();
        }
        getWindow().setNavigationBarContrastEnforced(false);
        boolean systemDark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
        applyChrome(systemDark ? 0xff1a1918 : 0xfff7f6f3, systemDark);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        PackageInfo provider = WebView.getCurrentWebViewPackage();
        if (provider != null) {
            Log.i(LOG_TAG, "Provider: " + provider.packageName + " " + provider.versionName);
        }
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                if (message.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                    String path = Uri.parse(message.sourceId() == null ? "" : message.sourceId()).getLastPathSegment();
                    Log.w(LOG_TAG, "JavaScript error in " + path + ":" + message.lineNumber());
                }
                return true;
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loadAsset(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) Log.w(LOG_TAG, "Page load error: " + error.getErrorCode());
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (!ENTRY.equals(url)) return;
                pageReady = true;
                for (String script : waitingScripts) view.evaluateJavascript(script, null);
                waitingScripts.clear();
                view.evaluateJavascript("typeof window.mojianBack === 'function'", ready -> {
                    if ("true".equals(ready)) Log.i(LOG_TAG, "Editor controls initialized");
                    else Log.w(LOG_TAG, "Editor startup did not initialize");
                });
            }
        });
        web.addJavascriptInterface(new EditorBridge(), "MojianAndroid");
        web.loadUrl(ENTRY);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        outState.putBoolean("pickerLaunched", pickerLaunched);
        super.onSaveInstanceState(outState);
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.mojianBack && window.mojianBack()", result -> {
            if (!"true".equals(result)) finish();
        });
    }

    @Override
    protected void onDestroy() {
        files.shutdown();
        web.removeJavascriptInterface("MojianAndroid");
        frame.removeView(web);
        web.destroy();
        super.onDestroy();
    }

    private WebResourceResponse loadAsset(Uri url) {
        if ("https".equals(url.getScheme()) && HOST.equals(url.getAuthority())) {
            String path = url.getPath();
            if (path != null) {
                String type = null;
                switch (path) {
                    case "/index.html": type = "text/html"; break;
                    case "/app.css":
                    case "/vendor/katex/katex.min.css": type = "text/css"; break;
                    case "/app.js":
                    case "/math.js":
                    case "/diagrams.js":
                    case "/notes.js":
                    case "/vendor/katex/katex.min.js":
                    case "/vendor/mermaid.min.js":
                    case "/vendor/marked.umd.js":
                    case "/vendor/purify.min.js": type = "application/javascript"; break;
                    case "/vendor/serif.woff2": type = "font/woff2"; break;
                    default:
                        if (path.matches("/vendor/katex/fonts/KaTeX_[A-Za-z0-9-]+\\.woff2")) type = "font/woff2";
                        break;
                }
                if (type != null) {
                    try {
                        String encoding = "font/woff2".equals(type) ? null : "UTF-8";
                        return new WebResourceResponse(type, encoding, 200, "OK",
                                Collections.singletonMap("Cache-Control", "no-store"),
                                getAssets().open(path.substring(1)));
                    } catch (IOException ignored) {
                        // Leave missing assets to the same response as disallowed paths.
                    }
                }
            }
        }
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    private void applyChrome(int color, boolean dark) {
        frame.setBackgroundColor(color);
        web.setBackgroundColor(color);
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = getWindow().getInsetsController();
            int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            if (controller != null) controller.setSystemBarsAppearance(dark ? 0 : mask, mask);
        } else {
            getWindow().setStatusBarColor(color);
            getWindow().setNavigationBarColor(color);
            getWindow().getDecorView().setSystemUiVisibility(dark ? 0
                    : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
    }

    private void callPage(String script) {
        if (isDestroyed() || isFinishing()) return;
        if (pageReady) web.evaluateJavascript(script, null);
        else waitingScripts.add(script);
    }

    private void notice(String message) {
        callPage("mojianNotice(" + JSONObject.quote(message) + ")");
    }

    private void launchPicker(Intent intent, int request) {
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        try {
            startActivityForResult(intent, request);
            pickerLaunched = true;
        } catch (ActivityNotFoundException | SecurityException error) {
            pickerActive = false;
            notice("此设备无法打开系统文件选择器");
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != OPEN_DOCUMENT && request != EXPORT_DOCUMENT) return;
        pickerLaunched = false;
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (uri == null) {
            if (request == EXPORT_DOCUMENT) exportSnapshot.delete();
            pickerActive = false;
            return;
        }
        files.execute(() -> {
            if (request == OPEN_DOCUMENT) readDocument(uri);
            else writeDocument(uri);
            runOnUiThread(() -> pickerActive = false);
        });
    }

    private void readDocument(Uri uri) {
        try (InputStream reader = getContentResolver().openInputStream(uri)) {
            if (reader == null) throw new IOException("No input stream");
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            int read;
            while ((read = reader.read(chunk)) != -1) {
                if (bytes.size() + read > MAX_IMPORT) {
                    runOnUiThread(() -> notice("文件超过 2 MB，无法打开"));
                    return;
                }
                bytes.write(chunk, 0, read);
            }
            String text = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes.toByteArray())).toString();
            String name = readName(uri);
            runOnUiThread(() -> callPage("mojianOpen(" + JSONObject.quote(name) + "," + JSONObject.quote(text) + ")"));
        } catch (IOException | RuntimeException error) {
            runOnUiThread(() -> notice("无法读取文件，请确认它是 UTF-8 文本"));
        }
    }

    private String readName(Uri uri) {
        try (Cursor cursor = getContentResolver().query(uri, new String[] {OpenableColumns.DISPLAY_NAME},
                null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                String name = cursor.getString(0);
                if (name != null && !name.isEmpty()) return name;
            }
        }
        return "手记.md";
    }

    private void writeDocument(Uri uri) {
        try {
            try (OutputStream output = getContentResolver().openOutputStream(uri, "wt")) {
                if (output == null) throw new IOException("No output stream");
                Files.copy(exportSnapshot.toPath(), output);
            }
            runOnUiThread(() -> notice("已导出 Markdown 文件"));
        } catch (IOException | RuntimeException error) {
            runOnUiThread(() -> notice("保存文件失败，草稿仍在编辑器中"));
        } finally {
            exportSnapshot.delete();
        }
    }

    private final class EditorBridge {
        @JavascriptInterface
        public void setChrome(String color, boolean dark) {
            if (color == null || !color.matches("#[0-9a-fA-F]{6}")) return;
            runOnUiThread(() -> {
                if (!isDestroyed()) applyChrome(Color.parseColor(color), dark);
            });
        }

        @JavascriptInterface
        public void openDocument() {
            runOnUiThread(() -> {
                if (pickerActive || isDestroyed() || isFinishing()) return;
                pickerActive = true;
                launchPicker(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*"), OPEN_DOCUMENT);
            });
        }

        @JavascriptInterface
        public void exportDocument(String name, String text) {
            runOnUiThread(() -> {
                if (pickerActive || isDestroyed() || isFinishing()) return;
                pickerActive = true;
                files.execute(() -> {
                    try {
                        Files.write(exportSnapshot.toPath(), text.getBytes(StandardCharsets.UTF_8));
                        runOnUiThread(() -> {
                            if (isDestroyed() || isFinishing()) return;
                            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("text/markdown");
                            intent.putExtra(Intent.EXTRA_TITLE, name);
                            launchPicker(intent, EXPORT_DOCUMENT);
                        });
                    } catch (IOException | RuntimeException error) {
                        runOnUiThread(() -> {
                            pickerActive = false;
                            notice("无法准备导出文件");
                        });
                    }
                });
            });
        }

        @JavascriptInterface
        public void openLink(String address) {
            Uri uri = Uri.parse(address);
            String scheme = uri.getScheme();
            boolean webLink = ("https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme))
                    && uri.getHost() != null;
            if (!webLink && !"mailto".equalsIgnoreCase(scheme)) return;
            runOnUiThread(() -> {
                if (isDestroyed() || isFinishing()) return;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (ActivityNotFoundException | SecurityException error) {
                    notice("没有可打开此链接的应用");
                }
            });
        }
    }
}
