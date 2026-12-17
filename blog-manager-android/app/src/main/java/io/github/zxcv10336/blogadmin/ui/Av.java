package io.github.zxcv10336.blogadmin.ui;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.util.LruCache;
import android.widget.TextView;

import androidx.core.graphics.drawable.RoundedBitmapDrawable;
import androidx.core.graphics.drawable.RoundedBitmapDrawableFactory;

import io.github.zxcv10336.blogadmin.R;
import io.github.zxcv10336.blogadmin.Skin;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;

/**
 * 圆形头像：账号里存的是 data URL（base64）就直接解，存的是 http 链接就异步下载，
 * 都没有才退回昵称首字，和站点、后台同一套做法。用 TextView 承担，省掉一层 FrameLayout。
 */
public final class Av {

    private Av() {}

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static final OkHttpClient CLIENT = new OkHttpClient();
    private static final LruCache<String, Bitmap> CACHE = new LruCache<String, Bitmap>(16 * 1024 * 1024) {
        @Override protected int sizeOf(String key, Bitmap value) {
            return value == null ? 0 : value.getByteCount();
        }
    };

    /** data URL 每次解 base64 很贵，解出来的位图按地址记住，滚动时不重复解。 */
    private static final LruCache<String, Bitmap> B64 = new LruCache<String, Bitmap>(24 * 1024 * 1024) {
        @Override protected int sizeOf(String key, Bitmap value) {
            return value == null ? 0 : value.getByteCount();
        }
    };

    public static void bind(TextView view, String name, String avatar, float initialSp) {
        String nm = name == null ? "" : name.trim();
        if (!nm.isEmpty()) view.setText(nm.substring(0, 1));
        view.setTextSize(initialSp);
        view.setTextColor(Skin.brand(view.getContext()));
        view.setBackgroundResource(R.drawable.bg_avatar);

        Bitmap bmp = decode(avatar);
        if (bmp != null) {
            apply(view, bmp);
            return;
        }
        if (avatar != null && avatar.startsWith("http")) loadUrl(view, avatar);
        else view.setText(nm.isEmpty() ? "" : nm.substring(0, 1));
    }

    private static void loadUrl(final TextView view, final String url) {
        Bitmap hit = CACHE.get(url);
        if (hit != null) {
            apply(view, hit);
            return;
        }
        final String tag = url + "#" + System.identityHashCode(view);
        view.setTag(R.id.up_av, tag);
        new Thread(() -> {
            try (Response resp = CLIENT.newCall(new Request.Builder().url(url).build()).execute()) {
                if (resp.body() == null) return;
                byte[] bytes = resp.body().bytes();
                final Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                if (bmp == null) return;
                CACHE.put(url, bmp);
                MAIN.post(() -> {
                    if (tag.equals(view.getTag(R.id.up_av))) apply(view, bmp);
                });
            } catch (Exception e) {
                // 网络图失败就保留首字，不打扰用户
            }
        }, "avatar").start();
    }

    private static void apply(TextView view, Bitmap bmp) {
        RoundedBitmapDrawable d = RoundedBitmapDrawableFactory.create(view.getResources(), bmp);
        d.setCircular(true);
        view.setText("");
        view.setBackground(d);
    }

    public static Bitmap decode(String avatar) {
        if (avatar == null || avatar.isEmpty() || avatar.startsWith("http")) return null;
        Bitmap cached = B64.get(avatar);
        if (cached != null) return cached;
        try {
            String pure = avatar.contains(",") ? avatar.substring(avatar.indexOf(',') + 1) : avatar;
            byte[] bytes = Base64.decode(pure, Base64.DEFAULT);
            Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            if (bmp != null) B64.put(avatar, bmp);
            return bmp;
        } catch (Exception e) {
            return null;
        }
    }

    /** 名片里的大头像半径更宽裕，单独给个色。 */
    public static void bindLarge(TextView view, String name, String avatar) {
        bind(view, name, avatar, 20f);
        if (decode(avatar) == null) view.setTextColor(Skin.brand(view.getContext()));
    }

    static int fadeBrand() { return Color.parseColor("#1FB3342B"); }
}
