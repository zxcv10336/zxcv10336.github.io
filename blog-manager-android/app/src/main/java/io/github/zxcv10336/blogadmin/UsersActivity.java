package io.github.zxcv10336.blogadmin;

import android.graphics.Typeface;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import com.google.android.material.appbar.MaterialToolbar;
import com.google.android.material.dialog.MaterialAlertDialogBuilder;

import java.util.List;

import io.github.zxcv10336.blogadmin.ui.AppDialog;
import io.github.zxcv10336.blogadmin.ui.Av;
import io.github.zxcv10336.blogadmin.ui.BaseActivity;

/** 注册用户一览：看注册天数、评论数，可以拉黑（禁令）或彻底删号。 */
public class UsersActivity extends BaseActivity {

    private LinearLayout list;
    private TextView state;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_users);

        MaterialToolbar toolbar = findViewById(R.id.toolbar);
        padTop(toolbar);
        padBottom(findViewById(R.id.scroll));
        toolbar.setNavigationOnClickListener(v -> finish());

        Account.init(this);
        if (!Account.isAdmin()) {
            Toast.makeText(this, "只有博主能看注册用户", Toast.LENGTH_SHORT).show();
            finish();
            return;
        }
        list = findViewById(R.id.users_list);
        state = findViewById(R.id.users_state);
        load();
    }

    private void load() {
        state.setText("读取中…");
        Comments.users(new Comments.UsersCb() {
            @Override public void ok(List<Comments.User> items) {
                int blocked = 0;
                for (Comments.User u : items) if (u.blocked) blocked++;
                state.setText("共 " + items.size() + " 个账号" + (blocked > 0 ? " · 已拉黑 " + blocked : ""));
                render(items);
            }

            @Override public void fail(String message) {
                state.setText("读取失败：" + message);
            }
        });
    }

    private void render(List<Comments.User> items) {
        list.removeAllViews();
        for (Comments.User u : items) list.addView(row(u));
    }

    private View row(final Comments.User u) {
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

        TextView av = new TextView(this);
        av.setGravity(Gravity.CENTER);
        av.setIncludeFontPadding(false);
        Av.bind(av, u.name, u.avatar, 13f);
        head.addView(av, new LinearLayout.LayoutParams(dp(38), dp(38)));

        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams clp = new LinearLayout.LayoutParams(0,
                LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        clp.leftMargin = dp(10);
        head.addView(col, clp);

        TextView name = new TextView(this);
        name.setText(u.name + (u.isAdmin() ? " · 博主" : ""));
        name.setTextSize(13.5f);
        name.setTextColor(Skin.ink(this));
        name.setTypeface(name.getTypeface(), Typeface.BOLD);
        col.addView(name);

        TextView meta = new TextView(this);
        long days = u.createdAt <= 0 ? 0 : Math.max(1,
                (System.currentTimeMillis() - u.createdAt) / 86400000L);
        meta.setText(u.email + "  ·  注册 " + days + " 天  ·  评论 " + u.comments);
        meta.setTextSize(10f);
        meta.setTextColor(Skin.inkSoft(this));
        meta.setPadding(0, dp(3), 0, 0);
        col.addView(meta);

        if (u.blocked) {
            TextView flag = new TextView(this);
            flag.setText("已拉黑" + (u.blockReason.isEmpty() ? "" : "：" + u.blockReason));
            flag.setTextSize(10f);
            flag.setTextColor(Skin.brand(this));
            flag.setPadding(0, dp(3), 0, 0);
            col.addView(flag);
        }
        box.addView(head);

        LinearLayout actions = new LinearLayout(this);
        actions.setOrientation(LinearLayout.HORIZONTAL);
        actions.setPadding(0, dp(10), 0, 0);
        actions.addView(chip(u.isAdmin() ? "取消博主" : "设为博主", Skin.brand(this),
                v -> toggleRole(u)));
        actions.addView(chip(u.blocked ? "解除拉黑" : "拉黑", u.isAdmin() ? Skin.inkFaint(this) : Skin.warn(this),
                v -> toggleBlock(u)));
        actions.addView(chip("发私信", Skin.brandDeep(this),
                v -> DmChatActivity.open(this, u.uid, u.name)));
        actions.addView(chip("删除账号", Skin.brand(this), v -> askDelete(u)));
        box.addView(actions);
        return box;
    }

    private TextView chip(String text, int color, View.OnClickListener click) {
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextSize(11f);
        t.setTextColor(color);
        t.setBackgroundResource(R.drawable.bg_chip_line);
        t.setPadding(dp(10), dp(4), dp(10), dp(4));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.rightMargin = dp(8);
        t.setLayoutParams(lp);
        t.setOnClickListener(click);
        return t;
    }

    /** 设为博主 / 取消博主：走后端 grant，按邮箱改角色。 */
    private void toggleRole(final Comments.User u) {
        final boolean toAdmin = !u.isAdmin();
        if (u.email == null || u.email.isEmpty()) {
            Toast.makeText(this, "这个账号没有邮箱，改不了角色", Toast.LENGTH_SHORT).show();
            return;
        }
        if (u.email.equalsIgnoreCase(Account.email())) {
            Toast.makeText(this, "不能改自己的角色", Toast.LENGTH_SHORT).show();
            return;
        }
        AppDialog.confirm(this, toAdmin ? "设为博主？" : "取消博主？",
                toAdmin ? u.name + " 将获得置顶、删除评论和账号管理权限。"
                        : u.name + " 将失去后台管理权限。",
                toAdmin ? "设为博主" : "取消", toAdmin, () ->
                        Comments.grant(u.email, toAdmin ? "admin" : "user", new Comments.DoneCb() {
                            @Override public void ok() {
                                Toast.makeText(UsersActivity.this,
                                        toAdmin ? "已设为博主" : "已取消博主", Toast.LENGTH_SHORT).show();
                                load();
                            }

                            @Override public void fail(String message) {
                                Toast.makeText(UsersActivity.this, "操作失败：" + message,
                                        Toast.LENGTH_SHORT).show();
                            }
                        }));
    }

    private void toggleBlock(final Comments.User u) {
        if (u.isAdmin()) {
            Toast.makeText(this, "博主账号不能拉黑", Toast.LENGTH_SHORT).show();
            return;
        }
        if (u.blocked) {
            Comments.block(u.uid, false, "", new Comments.DoneCb() {
                @Override public void ok() {
                    Toast.makeText(UsersActivity.this, "已解除拉黑", Toast.LENGTH_SHORT).show();
                    load();
                }

                @Override public void fail(String message) {
                    Toast.makeText(UsersActivity.this, "操作失败：" + message, Toast.LENGTH_SHORT).show();
                }
            });
            return;
        }
        final EditText reason = new EditText(this);
        reason.setHint("原因，会写进黑名单（可留空）");
        reason.setInputType(InputType.TYPE_CLASS_TEXT);
        int pad = dp(18);
        reason.setPadding(pad, dp(6), pad, 0);
        new MaterialAlertDialogBuilder(this)
                .setTitle("拉黑 " + u.name + "？")
                .setMessage("拉黑后他会被踢下线，无法登录、评论、私信和投稿。")
                .setView(reason)
                .setNegativeButton("取消", null)
                .setPositiveButton("拉黑", (d, w) -> Comments.block(u.uid, true,
                        reason.getText().toString().trim(), new Comments.DoneCb() {
                            @Override public void ok() {
                                Toast.makeText(UsersActivity.this, "已拉黑", Toast.LENGTH_SHORT).show();
                                load();
                            }

                            @Override public void fail(String message) {
                                Toast.makeText(UsersActivity.this, "操作失败：" + message, Toast.LENGTH_SHORT).show();
                            }
                        }))
                .show();
    }

    private void askDelete(final Comments.User u) {
        if (u.isAdmin()) {
            Toast.makeText(this, "博主账号不能删除", Toast.LENGTH_SHORT).show();
            return;
        }
        new MaterialAlertDialogBuilder(this)
                .setTitle("删除账号 " + u.name + "？")
                .setMessage("账号、登录态、评论、私信、投稿会一起清掉，不能恢复。只想禁止发言就选拉黑。")
                .setNegativeButton("取消", null)
                .setPositiveButton("彻底删除", (d, w) -> Comments.userDelete(u.uid, new Comments.DoneCb() {
                    @Override public void ok() {
                        Toast.makeText(UsersActivity.this, "已删除", Toast.LENGTH_SHORT).show();
                        load();
                    }

                    @Override public void fail(String message) {
                        Toast.makeText(UsersActivity.this, "删除失败：" + message, Toast.LENGTH_SHORT).show();
                    }
                }))
                .show();
    }

    private int dp(int v) {
        return Math.round(getResources().getDisplayMetrics().density * v);
    }
}
