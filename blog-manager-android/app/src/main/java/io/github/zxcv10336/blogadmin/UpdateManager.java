package io.github.zxcv10336.blogadmin;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;

import androidx.core.content.FileProvider;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;

/**
 * 检查 GitHub Release / 多线程下载更新包 / 拉起系统安装器。
 * 不依赖仓库配置，更新源固定为本项目自己的开源仓库。
 */
public final class UpdateManager {

    public static final String REPO_URL = "https://github.com/" + BuildConfig.UPDATE_OWNER + "/" + BuildConfig.UPDATE_REPO;
    private static final String LATEST_API = "https://api.github.com/repos/"
            + BuildConfig.UPDATE_OWNER + "/" + BuildConfig.UPDATE_REPO + "/releases/latest";
    private static final String UA = "BlogManager-Android";
    // 12 条连接比 8 条更能吃满弱网带宽，分段太小反而多付握手成本，所以下限抬到 1 MB
    private static final int THREADS = 12;
    private static final long MIN_PARALLEL_SIZE = 1024 * 1024L;
    private static final int BUFFER = 128 * 1024;
    // 站点自托管的同一份安装包，路径固定；国内比 GitHub 直链快一个数量级
    private static final String SITE_APK_PATH = "/downloads/BlogManager-latest.apk";
    // GitHub Release 资产的公共加速前缀
    private static final String[] PROXIES = {
            "https://ghfast.top/",
            "https://gh-proxy.com/",
            "https://ghproxy.net/"
    };
    // 测速只看开头 900ms，够分清快慢又不拖时间
    private static final int PROBE_BYTES = 256 * 1024;
    private static final long PROBE_WINDOW = 900;

    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    private UpdateManager() {}

    public static final class Info {
        public final String version;
        public final String notes;
        public final String url;
        public final long size;
        public final String publishedAt;

        Info(String version, String notes, String url, long size, String publishedAt) {
            this.version = version;
            this.notes = notes;
            this.url = url;
            this.size = size;
            this.publishedAt = publishedAt;
        }
    }

    public interface CheckCallback {
        void onUpdate(Info info);
        void onLatest();
        void onError(String message);
    }

    public interface Progress {
        void onProgress(long downloaded, long total, long bytesPerSecond);
    }

    public interface Done {
        void onDone(File apk);
        void onError(String message);
    }

    /** 请求 releases/latest，与当前版本比较。 */
    public static void check(Context ctx, CheckCallback cb) {
        final Context app = ctx.getApplicationContext();
        new Thread(() -> {
            String err = null;
            Info info = null;
            OkHttpClient http = Net.client(app);
            try {
                Request.Builder rb = new Request.Builder()
                        .url(LATEST_API)
                        .header("Accept", "application/vnd.github+json")
                        .header("User-Agent", UA);
                String token = Prefs.get(app).token();
                if (!token.isEmpty()) rb.header("Authorization", "token " + token);
                Response r = http.newCall(rb.build()).execute();
                try {
                    String body = r.body() == null ? "" : r.body().string();
                    if (r.code() == 404) {
                        err = "还没有发布版本";
                    } else if (!r.isSuccessful()) {
                        err = "检查失败（HTTP " + r.code() + "）";
                    } else {
                        JSONObject o = new JSONObject(body);
                        String tag = o.optString("tag_name", "").trim();
                        String notes = o.optString("body", "");
                        String published = o.optString("published_at", "");
                        String apkUrl = null;
                        long size = 0;
                        JSONArray assets = o.optJSONArray("assets");
                        JSONObject pick = null;
                        JSONObject plain = null;
                        JSONObject other = null;
                        if (assets != null) {
                            // Release 里同时挂了「带后端」和「去后端」两个包，
                            // 本包是哪一个就挑哪一个，别把去后端的空壳装进带后端的机器上。
                            boolean withBackend = !BuildConfig.COMMENTS_API.isEmpty();
                            String want = withBackend ? "with-backend" : "no-backend";
                            String deny = withBackend ? "no-backend" : "with-backend";
                            for (int i = 0; i < assets.length(); i++) {
                                JSONObject a = assets.getJSONObject(i);
                                String name = a.optString("name", "").toLowerCase();
                                if (!name.endsWith(".apk")) continue;
                                if (name.contains(want)) {
                                    pick = a;
                                    break;
                                }
                                if (name.contains(deny)) {
                                    if (other == null) other = a;
                                    continue;
                                }
                                if (plain == null) plain = a;
                            }
                            if (pick == null) pick = plain != null ? plain : other;
                        }
                        if (pick != null) {
                            apkUrl = pick.optString("browser_download_url", "");
                            size = pick.optLong("size", 0);
                        }
                        if (tag.isEmpty() || apkUrl == null || apkUrl.isEmpty()) {
                            err = "这个版本没有附带 APK";
                        } else {
                            info = new Info(cleanVersion(tag), notes, apkUrl, size, published);
                        }
                    }
                } finally {
                    r.close();
                }
            } catch (Exception e) {
                err = "网络异常：" + e.getMessage();
            }
            final Info fi = info;
            final String fe = err;
            MAIN.post(() -> {
                if (fi == null) {
                    cb.onError(fe == null ? "检查失败" : fe);
                } else if (compareVersion(fi.version, BuildConfig.VERSION_NAME) > 0) {
                    cb.onUpdate(fi);
                } else {
                    cb.onLatest();
                }
            });
        }, "update-check").start();
    }

