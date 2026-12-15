package io.github.zxcv10336.blogadmin;

import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.fragment.app.Fragment;

import com.google.android.material.floatingactionbutton.ExtendedFloatingActionButton;

import io.github.zxcv10336.blogadmin.ui.BaseActivity;
import io.github.zxcv10336.blogadmin.ui.DmFragment;
import io.github.zxcv10336.blogadmin.ui.MeFragment;
import io.github.zxcv10336.blogadmin.ui.PostsFragment;

/**
 * 主壳：纸面抬头 + 三个页签（文章 / 消息 / 我的）。
 * 写文章只在文章页出现，评论管理收进「我的」，顶栏只留刷新。
 */
public class MainActivity extends BaseActivity {

    public interface Refreshable {
        void refresh();
    }

    private static final int TAB_POSTS = 0;
    private static final int TAB_DM = 1;
    private static final int TAB_ME = 2;

    private PostsFragment postsFragment;
    private DmFragment dmFragment;
    private MeFragment meFragment;
    private Fragment shown;
    private int tab = TAB_POSTS;

    private ExtendedFloatingActionButton fab;
    private TextView headerSite;
    private TextView navBadge;
    private boolean prompted = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        View header = findViewById(R.id.header);
        padTop(header);
        padBottom(findViewById(R.id.nav));

        headerSite = findViewById(R.id.header_site);
        headerSite.setText("读者端");


        ImageButton refresh = findViewById(R.id.btn_refresh);
        refresh.setOnClickListener(v -> {
            if (tab == TAB_POSTS && postsFragment != null) postsFragment.refresh();
            else if (tab == TAB_DM && dmFragment != null) dmFragment.refresh();
        });

        findViewById(R.id.header_login).setOnClickListener(v ->
                startActivity(new Intent(this, LoginActivity.class)));

        fab = findViewById(R.id.fab);
        fab.setOnClickListener(v -> startActivity(new Intent(this, EditActivity.class)));

        navBadge = findViewById(R.id.nav_dm_badge);
        Notify.setOnNew(this::refreshDmBadge);

        postsFragment = new PostsFragment();
        dmFragment = new DmFragment();
        dmFragment.setUnreadListener(n -> {
            if (navBadge == null) return;
            navBadge.setVisibility(n > 0 ? View.VISIBLE : View.GONE);
            navBadge.setText(n > 99 ? "99+" : String.valueOf(n));
        });
        meFragment = new MeFragment();

        getSupportFragmentManager().beginTransaction()
                .add(R.id.container, postsFragment, "posts")
                .add(R.id.container, dmFragment, "dm").hide(dmFragment)
                .add(R.id.container, meFragment, "me").hide(meFragment)
                .commit();
        shown = postsFragment;
        paintNav();
        openFromIntent(getIntent());

        findViewById(R.id.nav_posts).setOnClickListener(v -> switchTab(TAB_POSTS));
        findViewById(R.id.nav_dm).setOnClickListener(v -> switchTab(TAB_DM));
        findViewById(R.id.nav_me).setOnClickListener(v -> switchTab(TAB_ME));

        UpdateManager.checkOnLaunch(this);

