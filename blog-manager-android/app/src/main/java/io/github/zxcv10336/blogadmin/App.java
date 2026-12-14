package io.github.zxcv10336.blogadmin;

import android.app.Application;

public class App extends Application {
    private static App I;

    @Override
    public void onCreate() {
        super.onCreate();
        I = this;
        // 日夜模式在建任何界面之前定下来，避免开屏先闪一下白底
        androidx.appcompat.app.AppCompatDelegate.setDefaultNightMode(Prefs.get(this).nightMode());
        Account.init(this);
        Comments.warmGeo();
    }

    public static android.content.Context ctx() { return I; }

    public static String siteBase() {
        return Prefs.get(I).site();
    }
}
