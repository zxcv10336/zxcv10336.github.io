package io.github.zxcv10336.blogadmin;

import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.google.android.material.appbar.MaterialToolbar;
import com.google.android.material.dialog.MaterialAlertDialogBuilder;

import java.util.List;

import io.github.zxcv10336.blogadmin.ui.BaseActivity;

/**
 * 仪表盘：评论 / 私信 / 计数这几套后端，谁活着、谁在用、谁停服了，
 * 一张页面看完；点一下就能换，长按改地址。
 */
public class BackendsActivity extends BaseActivity {

    private LinearLayout list;
    private TextView state;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_backends);

        // 后端地址和额度是站点命门，只有博主能进
        if (!Account.canManageSite()) {
            android.widget.Toast.makeText(this, "只有博主能改后端", android.widget.Toast.LENGTH_SHORT).show();
            finish();
            return;
        }

        MaterialToolbar toolbar = findViewById(R.id.toolbar);
        padTop(toolbar);
        padBottom(findViewById(R.id.scroll));
        toolbar.setNavigationOnClickListener(v -> finish());

        list = findViewById(R.id.bk_list);
        state = findViewById(R.id.bk_state);
        paint();
        probe();
    }

    private void probe() {
        state.setText("正在探测…");
        Backends.probeAll(this, all -> {
            paint();
            int up = 0;
            for (Backends.B b : all) if (b.status == Backends.OK) up++;
            state.setText(up == 0
                    ? "共 " + all.size() + " 套，现在没有一套可用 · 点一张填地址"
                    : "共 " + all.size() + " 套，可用 " + up + " 套 · 点一下换用，长按改地址");
        });
    }

    private void paint() {
        List<Backends.B> all = Backends.list(this);
        Backends.B act = Backends.active(this);
        list.removeAllViews();
        for (Backends.B b : all) {
            try {
                addCard(b, act != null && b.id.equals(act.id));
            } catch (Throwable ignored) {
                // 单张卡出问题不影响其他后端显示
            }
        }
        if (act != null) {
            String fb = io.github.zxcv10336.blogadmin.Comments.fallbackNote();
            state.setText("共 " + all.size() + " 套 · 已选 " + act.name
                    + (fb == null || fb.isEmpty() ? " · 点一下换用，长按改地址" : " · " + fb));
        } else {
            state.setText("共 " + all.size() + " 套 · 都还没填地址，点一张填上就能用");
        }
    }

    private void addCard(Backends.B b, boolean active) {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackgroundResource(R.drawable.bg_glass_sheet);
        int p = dp(14);
        card.setPadding(p, p, p, p);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = dp(10);
        list.addView(card, lp);

        LinearLayout head = new LinearLayout(this);
        head.setOrientation(LinearLayout.HORIZONTAL);
        head.setGravity(Gravity.CENTER_VERTICAL);
        card.addView(head);

        // 状态点
        View dot = new View(this);
        GradientDrawable dg = new GradientDrawable();
        dg.setShape(GradientDrawable.OVAL);
        dg.setColor(dotColor(b));
        dot.setBackground(dg);
        LinearLayout.LayoutParams dlp = new LinearLayout.LayoutParams(dp(8), dp(8));
        dlp.rightMargin = dp(9);
        head.addView(dot, dlp);

        TextView name = new TextView(this);
        name.setText(b.name);
        name.setTextSize(14.5f);
        name.setTextColor(Skin.ink(this));
        head.addView(name, new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        if (active && b.configured()) {
            TextView tag = new TextView(this);
            tag.setText("在用");
            tag.setTextSize(10.5f);
            tag.setTextColor(Skin.brand(this));
            tag.setPadding(dp(7), dp(2), dp(7), dp(3));
            GradientDrawable bg = new GradientDrawable();
            bg.setCornerRadius(dp(20));
            bg.setColor(Skin.alpha(Skin.brand(this), 0.12f));
            tag.setBackground(bg);
            head.addView(tag);
        }

        TextView st = new TextView(this);
        st.setText(statusLine(b));
        st.setTextSize(11.5f);
        st.setTextColor(b.status == Backends.OK ? Skin.inkSoft(this)
                : b.status == Backends.EMPTY ? Skin.inkFaint(this) : Skin.bad(this));
        st.setPadding(0, dp(8), 0, 0);
        card.addView(st);

        String url = b.url == null || b.url.isEmpty() ? "还没填地址" : shortUrl(b.url);
        TextView u = new TextView(this);
        u.setText(url);
        u.setTextSize(10.5f);
        u.setTextColor(Skin.inkFaint(this));
        u.setPadding(0, dp(3), 0, 0);
        card.addView(u);

        card.setOnClickListener(v -> {
            if (!b.configured()) {
                edit(b, true);
                return;
            }
            Backends.setActive(this, b.id);
            io.github.zxcv10336.blogadmin.Comments.clearDown(b.id);
            U.toast(this, b.status == Backends.DOWN
                    ? "已设为在用；它现在连不上，请求会临时兜底，选择不会自己变"
                    : "已换用 " + b.name);
            paint();
            probe();
        });
        card.setOnLongClickListener(v -> {
            edit(b, false);
            return true;
        });
    }

    private String statusLine(Backends.B b) {
        if (!b.configured()) {
            return "未配置 · 点一下填地址开始用";
        }
        if (b.status == Backends.OK) {
            return "运行正常" + ("abacus".equals(b.kind) ? " · 无服务器计数，用不完" : "");
        }
        if (b.status == Backends.DOWN) {
            return "不可用：" + (b.note.isEmpty() ? "连不上" : b.note)
                    + " · 会自动兜底，但不会改你的选择";
        }
        return "还没测";
    }

    private int dotColor(Backends.B b) {
        if (!b.configured()) return Skin.alpha(Skin.inkFaint(this), 0.45f);
        if (b.status == Backends.OK) return Skin.ok(this);
        if (b.status == Backends.DOWN) return Skin.bad(this);
        return Skin.warn(this);
    }

    private void edit(Backends.B b, boolean autoFill) {
        EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_TEXT_VARIATION_URI);
        input.setHint("https://…/comments");
        input.setText(b.url == null ? "" : b.url);
        input.setTextSize(13f);
        input.setSingleLine(false);
        int p = dp(20);
        input.setPadding(p, dp(10), p, dp(10));

        String hint = "edge".equals(b.kind)
                ? "填 Supabase 边缘函数或 Cloudflare Worker 的地址，协议和 CloudBase 一样（POST {action:…}）。"
                : "CloudBase 云函数里 comments 的完整地址。";
        if (autoFill && "cloudbase".equals(b.kind)) hint = "这是编译进包的地址，可以换成你自己部署的。";
        if ("abacus".equals(b.kind)) hint = "无服务器计数器，一般不用改。";

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(p, dp(6), p, 0);
        TextView t = new TextView(this);
        t.setText(hint);
        t.setTextSize(11f);
        t.setTextColor(Skin.inkFaint(this));
        t.setPadding(0, 0, 0, dp(6));
        box.addView(t);
        box.addView(input);

        new MaterialAlertDialogBuilder(this)
                .setTitle(b.name)
                .setView(box)
                .setNegativeButton("取消", null)
                .setNeutralButton("清空", (d, w) -> {
                    b.url = "";
                    saveUrl(b, "");
                    paint();
                })
                .setPositiveButton("保存", (d, w) -> {
                    saveUrl(b, input.getText().toString().trim());
                    paint();
                    probe();
                })
                .show();
    }

    private void saveUrl(Backends.B b, String url) {
        List<Backends.B> all = Backends.list(this);
        for (Backends.B x : all) if (x.id.equals(b.id)) x.url = url;
        Backends.save(this, all);
    }

    private String shortUrl(String url) {
        String s = url.replace("https://", "").replace("http://", "");
        return s.length() > 46 ? s.substring(0, 44) + "…" : s;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
