package io.github.zxcv10336.blogadmin.ui;

import android.content.Intent;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import com.google.android.material.appbar.MaterialToolbar;

import io.github.zxcv10336.blogadmin.Account;
import io.github.zxcv10336.blogadmin.BuildConfig;
import io.github.zxcv10336.blogadmin.CommentsAdminActivity;
import io.github.zxcv10336.blogadmin.FontActivity;
import io.github.zxcv10336.blogadmin.FriendsActivity;
import io.github.zxcv10336.blogadmin.Prefs;
import io.github.zxcv10336.blogadmin.R;
import io.github.zxcv10336.blogadmin.Skin;
import io.github.zxcv10336.blogadmin.StyleActivity;
import io.github.zxcv10336.blogadmin.SubmissionsActivity;
import io.github.zxcv10336.blogadmin.DeployActivity;
import io.github.zxcv10336.blogadmin.NetDiag;
import io.github.zxcv10336.blogadmin.UpdateDialog;
import io.github.zxcv10336.blogadmin.UpdateManager;
import io.github.zxcv10336.blogadmin.UsersActivity;

/**
 * 「我的」的二级页：站点设置 / 博客管理 / 软件设置。
 * 每个二级页只放自己那一组选项，不再把三组挤在一个长列表里。
 */
public class SectionActivity extends BaseActivity {

    public static final String EXTRA = "section";
    public static final String SITE = "site";
    public static final String BLOG = "blog";
    public static final String APP = "app";

