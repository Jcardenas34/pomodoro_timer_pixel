package com.juancardenas.pixelpomodoro;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Add a task from anywhere: the widget's +, the app icon's shortcut, the morning reminder, or
 * text shared by another app. A plain dialog, because starting the web page takes seconds.
 */
public class CaptureActivity extends Activity {
    static final int MAX_LENGTH = 200; // same as maxLength in activity_capture.xml

    private EditText input;
    private TextView preview;
    private View add;

    static PendingIntent open(Context context) {
        Intent intent = new Intent(context, CaptureActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        return PendingIntent.getActivity(context, 1, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        setContentView(R.layout.activity_capture);
        setFinishOnTouchOutside(false); // a stray tap shouldn't lose what was typed
        input = findViewById(R.id.capture_input);
        preview = findViewById(R.id.capture_preview);
        add = findViewById(R.id.capture_add);
        input.addTextChangedListener(new TextWatcher() {
            @Override
            public void beforeTextChanged(CharSequence s, int start, int count, int after) {}

            @Override
            public void onTextChanged(CharSequence s, int start, int before, int count) {}

            @Override
            public void afterTextChanged(Editable s) {
                showPreview();
            }
        });
        input.setOnEditorActionListener((v, action, event) -> {
            if (action != EditorInfo.IME_ACTION_DONE) return false;
            save();
            return true;
        });
        add.setOnClickListener(v -> save());
        findViewById(R.id.capture_cancel).setOnClickListener(v -> finish());
        if (saved == null) {
            input.setText(shared(getIntent()));
            input.setSelection(input.length());
        }
        showPreview();
        input.requestFocus();
    }

    /** Text shared by another app, on one line. Browsers share a bare link with the page title as subject. */
    static String shared(Intent intent) {
        if (!Intent.ACTION_SEND.equals(intent.getAction())) return "";
        CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        String all = text == null ? "" : text.toString().trim();
        if (subject != null && (all.isEmpty() || all.matches("https?://\\S+"))) all = subject + " " + all;
        all = all.replaceAll("\\s+", " ").trim();
        return all.length() > MAX_LENGTH ? all.substring(0, MAX_LENGTH) : all;
    }

    private QuickAdd parsed() {
        return QuickAdd.parse(input.getText().toString(), Days.of(Clock.now()));
    }

    private void showPreview() {
        QuickAdd q = parsed();
        add.setEnabled(!q.name.isEmpty());
        add.setAlpha(q.name.isEmpty() ? 0.4f : 1);
        preview.setText(q.name.isEmpty() ? getString(R.string.capture_syntax) : describe(q));
    }

    private String describe(QuickAdd q) {
        StringBuilder s = new StringBuilder(q.name);
        if (q.project != null) s.append(" · #").append(q.project);
        if (q.priority != 0) s.append(" · ").append(getString(q.priority > 0 ? R.string.capture_high : R.string.capture_low));
        if (q.due != null) s.append(" · ").append(getString(R.string.capture_due, q.due));
        if (q.estimate != null) {
            s.append(" · ").append(getResources().getQuantityString(R.plurals.capture_sessions, q.estimate, q.estimate));
        }
        return s.toString();
    }

    private void save() {
        QuickAdd q = parsed();
        if (q.name.isEmpty() || isFinishing()) return;
        try {
            PomodoroDb.get(this).saveTask(new JSONObject()
                .put("name", q.name)
                .put("project", q.project == null ? JSONObject.NULL : q.project)
                .put("priority", q.priority)
                .put("due", q.due == null ? JSONObject.NULL : q.due)
                .put("estimate", q.estimate == null ? JSONObject.NULL : q.estimate));
        } catch (JSONException | RuntimeException e) {
            AppLog.error(this, "could not add a task", e);
            Toast.makeText(this, R.string.capture_failed, Toast.LENGTH_LONG).show();
            return; // stay open: the text is still there
        }
        Toast.makeText(this, R.string.capture_added, Toast.LENGTH_SHORT).show();
        PomodoroWidget.update(this);
        StorePlugin.tasksChanged();
        finish();
    }
}
