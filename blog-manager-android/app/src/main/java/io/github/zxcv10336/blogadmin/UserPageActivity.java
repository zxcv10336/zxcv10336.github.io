package io.github.zxcv10336.blogadmin;

import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import com.google.android.material.appbar.MaterialToolbar;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

import io.github.zxcv10336.blogadmin.ui.Av;
import io.github.zxcv10336.blogadmin.ui.BaseActivity;
import io.github.zxcv10336.blogadmin.ui.Pics;

/**
 * 读者个人主页：头像、昵称、注册天数、自我介绍，下面分「文章」「说说」两块，
 * 只显示已经审核上线的投稿，点文章直接读，点说说里的头像回到对方主页。
 */
public class UserPageActivity extends BaseActivity {

    private static final String EXTRA_UID = "uid";
    private static final String EXTRA_NAME = "name";

    private TextView av;
    private TextView name;
    private TextView meta;
    private TextView bio;
    private TextView dm;
    private TextView tabPosts;
    private TextView tabMoments;
    private TextView state;
    private LinearLayout list;

    private String uid = "";
    private String nick = "";
    private Comments.UserPage page;
    private boolean showPosts = true;

    public static void open(Context ctx, String uid, String name) {
        Intent i = new Intent(ctx, UserPageActivity.class);
        i.putExtra(EXTRA_UID, uid == null ? "" : uid);
        i.putExtra(EXTRA_NAME, name == null ? "" : name);
        ctx.startActivity(i);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_user_page);

        MaterialToolbar toolbar = findViewById(R.id.toolbar);
        padTop(toolbar);
        padBottom(findViewById(R.id.scroll));
        toolbar.setNavigationOnClickListener(v -> finish());

        av = findViewById(R.id.up_av);
        name = findViewById(R.id.up_name);
        meta = findViewById(R.id.up_meta);
        bio = findViewById(R.id.up_bio);
        dm = findViewById(R.id.up_dm);
        tabPosts = findViewById(R.id.up_tab_posts);
        tabMoments = findViewById(R.id.up_tab_moments);
        state = findViewById(R.id.up_state);
        list = findViewById(R.id.up_list);

        uid = getIntent().getStringExtra(EXTRA_UID);
        nick = getIntent().getStringExtra(EXTRA_NAME);
        if (uid == null) uid = "";
        if (nick == null) nick = "";
        if (!nick.isEmpty()) {
            name.setText(nick);
            Av.bind(av, nick, "", 21f);
            toolbar.setTitle(nick + " 的主页");
        }
        dm.setVisibility(View.GONE);

        tabPosts.setOnClickListener(v -> {
            showPosts = true;
            paintTabs();
            render();
        });
        tabMoments.setOnClickListener(v -> {
            showPosts = false;
            paintTabs();
            render();
        });

