package io.github.zxcv10336.blogadmin;

import android.graphics.Typeface;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import com.google.android.material.appbar.MaterialToolbar;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** 博主审稿台：待审优先，点开看全文，一键发布上线或写理由退回。 */
public class SubmissionsActivity extends SubmitActivity {

    private LinearLayout list;
    private TextView state;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_submissions);

        MaterialToolbar toolbar = findViewById(R.id.toolbar);
        padTop(toolbar);
        padBottom(findViewById(R.id.scroll));
        toolbar.setNavigationOnClickListener(v -> finish());

        Account.init(this);
        if (!Account.isAdmin()) {
            Toast.makeText(this, "只有博主能审稿", Toast.LENGTH_SHORT).show();
            finish();
            return;
        }

        list = findViewById(R.id.subs_list);
        state = findViewById(R.id.subs_state);
        load();
    }

    @Override
    protected void load() {
        state.setText("读取中…");
        Comments.submitList(new Comments.SubmitListCb() {
            @Override public void ok(List<Comments.Submit> items) {
                List<Comments.Submit> sorted = new ArrayList<>(items);
                Collections.sort(sorted, (a, b) -> {
                    int pa = "pending".equals(a.status) ? 0 : 1;
                    int pb = "pending".equals(b.status) ? 0 : 1;
                    if (pa != pb) return pa - pb;
                    return Long.compare(b.createdAt, a.createdAt);
                });
                int pending = 0;
                for (Comments.Submit s : items) if ("pending".equals(s.status)) pending++;
                state.setText(items.isEmpty() ? "还没有人投稿"
                        : "共 " + items.size() + " 篇 · 待审 " + pending);
                render(sorted);
            }

            @Override public void fail(String message) {
                state.setText("读取失败：" + message);
            }
        });
    }

    @Override
    protected void render(List<Comments.Submit> items) {
        list.removeAllViews();
        if (items.isEmpty()) {
            TextView empty = new TextView(this);
            empty.setText("投稿箱是空的。读者在「我的 · 投稿」写稿后会出现在这里。");
            empty.setTextSize(11.5f);
            empty.setTextColor(getColor(R.color.ink_soft));
            empty.setLineSpacing(dp(4), 1f);
            empty.setPadding(0, dp(10), 0, 0);
            list.addView(empty);
            return;
        }
        for (Comments.Submit s : items) list.addView(row(s));
    }

    private View row(final Comments.Submit s) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setBackgroundResource(R.drawable.bg_glass_sheet);
        int pad = dp(14);
        box.setPadding(pad, pad, pad, pad);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(10);
        box.setLayoutParams(lp);

        LinearLayout head = new LinearLayout(this);
        head.setOrientation(LinearLayout.HORIZONTAL);
        head.setGravity(Gravity.CENTER_VERTICAL);

        TextView t = new TextView(this);
        t.setText(titleOf(s));
        t.setTextSize(13.5f);
        t.setTextColor(getColor(R.color.ink));
        t.setTypeface(t.getTypeface(), Typeface.BOLD);
        head.addView(t, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        TextView chip = new TextView(this);
        chip.setText(stateText(s));
        chip.setTextSize(10f);
        chip.setTextColor(stateColor(s));
        chip.setBackgroundResource(R.drawable.bg_chip_line);
        chip.setPadding(dp(8), dp(2), dp(8), dp(2));
        head.addView(chip);
        box.addView(head);

        TextView meta = new TextView(this);
        meta.setText("投稿人 " + (s.name.isEmpty() ? "匿名读者" : s.name) + "  ·  "
                + U.DATE.format(new java.util.Date(s.createdAt)) + "  ·  "
                + (s.isMoment() ? "说说" : count(s.content) + " 字"));
        meta.setTextSize(10f);
        meta.setTextColor(getColor(R.color.ink_soft));
        meta.setPadding(0, dp(4), 0, 0);
        box.addView(meta);

        if (!s.intro.isEmpty()) {
            TextView intro = new TextView(this);
            intro.setText(s.intro);
            intro.setTextSize(11f);
            intro.setTextColor(getColor(R.color.ink_soft));
            intro.setPadding(0, dp(4), 0, 0);
            intro.setMaxLines(2);
            intro.setEllipsize(android.text.TextUtils.TruncateAt.END);
            box.addView(intro);
        }

        box.setOnClickListener(v -> showDetail(s, "pending".equals(s.status)));
        return box;
    }
}