    /** 启动时静默检查，6 小时内只查一次，避免每次冷启动都打 API。 */
    public static void checkOnLaunch(android.app.Activity activity) {
        android.content.SharedPreferences sp = activity.getSharedPreferences("update", Context.MODE_PRIVATE);
        long last = sp.getLong("last_check", 0);
        if (System.currentTimeMillis() - last < 6 * 3600_000L) return;
        sp.edit().putLong("last_check", System.currentTimeMillis()).apply();
        check(activity, new CheckCallback() {
            @Override public void onUpdate(Info info) {
                if (!activity.isFinishing()) UpdateDialog.show(activity, info);
            }
            @Override public void onLatest() {}
            @Override public void onError(String message) {}
        });
    }

    /** 一个候选下载源；站点镜像可能还是旧文件，要拿大小核对。 */
    private static final class Source {
        final String label;
        final String url;
        final boolean checkSize;

        Source(String label, String url, boolean checkSize) {
            this.label = label;
            this.url = url;
            this.checkSize = checkSize;
        }
    }

    private static final class Probe {
        long speed;   // 字节/秒，-1 表示连不上
        long total;   // 服务器报出的文件总长，-1 表示未知
    }

    private static List<Source> sources(Info info) {
        List<Source> list = new ArrayList<>();
        String owner = BuildConfig.UPDATE_OWNER;
        String repo = BuildConfig.UPDATE_REPO;
        boolean onPages = repo.endsWith(".github.io");
        if (onPages) {
            String base = BuildConfig.DEFAULT_SITE == null ? "" : BuildConfig.DEFAULT_SITE.trim();
            while (base.endsWith("/")) base = base.substring(0, base.length() - 1);
            if (base.isEmpty()) base = "https://" + owner + ".github.io";
            list.add(new Source("站点", base + SITE_APK_PATH, true));
            String cdn = "/gh/" + owner + "/" + repo + "@main/source/downloads" + "/BlogManager-latest.apk";
            list.add(new Source("jsDelivr", "https://cdn.jsdelivr.net" + cdn, true));
            list.add(new Source("jsDelivr", "https://fastly.jsdelivr.net" + cdn, true));
        }
        list.add(new Source("GitHub", info.url, false));
        for (String p : PROXIES) {
            String host = p.replace("https://", "").replace("/", "");
            list.add(new Source(host, p + info.url, false));
        }
        return list;
    }