        state.setText("读取中…");
        Comments.userPage(uid, nick, new Comments.UserPageCb() {
            @Override public void ok(Comments.UserPage p) {
                page = p;
                bind();
            }

            @Override public void fail(String message) {
                state.setText("读取失败：" + message);
            }
        });
    }

    private void bind() {
        if (page == null) return;
        Comments.Card u = page.user;
        uid = u.uid.isEmpty() ? uid : u.uid;
        Av.bind(av, u.name, u.avatar, 21f);
        name.setText(u.name.isEmpty() ? "读者" : u.name);
        ((MaterialToolbar) findViewById(R.id.toolbar)).setTitle(
                (u.name.isEmpty() ? "读者" : u.name) + " 的主页");

        StringBuilder sb = new StringBuilder();
        if (u.isAdmin()) sb.append("博主");
        long days = u.createdAt > 0
                ? Math.max(1, (System.currentTimeMillis() - u.createdAt) / 86400000L + 1) : 0;
        if (days > 0) sb.append(sb.length() > 0 ? " · " : "").append("加入第 ").append(days).append(" 天");
        if (u.createdAt > 0) {
            sb.append(sb.length() > 0 ? " · " : "")
                    .append(new SimpleDateFormat("yyyy-MM-dd", Locale.CHINA).format(new Date(u.createdAt)))
                    .append(" 注册");
        }
        meta.setText(sb.toString());
        bio.setText(u.bio == null || u.bio.isEmpty() ? "还没有写自我介绍。" : u.bio);

        boolean self = Account.loggedIn() && !u.uid.isEmpty() && u.uid.equals(Account.uid());
        if (self || u.uid.isEmpty()) {
            dm.setVisibility(View.GONE);
        } else {
            dm.setVisibility(View.VISIBLE);
            dm.setOnClickListener(v -> {
                if (!Account.loggedIn()) {
                    Toast.makeText(this, "登录后才能私信", Toast.LENGTH_SHORT).show();
                    return;
                }
                DmChatActivity.open(this, u.uid, u.name);
            });
        }

        tabPosts.setText("文章 " + page.posts.size());
        tabMoments.setText("说说 " + page.moments.size());
        paintTabs();
        render();
    }

    private void paintTabs() {
        if (showPosts) {
            tabPosts.setBackgroundResource(R.drawable.bg_pill_brand);
            tabPosts.setTextColor(getColor(io.github.zxcv10336.blogadmin.R.color.on_brand));
            tabPosts.setTextSize(12.5f);
            tabPosts.setTypeface(null, android.graphics.Typeface.BOLD);
            tabMoments.setBackground(null);
            tabMoments.setTextColor(getColor(io.github.zxcv10336.blogadmin.R.color.ink_faint));
            tabMoments.setTypeface(null, android.graphics.Typeface.NORMAL);
        } else {
            tabMoments.setBackgroundResource(R.drawable.bg_pill_brand);
            tabMoments.setTextColor(getColor(io.github.zxcv10336.blogadmin.R.color.on_brand));
            tabMoments.setTextSize(12.5f);
            tabMoments.setTypeface(null, android.graphics.Typeface.BOLD);
            tabPosts.setBackground(null);
            tabPosts.setTextColor(getColor(io.github.zxcv10336.blogadmin.R.color.ink_faint));
            tabPosts.setTypeface(null, android.graphics.Typeface.NORMAL);
        }
    }

    private void render() {
        list.removeAllViews();
        if (page == null) return;
        if (showPosts) {
            if (page.posts.isEmpty()) {
                state.setText("还没有上线的文章");
                return;
            }
            state.setText("已上线 " + page.posts.size() + " 篇");
            for (Comments.Submit p : page.posts) list.addView(postRow(p));
        } else {
            if (page.moments.isEmpty()) {
                state.setText("还没有上线的说说");
                return;
            }
            state.setText("已上线 " + page.moments.size() + " 条");
            for (Comments.Moment m : page.moments) list.addView(momentRow(m));
        }
    }

    private View postRow(Comments.Submit p) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setBackgroundResource(R.drawable.bg_glass_card);
        int pad = dp(16);
        box.setPadding(pad, dp(14), pad, dp(14));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.setMargins(dp(18), dp(10), dp(18), 0);
        box.setLayoutParams(lp);

        TextView t = new TextView(this);
        t.setText(p.title.isEmpty() ? "无标题" : p.title);
        t.setTextColor(getColor(R.color.ink));
        t.setTextSize(14.5f);
        t.setTypeface(null, android.graphics.Typeface.BOLD);
        box.addView(t);

        if (p.intro != null && !p.intro.isEmpty()) {
            TextView s = new TextView(this);
            s.setText(p.intro);
            s.setTextColor(getColor(R.color.ink_soft));
            s.setTextSize(12f);
            s.setLineSpacing(dp(3), 1f);
            LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            sp.topMargin = dp(7);
            s.setLayoutParams(sp);
            s.setMaxLines(3);
            s.setEllipsize(android.text.TextUtils.TruncateAt.END);
            box.addView(s);
        }

        TextView d = new TextView(this);
        d.setText(new SimpleDateFormat("yyyy-MM-dd", Locale.CHINA).format(new Date(p.createdAt)));
        d.setTextColor(getColor(R.color.ink_faint));
        d.setTextSize(10f);
        LinearLayout.LayoutParams dp2 = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        dp2.topMargin = dp(8);
        d.setLayoutParams(dp2);
        box.addView(d);

        box.setOnClickListener(v -> {
            String path = p.publishedPath == null ? "" : p.publishedPath;
            String url = path.isEmpty() ? App.siteBase() + "/" : (path.startsWith("http")
                    ? path : App.siteBase() + (path.startsWith("/") ? path : "/" + path));
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, android.net.Uri.parse(url)));
            } catch (Exception e) {
                Toast.makeText(this, "打不开链接", Toast.LENGTH_SHORT).show();
            }
        });
        return box;
    }

    private View momentRow(Comments.Moment m) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setBackgroundResource(R.drawable.bg_glass_card);
        int pad = dp(16);
        box.setPadding(pad, dp(14), pad, dp(14));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.setMargins(dp(18), dp(10), dp(18), 0);
        box.setLayoutParams(lp);

        TextView txt = new TextView(this);
        txt.setText(m.text);
        txt.setTextColor(getColor(R.color.ink_soft));
        txt.setTextSize(13f);
        txt.setLineSpacing(dp(4), 1f);
        box.addView(txt);

        float dens = getResources().getDisplayMetrics().density;
        for (String url : m.images) {
            ImageView iv = new ImageView(this);
            LinearLayout.LayoutParams ip = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, (int) (210 * dens));
            ip.topMargin = (int) (12 * dens);
            iv.setLayoutParams(ip);
            iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
            Pics.load(iv, url, 10);
            box.addView(iv);
        }

        TextView d = new TextView(this);
        d.setText(new SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.CHINA).format(new Date(m.createdAt)));
        d.setTextColor(getColor(R.color.ink_faint));
        d.setTextSize(10f);
        LinearLayout.LayoutParams dp2 = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        dp2.topMargin = dp(10);
        d.setLayoutParams(dp2);
        box.addView(d);
        return box;
    }

    private int dp(float v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