    private LinearLayout box;
    private String section = BLOG;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_section);

        section = getIntent().getStringExtra(EXTRA);
        if (section == null) section = BLOG;

        MaterialToolbar toolbar = findViewById(R.id.toolbar);
        padTop(toolbar);
        padBottom(findViewById(R.id.section_scroll));
        toolbar.setTitle(titleOf(section));
        toolbar.setNavigationOnClickListener(v -> finish());

        box = findViewById(R.id.section_box);
    }

    @Override
    protected void onResume() {
        super.onResume();
        paint();
    }

    private static String titleOf(String s) {
        if (SITE.equals(s)) return "站点设置";
        if (APP.equals(s)) return "软件设置";
        return "博客管理";
    }

    private void paint() {
        if (box == null) return;
        box.removeAllViews();
        // 站点设置最上面先给一张云服务状态卡
        if (SITE.equals(section)) addServiceCard();
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackgroundResource(R.drawable.bg_dialog);
        box.addView(card, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        if (SITE.equals(section)) {
            // 原来分在「博客管理」里的几项，直接并进站点设置，少一次跳转
            addRow(card, "评论管理", "", v ->
                    startActivity(new Intent(this, CommentsAdminActivity.class)), true);
            addRow(card, "投稿审核", "", v ->
                    startActivity(new Intent(this, SubmissionsActivity.class)), true);
            addRow(card, "注册用户", "", v ->
                    startActivity(new Intent(this, UsersActivity.class)), true);
            addRow(card, "友链", "", v ->
                    startActivity(new Intent(this, FriendsActivity.class)), true);
            addRow(card, "部署与登录", "", v ->
                    startActivity(new Intent(this, DeployActivity.class)), true);
            addRow(card, "网络诊断", "", v -> NetDiag.run(this, report ->
                    new com.google.android.material.dialog.MaterialAlertDialogBuilder(this)
                            .setTitle("网络诊断")
                            .setMessage(report)
                            .setPositiveButton("好", null)
                            .show()), false);
            return;
        }

        if (APP.equals(section)) {
            addRow(card, "主题", "预置主题 · 夜间 / 日间模式", v ->
                    startActivity(new Intent(this, StyleActivity.class)), true);
            addRow(card, "字号调节", "整站文字放大缩小", v ->
                    startActivity(new Intent(this, FontActivity.class)), !Account.isAdmin());
            addRow(card, "检查更新", "当前版本 v" + BuildConfig.VERSION_NAME,
                    v -> checkUpdate(), true);
            addRow(card, "开源仓库", "源码与版本记录都在 GitHub 上", v -> {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW,
                            android.net.Uri.parse(UpdateManager.REPO_URL)));
                } catch (Exception e) {
                    Toast.makeText(this, UpdateManager.REPO_URL, Toast.LENGTH_LONG).show();
                }
            }, false);
            return;
        }

        addRow(card, "评论管理", "审核、回复、置顶和删除", v ->
                startActivity(new Intent(this, CommentsAdminActivity.class)), true);
        addRow(card, "投稿审核", "看读者投来的稿子，一键上线", v ->
                startActivity(new Intent(this, SubmissionsActivity.class)), true);
        addRow(card, "注册用户", "看注册天数、设为博主、拉黑或删号", v ->
                startActivity(new Intent(this, UsersActivity.class)), true);
        addRow(card, "友链", "贴网址自动加，站上立刻出卡片", v ->
                startActivity(new Intent(this, FriendsActivity.class)), false);
    }

    /** 「站点设置」最上面的云服务状态：套餐、到期日、剩余天数、续费提示。 */
    private void addServiceCard() {
        Prefs p = Prefs.get(this);
        long expire = p.planExpire();
        long start = p.planStart();
        long now = System.currentTimeMillis();
        long days = (expire - now) / 86400000L;

        int tone;
        String pillText;
        if (days < 0) {
            tone = Skin.bad(this);
            pillText = "已到期";
        } else if (days <= 30) {
            tone = Skin.warn(this);
            pillText = "续费窗口已开";
        } else {
            tone = Skin.ok(this);
            pillText = "运行正常";
        }

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackgroundResource(R.drawable.bg_dialog);
        card.setPadding(dp(18), dp(16), dp(18), dp(14));
        LinearLayout.LayoutParams cardLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        cardLp.bottomMargin = dp(14);
        box.addView(card, cardLp);

        LinearLayout head = new LinearLayout(this);
        head.setOrientation(LinearLayout.HORIZONTAL);
        head.setGravity(Gravity.CENTER_VERTICAL);
        TextView name = new TextView(this);
        name.setText("云服务 · " + p.planName());
        name.setTextSize(12f);
        name.setTextColor(Skin.inkSoft(this));
        head.addView(name, new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView pill = new TextView(this);
        pill.setText(pillText);
        pill.setTextSize(11f);
        pill.setTextColor(tone);
        android.graphics.drawable.GradientDrawable pillBg =
                new android.graphics.drawable.GradientDrawable();
        pillBg.setCornerRadius(dp(99));
        pillBg.setColor((tone & 0x00FFFFFF) | 0x22000000);
        pill.setBackground(pillBg);
        pill.setPadding(dp(9), dp(3), dp(9), dp(3));
        head.addView(pill);
        card.addView(head);

        TextView big = new TextView(this);
        if (days < 0) {
            big.setText("已到期 · 进入 15 天隔离期");
            big.setTextColor(Skin.bad(this));
            big.setTextSize(18f);
        } else {
            big.setText("还剩 " + days + " 天");
            big.setTextColor(Skin.ink(this));
            big.setTextSize(26f);
        }
        big.setPadding(0, dp(10), 0, 0);
        card.addView(big);

        java.text.SimpleDateFormat f =
                new java.text.SimpleDateFormat("yyyy-MM-dd HH:mm", java.util.Locale.CHINA);
        TextView sub = new TextView(this);
        sub.setText(f.format(new java.util.Date(expire)) + " 到期 · 手动续费，每次 6 个月");
        sub.setTextSize(11.5f);
        sub.setTextColor(Skin.inkSoft(this));
        sub.setPadding(0, dp(4), 0, 0);
        card.addView(sub);

        android.widget.ProgressBar bar = new android.widget.ProgressBar(
                this, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(1000);
        long total = Math.max(1, expire - start);
        long used = Math.min(total, Math.max(0, now - start));
        int pct = (int) (used * 1000 / total);
        bar.setProgress(days < 0 ? 1000 : pct);
        if (android.os.Build.VERSION.SDK_INT >= 21) {
            bar.setProgressTintList(android.content.res.ColorStateList.valueOf(tone));
        }
        LinearLayout.LayoutParams barLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(6));
        barLp.topMargin = dp(14);
        card.addView(bar, barLp);

        TextView tip = new TextView(this);
        tip.setText("到期前 1 个月内才能续费（免费，续 6 个月，不自动续）。到期后 15 天内没续，评论、用户、私信会被清空。");
        tip.setTextSize(11f);
        tip.setTextColor(Skin.inkFaint(this));
        tip.setLineSpacing(dp(3), 1f);
        tip.setPadding(0, dp(10), 0, 0);
        card.addView(tip);

        LinearLayout acts = new LinearLayout(this);
        acts.setOrientation(LinearLayout.HORIZONTAL);
        acts.setGravity(Gravity.CENTER_VERTICAL);
        acts.setPadding(0, dp(10), 0, 0);
        TextView go = new TextView(this);
        go.setText("去控制台续费 ›");
        go.setTextSize(13f);
        go.setTextColor(Skin.brandDeep(this));
        go.setPadding(0, dp(4), 0, dp(4));
        go.setOnClickListener(v -> openConsole());
        acts.addView(go, new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        TextView fix = new TextView(this);
        fix.setText("校准到期日");
        fix.setTextSize(11.5f);
        fix.setTextColor(Skin.inkFaint(this));
        fix.setPadding(dp(12), dp(6), 0, dp(6));
        fix.setOnClickListener(v -> editExpire());
        acts.addView(fix);
        card.addView(acts);
    }

    private void openConsole() {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, android.net.Uri.parse(
                    "https://console.cloud.tencent.com/tcb/env/index?envId=blog-comments-d2gksh59ma1ca2251")));
        } catch (Exception e) {
            Toast.makeText(this, "没找到浏览器", Toast.LENGTH_SHORT).show();
        }
    }

    /** 续费之后到期日变了，自己改一下，卡片和天数就跟着走。 */
    private void editExpire() {
        Prefs p = Prefs.get(this);
        java.text.SimpleDateFormat f =
                new java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.CHINA);
        AppDialog.prompt(this, "校准到期日", "填控制台里显示的到期日期", "2027-06-14",
                f.format(new java.util.Date(p.planExpire())), (dialog, text) -> {
                    try {
                        java.util.Date d = f.parse(text.trim());
                        if (d == null) throw new Exception();
                        p.setPlanExpire(d.getTime() + 86399999L);
                        dialog.dismiss();
                        paint();
                    } catch (Exception e) {
                        Toast.makeText(this, "日期格式要像 2027-06-14", Toast.LENGTH_SHORT).show();
                    }
                });
    }

    private void checkUpdate() {
        AppDialog.sheet(SectionActivity.this, "检查更新", "正在问 GitHub 要最新版本…",
                new String[]{"知道了"}, -1, i -> {});
        UpdateManager.check(SectionActivity.this, new UpdateManager.CheckCallback() {
            @Override public void onUpdate(UpdateManager.Info info) {
                UpdateDialog.show(SectionActivity.this, info);
            }

            @Override public void onLatest() {
                Toast.makeText(SectionActivity.this, "已经是最新版 v" + BuildConfig.VERSION_NAME,
                        Toast.LENGTH_SHORT).show();
            }

            @Override public void onError(String message) {
                Toast.makeText(SectionActivity.this, "检查失败：" + message, Toast.LENGTH_SHORT).show();
            }
        });
    }

    private String githubDesc() {
        Prefs p = Prefs.get(this);
        if (p.token().isEmpty()) return "还没授权 · 发布和改稿前先授权一次";
        if (p.owner().isEmpty() || p.repo().isEmpty()) return "已授权 · 仓库还没识别";
        return "已授权 · " + p.owner() + "/" + p.repo();
    }

    private void askGithub() {
        GhLogin.start(this, new GhLogin.Done() {
            @Override public void ok(String token) {
                Toast.makeText(SectionActivity.this, "GitHub 已授权，可以发布和改稿了", Toast.LENGTH_SHORT).show();
                paint();
            }

            @Override public void fail(String message) {
                Toast.makeText(SectionActivity.this, message, Toast.LENGTH_LONG).show();
                paint();
            }
        });
    }

    private void addRow(LinearLayout card, String title, String desc, View.OnClickListener click, boolean divider) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setBackgroundResource(R.drawable.bg_dm_row);
        row.setPadding(dp(16), dp(14), dp(14), dp(14));
        row.setOnClickListener(click);

        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        TextView t = new TextView(this);
        t.setText(title);
        t.setTextSize(14f);
        t.setTextColor(Skin.ink(this));
        col.addView(t);
        // 不再显示灰色说明小字，只保留主标题
        row.addView(col, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        TextView arrow = new TextView(this);
        arrow.setText("›");
        arrow.setTextSize(17f);
        arrow.setTextColor(Skin.inkFaint(this));
        arrow.setPadding(dp(8), 0, dp(2), 0);
        row.addView(arrow);

        card.addView(row, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        if (divider) {
            View line = new View(this);
            line.setBackgroundColor(Skin.line(this));
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, Math.max(1, dp(0.7f)));
            lp.leftMargin = dp(16);
            card.addView(line, lp);
        }
    }

    private int dp(float v) {
        return Math.round(getResources().getDisplayMetrics().density * v);
    }
}
