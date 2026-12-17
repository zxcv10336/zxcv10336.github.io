package io.github.zxcv10336.blogadmin.ui;

import android.content.Intent;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.fragment.app.Fragment;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import java.util.List;

import io.github.zxcv10336.blogadmin.Account;
import io.github.zxcv10336.blogadmin.Comments;
import io.github.zxcv10336.blogadmin.DmActivity;
import io.github.zxcv10336.blogadmin.DmChatActivity;
import io.github.zxcv10336.blogadmin.R;
import io.github.zxcv10336.blogadmin.ReadActivity;

/**
 * 消息：底部第二个页签。上面是评论与回复，下面是私信会话，
 * 两边未读加起来就是底栏图标上的角标数字。
 */
public class DmFragment extends Fragment {

    public interface Unread {
        void onUnread(int n);
    }

    private RecyclerView list;
    private TextView state;
    private TextView empty;
    private TextView newBtn;
    private TextView readAll;
    private MsgFeedAdapter adapter;
    private Unread unreadCb;
    private int seq = 0;

    private List<Comments.Notice> notices;
    private List<Comments.DmConv> convs;
    private int noticeUnread = 0;
    private int dmUnread = 0;

    public void setUnreadListener(Unread cb) { this.unreadCb = cb; }

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container,
                             @Nullable Bundle savedInstanceState) {
        View root = inflater.inflate(R.layout.fragment_dm, container, false);
        list = root.findViewById(R.id.dm_list);
        state = root.findViewById(R.id.dm_state);
        empty = root.findViewById(R.id.dm_empty);
        newBtn = root.findViewById(R.id.dm_new);
        readAll = root.findViewById(R.id.dm_read_all);

        list.setLayoutManager(new LinearLayoutManager(getContext()));
        adapter = new MsgFeedAdapter(this::openNotice,
                t -> DmChatActivity.open(requireContext(), t.uid, t.name));
        list.setAdapter(adapter);

        newBtn.setOnClickListener(v -> pickPeer());
        readAll.setOnClickListener(v -> {
            readAll.setVisibility(View.GONE);
            Comments.noticeRead("", new Comments.DoneCb() {
                @Override public void ok() { refresh(); }
                @Override public void fail(String message) { toast(message); }
            });
        });
        return root;
    }

    @Override
    public void onResume() {
        super.onResume();
        refresh();
    }

    public void refresh() {
        if (state == null) return;
        Account.init(requireContext());
        newBtn.setVisibility(Account.isAdmin() && !Prefs().readerMode() ? View.VISIBLE : View.GONE);
        if (!Account.loggedIn()) {
            notices = null;
            convs = null;
            adapter.set(null, null);
            state.setText("未登录");
            empty.setVisibility(View.VISIBLE);
            empty.setText("到「我的」用博客账号登录后，\n评论回复和私信都会出现在这里。");
            readAll.setVisibility(View.GONE);
            if (unreadCb != null) unreadCb.onUnread(0);
            return;
        }
        final int mine = ++seq;
        state.setText("读取中…");
        Comments.notices(new Comments.NoticesCb() {
            @Override public void ok(List<Comments.Notice> items, int unread) {
                if (mine != seq || !isAdded()) return;
                notices = items;
                noticeUnread = unread;
                paint();
            }

            @Override public void fail(String message) {
                if (mine != seq || !isAdded()) return;
                notices = null;
                noticeUnread = 0;
                state.setText("评论回复读取失败：" + message);
                paint();
            }
        });
        Comments.threads(new Comments.ThreadsCb() {
            @Override public void ok(List<Comments.DmConv> items, int unread) {
                if (mine != seq || !isAdded()) return;
                convs = items;
                dmUnread = unread;
                paint();
            }

            @Override public void fail(String message) {
                if (mine != seq || !isAdded()) return;
                convs = null;
                dmUnread = 0;
                paint();
            }
        });
    }

    private void paint() {
        if (!isAdded() || adapter == null) return;
        boolean hasNotice = notices != null && !notices.isEmpty();
        boolean hasConv = convs != null && !convs.isEmpty();
        adapter.set(notices, convs);
        int total = noticeUnread + dmUnread;
        if (unreadCb != null) unreadCb.onUnread(total);
        readAll.setVisibility(hasNotice && noticeUnread > 0 ? View.VISIBLE : View.GONE);
        empty.setVisibility(hasNotice || hasConv ? View.GONE : View.VISIBLE);
        if (!hasNotice && !hasConv) {
            empty.setText(Account.isAdmin() && !Prefs().readerMode()
                    ? "还没有消息\n有人评论或回复、读者发私信，都会出现在这里"
                    : "还没有消息\n有人回复你的评论或给你发私信，会出现在这里");
        }
        StringBuilder sb = new StringBuilder();
        if (hasNotice) sb.append(notices.size()).append(" 条回复");
        if (hasConv) {
            if (sb.length() > 0) sb.append(" · ");
            sb.append(convs.size()).append(" 个私信会话");
        }
        if (total > 0) {
            if (sb.length() > 0) sb.append(" · ");
            sb.append(total).append(" 条未读");
        }
        state.setText(sb.toString());
    }

    /** 点一条回复：先标已读，再直接跳到那篇文章。 */
    private void openNotice(Comments.Notice n) {
        Comments.noticeRead(n.id, new Comments.DoneCb() {
            @Override public void ok() {
                if (isAdded()) refresh();
                markReadLocally(n);
            }

            @Override public void fail(String message) { markReadLocally(n); }
        });
        String page = n.page == null ? "" : n.page;
        if (page.isEmpty()) return;
        Intent i = new Intent(requireContext(), ReadActivity.class);
        i.putExtra("path", page);
        i.putExtra("title", "");
        i.putExtra("date", "");
        startActivity(i);
    }

    private void markReadLocally(Comments.Notice n) {
        n.read = true;
        if (noticeUnread > 0) noticeUnread--;
        if (adapter != null) adapter.notifyDataSetChanged();
        if (unreadCb != null) unreadCb.onUnread(noticeUnread + dmUnread);
    }

    private void toast(String message) {
        if (isAdded()) android.widget.Toast.makeText(requireContext(), message,
                android.widget.Toast.LENGTH_SHORT).show();
    }

    private io.github.zxcv10336.blogadmin.Prefs Prefs() {
        return io.github.zxcv10336.blogadmin.Prefs.get(requireContext());
    }

    private void pickPeer() {
        Comments.dmPeers(new Comments.PeersCb() {
            @Override public void ok(List<Comments.User> users) {
                if (!isAdded()) return;
                if (users.isEmpty()) {
                    AppDialog.sheet(requireContext(), "还没有读者",
                            "等有人注册账号后就能私信了。", new String[]{"知道了"}, -1, i -> {});
                    return;
                }
                String[] labels = new String[users.size()];
                for (int i = 0; i < users.size(); i++) {
                    Comments.User u = users.get(i);
                    labels[i] = u.name + (u.isAdmin() ? "（博主）" : (u.isEditor() ? "（编辑）" : ""));
                }
                AppDialog.sheet(requireContext(), "给谁发消息", "选一位读者单独聊天", labels, -1, index -> {
                    Comments.User u = users.get(index);
                    DmChatActivity.open(requireContext(), u.uid, u.name);
                });
            }

            @Override public void fail(String message) {
                if (!isAdded()) return;
                AppDialog.sheet(requireContext(), "读取读者失败", io.github.zxcv10336.blogadmin.CloudStatus.friendly(message), new String[]{"知道了"}, -1, i -> {});
            }
        });
    }

    public static void openList(android.content.Context ctx) {
        Intent i = new Intent(ctx, DmActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(i);
    }
}