    /**
     * 先并行给每条线路测一下开头速度（站点镜像顺带核对文件长度，对不上就是还没同步到新版，直接弃用），
     * 再按快慢排序逐个试。弱网下 GitHub 直链常常只有几十 KB/s，而站点同域镜像能跑满带宽。
     */
    public static void download(Context ctx, Info info, Progress progress, Done done) {
        final Context app = ctx.getApplicationContext();
        new Thread(() -> {
            final OkHttpClient http = Net.downloadClient(app);
            List<Source> all = sources(info);
            List<Probe> probes = new ArrayList<>();
            for (int i = 0; i < all.size(); i++) probes.add(null);
            List<Thread> ts = new ArrayList<>();
            for (int i = 0; i < all.size(); i++) {
                final int idx = i;
                final Source src = all.get(i);
                Thread t = new Thread(() -> {
                    Probe pr = probe(http, src.url);
                    if (src.checkSize && info.size > 0 && pr.speed > 0
                            && pr.total > 0 && pr.total != info.size) {
                        pr.speed = -1; // 镜像上的还是旧包
                    }
                    probes.set(idx, pr);
                }, "probe-" + i);
                ts.add(t);
                t.start();
            }
            for (Thread t : ts) {
                try {
                    t.join();
                } catch (InterruptedException ignored) {
                }
            }

            List<Source> ranked = new ArrayList<>();
            List<Long> rankedSpeed = new ArrayList<>();
            for (int i = 0; i < all.size(); i++) {
                Probe pr = probes.get(i);
                if (pr == null || pr.speed <= 0) continue;
                int at = ranked.size();
                for (int j = 0; j < ranked.size(); j++) {
                    if (pr.speed > rankedSpeed.get(j)) {
                        at = j;
                        break;
                    }
                }
                ranked.add(at, all.get(i));
                rankedSpeed.add(at, pr.speed);
            }
            if (ranked.isEmpty()) {
                MAIN.post(() -> done.onError("所有线路都连不上，检查一下网络"));
                return;
            }

            Exception last = null;
            for (Source src : ranked) {
                String url = src.url;
                try {
                    File dir = new File(app.getCacheDir(), "updates");
                    if (!dir.exists()) dir.mkdirs();
                    File out = new File(dir, "BlogManager-" + info.version + ".apk");
                    if (out.exists() && !out.delete()) out = new File(dir, "BlogManager-"
                            + info.version + "-" + System.currentTimeMillis() + ".apk");

                    long total = info.size;
                    boolean ok = false;
                    if (total >= MIN_PARALLEL_SIZE) {
                        ok = parallelDownload(http, url, out, total, progress);
                    }
                    if (!ok) {
                        out.delete();
                        singleDownload(http, url, out, progress);
                    }
                    if (looksLikeApk(out) && (total <= 0 || out.length() == total)) {
                        File finalOut = out;
                        MAIN.post(() -> done.onDone(finalOut));
                        return;
                    }
                    out.delete();
                    last = new Exception("下载的文件不完整");
                } catch (Exception e) {
                    last = e;
                }
            }
            Exception fe = last;
            MAIN.post(() -> done.onError(
                    fe == null || fe.getMessage() == null ? "下载失败" : fe.getMessage()));
        }, "update-download").start();
    }

    private static Probe probe(OkHttpClient http, String url) {
        Probe pr = new Probe();
        pr.speed = -1;
        pr.total = -1;
        long t0 = System.currentTimeMillis();
        try {
            Request req = new Request.Builder()
                    .url(url)
                    .header("User-Agent", UA)
                    .header("Accept-Encoding", "identity")
                    .header("Range", "bytes=0-" + (PROBE_BYTES - 1))
                    .build();
            Response r = http.newCall(req).execute();
            try {
                if (!r.isSuccessful() || r.body() == null) return pr;
                String cr = r.header("Content-Range");
                if (cr != null) {
                    int slash = cr.lastIndexOf('/');
                    if (slash > 0) {
                        try {
                            pr.total = Long.parseLong(cr.substring(slash + 1).trim());
                        } catch (NumberFormatException ignored) {
                        }
                    }
                }
                InputStream in = r.body().byteStream();
                byte[] buf = new byte[64 * 1024];
                long got = 0;
                int len;
                while (got < PROBE_BYTES && (len = in.read(buf)) != -1) {
                    got += len;
                    if (System.currentTimeMillis() - t0 > PROBE_WINDOW) break;
                }
                if (got <= 0) return pr;
                pr.speed = got * 1000L / Math.max(1, System.currentTimeMillis() - t0);
            } finally {
                r.close();
            }
        } catch (Exception ignored) {
        }
        return pr;
    }