        // 第一次打开先过登录页：博客账号→读者端，博主账号→管理端，GitHub 只授权写权限
        if (!Account.loggedIn() && !Prefs.get(this).loginSeen()) {
            startActivity(new Intent(this, LoginActivity.class));
        }
    }

    /** 「我的」里点消息时直接落在消息页签。 */
    private void openFromIntent(Intent intent) {
        if (intent == null) return;
        int t = intent.getIntExtra("tab", -1);
        if (t == TAB_DM) switchTab(TAB_DM);
        else if (t == TAB_ME) switchTab(TAB_ME);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        openFromIntent(intent);
    }

    private void switchTab(int next) {
        if (tab == next) {
            if (next == TAB_POSTS && postsFragment != null) postsFragment.refresh();
            if (next == TAB_DM && dmFragment != null) dmFragment.refresh();
            return;
        }
        Fragment target = next == TAB_POSTS ? postsFragment : next == TAB_DM ? dmFragment : meFragment;
        if (target != null && target != shown) {
            getSupportFragmentManager().beginTransaction()
                    .hide(shown).show(target).commit();
            shown = target;
        }
        tab = next;
        paintNav();
    }

    private void paintNav() {
        int on = Skin.brand(this);
        int off = Skin.inkSoft(this);
        // 选中的页签铺一层淡主色胶囊，未选中的透明
        findViewById(R.id.nav_posts).setBackgroundResource(
                tab == TAB_POSTS ? R.drawable.bg_nav_pill : 0);
        findViewById(R.id.nav_dm).setBackgroundResource(
                tab == TAB_DM ? R.drawable.bg_nav_pill : 0);
        findViewById(R.id.nav_me).setBackgroundResource(
                tab == TAB_ME ? R.drawable.bg_nav_pill : 0);
        tint(R.id.iv_posts, R.id.tv_posts, tab == TAB_POSTS, on, off);
        tint(R.id.iv_dm, R.id.tv_dm, tab == TAB_DM, on, off);
        tint(R.id.iv_me, R.id.tv_me, tab == TAB_ME, on, off);
        // 只有博主身份、且没切到读者视角、并且授权过 GitHub 才有写权限
        boolean canWrite = Account.isAdmin()
                && !Prefs.get(this).readerMode()
                && !Prefs.get(this).token().isEmpty();
        if (fab != null) fab.setVisibility(tab == TAB_POSTS && canWrite ? View.VISIBLE : View.GONE);
    }

    private void tint(int iconId, int labelId, boolean selected, int on, int off) {
        ImageView icon = findViewById(iconId);
        TextView label = findViewById(labelId);
        int color = selected ? on : off;
        if (icon != null) icon.setColorFilter(color);
        if (label != null) label.setTextColor(color);
    }

    @Override
    protected void onResume() {
        super.onResume();
        Account.init(this);
        refreshRoleUi();
        refreshDmBadge();
        BgPoll.schedule(this);
        if (!Prefs.get(this).configured() && !prompted) {
            prompted = true;
            Intent i = new Intent(this, io.github.zxcv10336.blogadmin.ui.SectionActivity.class);
            i.putExtra(io.github.zxcv10336.blogadmin.ui.SectionActivity.EXTRA,
                    io.github.zxcv10336.blogadmin.ui.SectionActivity.SITE);
            startActivity(i);
        }
    }

    /** 顶栏写清当前是哪一端，博主/读者切换后立刻跟着变。 */
    public void refreshRoleUi() {
        if (headerSite == null) return;
        boolean admin = Account.isAdmin() && !Prefs.get(this).readerMode();
        headerSite.setText(admin ? "管理端" : "读者端");
        View login = findViewById(R.id.header_login);
        if (login != null) login.setVisibility(Account.loggedIn() ? View.GONE : View.VISIBLE);
        paintNav();
    }

    /** 底部消息页签的红点：评论回复 + 私信未读一起算。 */
    public void refreshDmBadge() {
        if (navBadge == null) return;
        if (!Account.loggedIn()) {
            navBadge.setVisibility(View.GONE);
            return;
        }
        // 评论回复 + 私信一起算，两种消息都提醒
        final int[] total = {0};
        final int[] done = {0};
        Comments.notices(new Comments.NoticesCb() {
            @Override public void ok(java.util.List<Comments.Notice> items, int unread) {
                total[0] += unread;
                if (++done[0] == 2) paintBadge(total[0]);
            }

            @Override public void fail(String message) {
                if (++done[0] == 2) paintBadge(total[0]);
            }
        });
        Comments.dmCheck(new Comments.PingCb() {
            @Override public void ok(int unread, Comments.DmPing latest) {
                total[0] += unread;
                if (++done[0] == 2) paintBadge(total[0]);
            }

            @Override public void fail(String message) {
                if (++done[0] == 2) paintBadge(total[0]);
            }
        });
    }

    private void paintBadge(int n) {
        if (navBadge == null) return;
        navBadge.setVisibility(n > 0 ? View.VISIBLE : View.GONE);
        navBadge.setText(n > 99 ? "99+" : String.valueOf(n));
    }

    private String hostOf(String site) {
        return site.replace("https://", "").replace("http://", "");
    }

    public void openPost(Post post) {
        Intent i = new Intent(this, ReadActivity.class);
        i.putExtra("path", post.path);
        i.putExtra("title", post.title);
        i.putExtra("date", post.date);
        startActivity(i);
    }

    public void editPost(Post post) {
        Intent i = new Intent(this, EditActivity.class);
        i.putExtra("path", post.path);
        startActivity(i);
    }
}
