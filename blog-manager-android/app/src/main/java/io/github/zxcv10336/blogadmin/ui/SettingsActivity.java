package io.github.zxcv10336.blogadmin.ui;

import android.content.Intent;
import android.os.Bundle;
import android.widget.TextView;
import android.widget.Toast;

import com.google.android.material.appbar.MaterialToolbar;

import io.github.zxcv10336.blogadmin.BuildConfig;
import io.github.zxcv10336.blogadmin.DeployActivity;
import io.github.zxcv10336.blogadmin.Prefs;
import io.github.zxcv10336.blogadmin.R;
import io.github.zxcv10336.blogadmin.NetDiag;

public class SettingsActivity extends BaseActivity {

    private TextView summary;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        setContentView(R.layout.activity_settings);

        MaterialToolbar toolbar = findViewById(R.id.toolbar);
        padSystemBars(findViewById(R.id.root));
        toolbar.setNavigationOnClickListener(v -> finish());

        // 仓库摘要那行小字已经去掉，这里不再取这个控件
        TextView version = findViewById(R.id.version_text);
        version.setText("博客管理器 v" + BuildConfig.VERSION_NAME + " · 开源版");

        findViewById(R.id.go_deploy).setOnClickListener(v ->
                startActivity(new Intent(this, DeployActivity.class)));
        findViewById(R.id.go_diag).setOnClickListener(v -> {
            Toast.makeText(this, "正在诊断网络…", Toast.LENGTH_SHORT).show();
            NetDiag.run(this, report -> new com.google.android.material.dialog.MaterialAlertDialogBuilder(this)
                    .setTitle("网络诊断")
                    .setMessage(report)
                    .setPositiveButton("好", null)
                    .show());
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        Prefs p = Prefs.get(this);
        if (summary == null) return;
        if (!p.token().isEmpty() && !p.owner().isEmpty() && !p.repo().isEmpty()) {
            summary.setText("当前仓库：" + p.owner() + "/" + p.repo() + " · " + p.branch());
        } else if (!p.token().isEmpty()) {
            summary.setText("已保存 Token，进「部署与登录」会自动配置。");
        } else {
            summary.setText("还没登录 GitHub，去「部署与登录」页登录。");
        }
    }
}