    private static boolean parallelDownload(OkHttpClient http, String url, File out, long total, Progress progress)
            throws Exception {
        int n = THREADS;
        long chunk = total / n;
        List<Thread> threads = new ArrayList<>();
        AtomicLong downloaded = new AtomicLong(0);
        AtomicBoolean failed = new AtomicBoolean(false);
        long[] startTime = {System.currentTimeMillis()};
        AtomicLong lastReport = new AtomicLong(0);

        try (RandomAccessFile raf = new RandomAccessFile(out, "rw")) {
            raf.setLength(total);
        }

        for (int i = 0; i < n; i++) {
            final long start = i * chunk;
            final long end = (i == n - 1) ? total - 1 : (start + chunk - 1);
            Thread t = new Thread(() -> {
                try (RandomAccessFile raf = new RandomAccessFile(out, "rw")) {
                    Request req = new Request.Builder()
                            .url(url)
                            .header("User-Agent", UA)
                            .header("Accept-Encoding", "identity")
                            .header("Range", "bytes=" + start + "-" + end)
                            .build();
                    Response r = http.newCall(req).execute();
                    try {
                        if (r.code() != 206) {
                            failed.set(true);
                            return;
                        }
                        InputStream in = r.body().byteStream();
                        raf.seek(start);
                        byte[] buf = new byte[BUFFER];
                        long pos = start;
                        int len;
                        while ((len = in.read(buf)) != -1) {
                            raf.write(buf, 0, len);
                            pos += len;
                            long done = downloaded.addAndGet(len);
                            long now = System.currentTimeMillis();
                            if (now - lastReport.get() > 180) {
                                lastReport.set(now);
                                long speed = done * 1000L / Math.max(1, now - startTime[0]);
                                MAIN.post(() -> progress.onProgress(done, total, speed));
                            }
                            if (pos > end + 1) {
                                failed.set(true);
                                return;
                            }
                        }
                    } finally {
                        r.close();
                    }
                } catch (Exception e) {
                    failed.set(true);
                }
            }, "dl-" + i);
            threads.add(t);
            t.start();
        }

        for (Thread t : threads) t.join();
        long now = System.currentTimeMillis();
        long speed = total * 1000L / Math.max(1, now - startTime[0]);
        MAIN.post(() -> progress.onProgress(total, total, speed));
        return !failed.get() && out.length() == total;
    }

    private static void singleDownload(OkHttpClient http, String url, File out, Progress progress) throws Exception {
        Request req = new Request.Builder()
                .url(url)
                .header("User-Agent", UA)
                .build();
        Response r = http.newCall(req).execute();
        try (InputStream in = r.body().byteStream();
             FileOutputStream fos = new FileOutputStream(out)) {
            long total = r.body().contentLength();
            byte[] buf = new byte[BUFFER];
            long done = 0;
            long start = System.currentTimeMillis();
            long last = 0;
            int len;
            while ((len = in.read(buf)) != -1) {
                fos.write(buf, 0, len);
                done += len;
                long now = System.currentTimeMillis();
                if (now - last > 180) {
                    last = now;
                    long speed = done * 1000L / Math.max(1, now - start);
                    long d = done;
                    long t = total;
                    MAIN.post(() -> progress.onProgress(d, t, speed));
                }
            }
            long d = done;
            long t = total > 0 ? total : done;
            long speed = done * 1000L / Math.max(1, System.currentTimeMillis() - start);
            MAIN.post(() -> progress.onProgress(d, t, speed));
        } finally {
            r.close();
        }
    }

    private static boolean looksLikeApk(File f) {
        if (!f.exists() || f.length() < 1024) return false;
        try (java.io.FileInputStream in = new java.io.FileInputStream(f)) {
            return in.read() == 'P' && in.read() == 'K';
        } catch (Exception e) {
            return false;
        }
    }

    /** 调系统安装器；Android 8+ 首次会引导用户允许“安装未知应用”。 */
    public static void install(Context ctx, File apk) {
        Uri uri = FileProvider.getUriForFile(ctx, BuildConfig.APPLICATION_ID + ".fileprovider", apk);
        Intent i = new Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(i);
    }

    public static String cleanVersion(String tag) {
        String v = tag.trim();
        while (v.startsWith("v") || v.startsWith("V")) v = v.substring(1);
        return v;
    }

    /** 语义化版本比较，支持 1.10.0 这种多段数字。 */
    public static int compareVersion(String a, String b) {
        int[] x = parse(a);
        int[] y = parse(b);
        int len = Math.max(x.length, y.length);
        for (int i = 0; i < len; i++) {
            int xi = i < x.length ? x[i] : 0;
            int yi = i < y.length ? y[i] : 0;
            if (xi != yi) return xi > yi ? 1 : -1;
        }
        return 0;
    }

    private static int[] parse(String v) {
        String[] parts = cleanVersion(v).split("[^0-9]+");
        List<Integer> list = new ArrayList<>();
        for (String p : parts) {
            if (p.isEmpty()) continue;
            try {
                list.add(Integer.parseInt(p));
            } catch (NumberFormatException ignored) {
            }
        }
        int[] r = new int[list.size()];
        for (int i = 0; i < r.length; i++) r[i] = list.get(i);
        return r;
    }
}
